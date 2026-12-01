package com.wassel.backend.monitoring.config;

import com.wassel.backend.auth.config.AuthCookie;
import com.wassel.backend.auth.service.JwtService;
import com.wassel.backend.users.entity.Role;
import com.wassel.backend.users.entity.User;
import com.wassel.backend.users.repository.UserRepository;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.MockMvcPrint;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.hamcrest.Matchers.allOf;
import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.head;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * SCRUM-305 on the real application and PostgreSQL: every answer carries {@code X-Request-Id}, the request line and the
 * existing WARN lines share the ID, a signed-in user is named by id and role only, and nothing secret reaches the log.
 * The captured output is shared by every test of the JVM's run, so each test sends its own ID and reads only its lines.
 */
@SpringBootTest
// print = NONE: MockMvc's default printout writes every request, cookies and bodies included, to stdout.
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
@ExtendWith(OutputCaptureExtension.class)
class RequestLogTests {

	private static final String HEADER = RequestLogFilter.HEADER;

	private static final String PASSWORD = "a-long-enough-password";

	private static final JsonMapper JSON = JsonMapper.builder().build();

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	private UserRepository userRepository;

	@Autowired
	private PasswordEncoder passwordEncoder;

	@Autowired
	private JwtService jwtService;

	private User aUser(Role role) {
		return userRepository.save(User.builder().email(UUID.randomUUID() + "@wassel.test")
				.passwordHash(passwordEncoder.encode(PASSWORD)).role(role).schoolId(UUID.randomUUID()).build());
	}

	private Cookie sessionOf(User user) {
		return new Cookie(AuthCookie.NAME, jwtService.generateToken(user));
	}

	private MvcResult login(String email, String password, String id) throws Exception {
		return mockMvc.perform(post("/api/auth/login").header(HEADER, id).contentType(MediaType.APPLICATION_JSON)
				.content("{\"email\":\"%s\",\"password\":\"%s\"}".formatted(email, password))).andReturn();
	}

	/** The JSON log lines of one request: those whose {@code http.request.id} is this ID. */
	private static List<JsonNode> linesOf(CapturedOutput output, String id) {
		return output.getAll().lines().filter(line -> line.startsWith("{") && line.contains("\"" + id + "\""))
				.map(JSON::readTree).filter(node -> id.equals(node.at("/http/request/id").asString())).toList();
	}

	private static JsonNode requestLine(CapturedOutput output, String id) {
		List<JsonNode> lines = linesOf(output, id).stream()
				.filter(node -> RequestLogFilter.class.getName().equals(node.at("/log/logger").asString())).toList();
		assertEquals(1, lines.size(), "exactly one request line for " + id + ": " + output.getAll());
		return lines.get(0);
	}

	private static JsonNode warnContaining(CapturedOutput output, String id, String text) {
		return linesOf(output, id).stream().filter(node -> "WARN".equals(node.at("/log/level").asString())
				&& node.at("/message").asString().contains(text)).findFirst()
				.orElseThrow(() -> new AssertionError("no WARN containing '" + text + "' for " + id + ": " + output.getAll()));
	}

	@Test
	void aWrongPasswordIs401WithTheEchoedIdAndTheHandlerWarnAndTheRequestLineShareIt(CapturedOutput output)
			throws Exception {
		MvcResult result = login(UUID.randomUUID() + "@wassel.test", PASSWORD, "req-wrongpw-0001");

		assertEquals(401, result.getResponse().getStatus());
		assertEquals("req-wrongpw-0001", result.getResponse().getHeader(HEADER));
		JsonNode line = requestLine(output, "req-wrongpw-0001");
		assertEquals("INFO", line.at("/log/level").asString());
		assertTrue(line.at("/message").asString().matches("POST /api/auth/login 401 \\d+ms"), line.toString());
		assertEquals(401, line.at("/http/response/status_code").asInt());
		assertTrue(line.at("/user").isMissingNode(), "nobody is signed in");
		warnContaining(output, "req-wrongpw-0001", "Request rejected: InvalidCredentialsException");
	}

	@Test
	void theLockoutWarnCarriesTheIdOfTheFailureThatCausedIt(CapturedOutput output) throws Exception {
		User user = aUser(Role.PARENT);
		for (int i = 1; i <= 5; i++) {
			assertEquals(401, login(user.getEmail(), "wrong-password-" + i, "req-lock-000" + i).getResponse().getStatus());
		}

		JsonNode lock = warnContaining(output, "req-lock-0005", "locked until");
		assertTrue(lock.at("/message").asString().contains(user.getId().toString()));
		assertTrue(linesOf(output, "req-lock-0004").stream()
				.noneMatch(node -> node.at("/message").asString().contains("locked until")));
	}

	@Test
	void aWrongTwoFactorCodeWarnCarriesTheIdOfTheRequestThatSentIt(CapturedOutput output) throws Exception {
		User user = aUser(Role.PARENT);
		MvcResult first = login(user.getEmail(), PASSWORD, "req-2fa-login-1");
		assertEquals(204, first.getResponse().getStatus());
		String emailed = emailedCode(output, user);
		String wrong = emailed.equals("000000") ? "111111" : "000000";

		MvcResult result = mockMvc.perform(post("/api/auth/2fa/verify").header(HEADER, "req-2fa-verify-1")
				.cookie(first.getResponse().getCookie(AuthCookie.PENDING_NAME)).contentType(MediaType.APPLICATION_JSON)
				.content("{\"code\":\"" + wrong + "\"}")).andReturn();

		assertEquals(400, result.getResponse().getStatus());
		assertEquals("req-2fa-verify-1", result.getResponse().getHeader(HEADER));
		warnContaining(output, "req-2fa-verify-1", "Wrong or expired login code for user " + user.getId());
		assertTrue(requestLine(output, "req-2fa-verify-1").at("/message").asString().startsWith("POST /api/auth/2fa/verify 400 "));
	}

	/** The 6-digit code that {@code LoggingMailer} wrote for this user (test profile only, by design). */
	private static String emailedCode(CapturedOutput output, User user) {
		Matcher code = Pattern.compile("\\b(\\d{6})\\b").matcher(output.getAll().lines().filter(l -> l.startsWith("{"))
				.map(JSON::readTree).filter(n -> n.at("/message").asString().startsWith("Email to " + user.getEmail()))
				.findFirst().orElseThrow().at("/message").asString());
		assertTrue(code.find(), "the emailed code");
		return code.group(1);
	}

	@Test
	void aSignedOutCallToAProtectedRouteIs401WithTheHeaderAndALine(CapturedOutput output) throws Exception {
		mockMvc.perform(get("/api/auth/me").header(HEADER, "req-signedout-1")).andExpect(status().isUnauthorized())
				.andExpect(header().string(HEADER, "req-signedout-1"));

		JsonNode line = requestLine(output, "req-signedout-1");
		assertTrue(line.at("/message").asString().matches("GET /api/auth/me 401 \\d+ms"));
		assertTrue(line.at("/user").isMissingNode());
	}

	@Test
	void aParentOnAnAdminRouteIs403AndBothLinesNameTheParentByIdAndRoleOnly(CapturedOutput output) throws Exception {
		User parent = aUser(Role.PARENT);

		mockMvc.perform(get("/api/admin/metrics").header(HEADER, "req-forbidden-1").cookie(sessionOf(parent)))
				.andExpect(status().isForbidden()).andExpect(header().string(HEADER, "req-forbidden-1"));

		for (JsonNode line : List.of(requestLine(output, "req-forbidden-1"),
				warnContaining(output, "req-forbidden-1", "Request rejected"))) {
			assertEquals(parent.getId().toString(), line.at("/user/id").asString(), line.toString());
			assertEquals("PARENT", line.at("/user/roles").asString());
		}
		assertFalse(output.getAll().contains(parent.getEmail()));
	}

	@Test
	void anUnknownPathIs404WithTheHeaderAndALine(CapturedOutput output) throws Exception {
		mockMvc.perform(get("/api/no-such-route").header(HEADER, "req-notfound-1").cookie(sessionOf(aUser(Role.PARENT))))
				.andExpect(status().isNotFound()).andExpect(header().string(HEADER, "req-notfound-1"));

		assertTrue(requestLine(output, "req-notfound-1").at("/message").asString().matches("GET /api/no-such-route 404 \\d+ms"));
	}

	@Test
	void anAdminReadingTheMetricsIsLoggedWithTheAdminRoleAndDoesNotChangeTheCount(CapturedOutput output)
			throws Exception {
		Cookie admin = sessionOf(aUser(Role.ADMIN));
		long before = totalRequests(admin);

		mockMvc.perform(get("/api/admin/metrics").header(HEADER, "req-metrics-0001").cookie(admin))
				.andExpect(status().isOk()).andExpect(header().string(HEADER, "req-metrics-0001"))
				.andExpect(jsonPath("$.requests.total").value(before));

		JsonNode line = requestLine(output, "req-metrics-0001");
		assertTrue(line.at("/message").asString().matches("GET /api/admin/metrics 200 \\d+ms"));
		assertEquals("ADMIN", line.at("/user/roles").asString());
	}

	private long totalRequests(Cookie admin) throws Exception {
		String body = mockMvc.perform(get("/api/admin/metrics").cookie(admin)).andReturn().getResponse()
				.getContentAsString();
		return JSON.readTree(body).at("/requests/total").asLong();
	}

	@Test
	void theHealthCheckGetsAnIdForGetAndHeadButNoLine(CapturedOutput output) throws Exception {
		mockMvc.perform(get("/actuator/health").header(HEADER, "req-health-get-1")).andExpect(status().isOk())
				.andExpect(header().string(HEADER, "req-health-get-1"));
		// HEAD used to answer 401 (only GET was open); a monitor that probes with HEAD must get 200.
		mockMvc.perform(head("/actuator/health").header(HEADER, "req-health-head1")).andExpect(status().isOk())
				.andExpect(header().string(HEADER, "req-health-head1"));

		assertEquals(0, linesOf(output, "req-health-get-1").size());
		assertEquals(0, linesOf(output, "req-health-head1").size());
	}

	@Test
	void noEmailTokenCookieCodeOrBodyReachesTheLogOfAnUnroutedRequest(CapturedOutput output) throws Exception {
		User parent = aUser(Role.PARENT);
		Cookie session = sessionOf(parent);

		mockMvc.perform(post("/api/no-such-route?email=" + parent.getEmail() + "&token=query-secret-marker")
				.header(HEADER, "req-secrets-0001").cookie(session, new Cookie(AuthCookie.PENDING_NAME, "pending-secret-marker"))
				.header(HttpHeaders.AUTHORIZATION, "Bearer bearer-secret-marker").contentType(MediaType.APPLICATION_JSON)
				.content("{\"note\":\"body-secret-marker\",\"code\":\"918273\",\"password\":\"" + PASSWORD + "\"}"));

		requestLine(output, "req-secrets-0001");
		String everything = output.getAll();
		for (String secret : List.of(parent.getEmail(), session.getValue(), "query-secret-marker", "pending-secret-marker",
				"bearer-secret-marker", "body-secret-marker", "918273", PASSWORD)) {
			assertFalse(everything.contains(secret), secret);
		}
	}

	@Test
	void aSignedInRequestDoesNotLeakItsUserIntoTheNextAnonymousOneOnTheSameThread(CapturedOutput output)
			throws Exception {
		mockMvc.perform(get("/api/no-such-route").header(HEADER, "req-leak-first-1").cookie(sessionOf(aUser(Role.ADMIN))));
		mockMvc.perform(get("/api/no-such-route").header(HEADER, "req-leak-second1"));

		assertFalse(requestLine(output, "req-leak-first-1").at("/user").isMissingNode());
		assertTrue(requestLine(output, "req-leak-second1").at("/user").isMissingNode());
	}

	@Test
	void aRejectedNewPasswordAndAWrongCodeNeverReachTheWarnLine(CapturedOutput output) throws Exception {
		// Real endpoints, so the body goes through bean validation (the message of that exception quotes the values).
		mockMvc.perform(post("/api/auth/password").header(HEADER, "req-valid-pw-0001").contentType(MediaType.APPLICATION_JSON)
				.content("{\"token\":\"some-token-value\",\"password\":\"Lk-PW9x\"}"))
				.andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors.password").exists());
		mockMvc.perform(post("/api/auth/2fa/verify").header(HEADER, "req-valid-code-001").contentType(MediaType.APPLICATION_JSON)
				.content("{\"code\":\"12345X-LEAK\"}")).andExpect(status().isBadRequest());

		JsonNode password = warnContaining(output, "req-valid-pw-0001", "Request rejected");
		assertTrue(password.at("/message").asString().contains("[password]"), password.toString());
		JsonNode code = warnContaining(output, "req-valid-code-001", "Request rejected");
		assertTrue(code.at("/message").asString().contains("[code]"), code.toString());
		String everything = output.getAll();
		assertFalse(everything.contains("Lk-PW9x"));
		assertFalse(everything.contains("12345X-LEAK"));
	}

	@Test
	void manyParallelRequestsEachKeepTheirOwnIdUserAndStatus(CapturedOutput output) throws Exception {
		User admin = aUser(Role.ADMIN);
		Cookie session = sessionOf(admin);
		int count = 60;
		ExecutorService pool = Executors.newFixedThreadPool(16);
		try {
			List<Future<String>> sent = new ArrayList<>();
			for (int i = 0; i < count; i++) {
				String id = "req-par-%05d".formatted(i);
				boolean signedIn = i % 2 == 0;
				sent.add(pool.submit(() -> {
					var request = get("/api/no-such-route").header(HEADER, id);
					mockMvc.perform(signedIn ? request.cookie(session) : request);
					return id;
				}));
			}
			for (Future<String> done : sent) {
				done.get();
			}
		}
		finally {
			pool.shutdownNow();
		}

		for (int i = 0; i < count; i++) {
			JsonNode line = requestLine(output, "req-par-%05d".formatted(i));
			if (i % 2 == 0) {
				assertEquals(admin.getId().toString(), line.at("/user/id").asString(), line.toString());
			}
			else {
				assertTrue(line.at("/user").isMissingNode(), "an anonymous request must not carry a user: " + line);
			}
			// Signed in the unknown path is a 404; signed out the security chain answers 401 first.
			assertEquals(i % 2 == 0 ? 404 : 401, line.at("/http/response/status_code").asInt(), line.toString());
		}
	}

	@Test
	void aBrowserOnAnotherOriginCanReadTheRequestIdAndStillRetryAfter() throws Exception {
		mockMvc.perform(get("/api/auth/me").header(HttpHeaders.ORIGIN, "http://localhost:3000"))
				.andExpect(header().string(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
						allOf(containsString(HEADER), containsString("Retry-After"))));
	}
}
