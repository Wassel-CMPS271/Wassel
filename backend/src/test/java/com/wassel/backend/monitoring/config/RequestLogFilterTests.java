package com.wassel.backend.monitoring.config;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxy;
import ch.qos.logback.core.read.ListAppender;
import com.wassel.backend.common.exception.GlobalExceptionHandler;
import com.wassel.backend.monitoring.service.RequestLogContext;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * SCRUM-305: the request ID rules, the one line per request, and that nothing is left in the MDC afterwards. The
 * lines are read from a real Logback appender (message, MDC and key-value pairs as written), not from console text.
 */
class RequestLogFilterTests {

	private static final String HEADER = RequestLogFilter.HEADER;

	private final RequestLogFilter filter = new RequestLogFilter();

	private Logger root;

	private ListAppender<ILoggingEvent> events;

	@BeforeEach
	void attach() {
		MDC.clear();
		root = (Logger) LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME);
		events = new ListAppender<>();
		events.start();
		root.addAppender(events);
	}

	@AfterEach
	void detach() {
		root.detachAppender(events);
		MDC.clear();
	}

	private List<ILoggingEvent> requestLines() {
		return events.list.stream().filter(e -> RequestLogFilter.class.getName().equals(e.getLoggerName())
				&& e.getLevel() == Level.INFO).toList();
	}

	private MockHttpServletResponse call(MockHttpServletRequest request, FilterChain chain) throws Exception {
		MockHttpServletResponse response = new MockHttpServletResponse();
		filter.doFilter(request, response, chain);
		return response;
	}

	private MockHttpServletResponse call(String method, String path, String... ids) throws Exception {
		MockHttpServletRequest request = new MockHttpServletRequest(method, path);
		for (String id : ids) {
			request.addHeader(HEADER, id);
		}
		return call(request, (req, res) -> ((HttpServletResponse) res).setStatus(200));
	}

	@Test
	void withoutAnIncomingIdTheResponseGetsANewUuidAndTheLineCarriesIt() throws Exception {
		String id = call("GET", "/api/routes").getHeader(HEADER);

		assertEquals(id, UUID.fromString(id).toString());
		assertEquals(id, requestLines().get(0).getMDCPropertyMap().get(RequestLogContext.REQUEST_ID));
	}

	@Test
	void aGoodIdIsEchoedUnchangedAtTheLengthLimits() throws Exception {
		for (String id : List.of("demo-signin-0001", "abcdefgh", "A.b_c-".repeat(10) + "wxyz")) {
			assertEquals(id, call("GET", "/api/routes", id).getHeader(HEADER));
		}
	}

	@ParameterizedTest
	@MethodSource("badIds")
	void aBadIdIsReplacedByAUuidAndNeverLogged(String bad) throws Exception {
		String id = call("GET", "/api/routes", bad).getHeader(HEADER);

		assertEquals(id, UUID.fromString(id).toString());
		if (bad.isEmpty()) {
			return;
		}
		for (ILoggingEvent event : events.list) {
			assertFalse(event.getFormattedMessage().contains(bad));
			assertFalse(event.getMDCPropertyMap().values().stream().anyMatch(v -> v.contains(bad)));
		}
	}

	static Stream<String> badIds() {
		return Stream.of("short12", "a".repeat(65), "a".repeat(10_000), "", "abc def12", "abc\r\ndef12", "abc%0d%0a12",
				"id:12345678", "a/b/c/d/e/f", "идентификатор", "request-\uD83D\uDE00-id");
	}

	@Test
	void twoIdHeadersAreBothDroppedEvenWhenEachIsValid() throws Exception {
		String id = call("GET", "/api/routes", "first-id-0001", "second-id-0002").getHeader(HEADER);

		assertEquals(id, UUID.fromString(id).toString());
	}

	@Test
	void theIdIsInTheMdcInsideTheChainAndEveryKeyIsGoneAfterwardsEvenWhenTheChainThrows() throws Exception {
		String[] seen = new String[1];
		MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/routes");
		request.addHeader(HEADER, "inside-chain-1");
		call(request, (req, res) -> {
			seen[0] = MDC.get(RequestLogContext.REQUEST_ID);
			RequestLogContext.signedIn(UUID.randomUUID(), "ADMIN");
		});
		assertEquals("inside-chain-1", seen[0]);
		assertAllKeysGone();

		assertThrows(ServletException.class, () -> call(new MockHttpServletRequest("GET", "/api/routes"), (req, res) -> {
			RequestLogContext.signedIn(UUID.randomUUID(), "ADMIN");
			throw new ServletException("boom");
		}));
		assertAllKeysGone();
	}

	private static void assertAllKeysGone() {
		assertNull(MDC.get(RequestLogContext.REQUEST_ID));
		assertNull(MDC.get(RequestLogContext.USER_ID));
		assertNull(MDC.get(RequestLogContext.USER_ROLES));
	}

	@Test
	void theSignedInUserOfOneRequestDoesNotLeakIntoTheNextOneOnTheSameThread() throws Exception {
		UUID user = UUID.randomUUID();
		call(new MockHttpServletRequest("GET", "/api/a"), (req, res) -> RequestLogContext.signedIn(user, "ADMIN"));
		call("GET", "/api/b");

		var first = requestLines().get(0).getMDCPropertyMap();
		var second = requestLines().get(1).getMDCPropertyMap();
		assertEquals(user.toString(), first.get(RequestLogContext.USER_ID));
		assertEquals("ADMIN", first.get(RequestLogContext.USER_ROLES));
		assertFalse(second.containsKey(RequestLogContext.USER_ID));
		assertFalse(second.containsKey(RequestLogContext.USER_ROLES));
	}

	@Test
	void oneInfoLineHasMethodPathStatusAndMillisecondsAndNeverTheQueryString() throws Exception {
		MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/x");
		request.setQueryString("email=a@b.c&token=SECRET");
		request.addParameter("token", "SECRET");
		call(request, (req, res) -> ((HttpServletResponse) res).setStatus(404));

		assertEquals(1, requestLines().size());
		ILoggingEvent line = requestLines().get(0);
		assertEquals(Level.INFO, line.getLevel());
		assertTrue(line.getFormattedMessage().matches("GET /api/x 404 \\d+ms"), line.getFormattedMessage());
		assertEquals("http.response.status_code", line.getKeyValuePairs().get(0).key);
		assertEquals(404, line.getKeyValuePairs().get(0).value);
		for (String secret : List.of("email", "a@b.c", "token", "SECRET")) {
			assertFalse(line.getFormattedMessage().contains(secret));
		}
	}

	@Test
	void anExceptionThatEscapesTheChainIsLoggedAtErrorWithTheIdBeforeItIsRethrown() {
		MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/auth/me");
		request.addHeader(HEADER, "escape-id-0001");
		IllegalStateException cause = new IllegalStateException("database is down");

		IllegalStateException thrown = assertThrows(IllegalStateException.class,
				() -> filter.doFilter(request, new MockHttpServletResponse(), (req, res) -> {
					throw cause;
				}));

		assertSame(cause, thrown);
		ILoggingEvent error = events.list.stream().filter(e -> e.getLevel() == Level.ERROR).findFirst().orElseThrow();
		// Written while the MDC is still set, which is the point: Tomcat's own ERROR comes after the cleanup.
		assertEquals("escape-id-0001", error.getMDCPropertyMap().get(RequestLogContext.REQUEST_ID));
		assertTrue(error.getFormattedMessage().contains("IllegalStateException"));
		assertSame(cause, ((ThrowableProxy) error.getThrowableProxy()).getThrowable());
		assertTrue(requestLines().get(0).getFormattedMessage().matches("GET /api/auth/me 500 \\d+ms"));
		assertAllKeysGone();
	}

	@Test
	void anIoExceptionFromTheChainIsRethrownWithoutAnErrorLine() {
		MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/routes");

		assertThrows(IOException.class, () -> filter.doFilter(request, new MockHttpServletResponse(), (req, res) -> {
			throw new IOException("client went away");
		}));

		assertTrue(events.list.stream().noneMatch(e -> e.getLevel() == Level.ERROR));
		assertEquals(1, requestLines().size());
	}

	@Test
	void anIoExceptionAfterTheStatusWasSetLogsThatStatusNotA500() {
		MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/routes");

		assertThrows(IOException.class, () -> filter.doFilter(request, new MockHttpServletResponse(), (req, res) -> {
			((HttpServletResponse) res).setStatus(200);
			throw new IOException("client went away");
		}));

		assertTrue(requestLines().get(0).getFormattedMessage().matches("GET /api/routes 200 \\d+ms"),
				requestLines().get(0).getFormattedMessage());
	}

	@Test
	void signedInIgnoresAMissingIdOrRoleInsteadOfThrowing() {
		assertDoesNotThrow(() -> RequestLogContext.signedIn(null, null));
		assertNull(MDC.get(RequestLogContext.USER_ID));
		assertNull(MDC.get(RequestLogContext.USER_ROLES));

		UUID id = UUID.randomUUID();
		RequestLogContext.signedIn(id, null);
		assertEquals(id.toString(), MDC.get(RequestLogContext.USER_ID));
		assertNull(MDC.get(RequestLogContext.USER_ROLES));
	}

	@Test
	void clearRemovesEveryKeyTheContextOwnsAndNothingElse() {
		MDC.put("unrelated", "keep");
		RequestLogContext.begin("clear-test-0001");
		RequestLogContext.signedIn(UUID.randomUUID(), "ADMIN");

		RequestLogContext.clear();

		assertAllKeysGone();
		assertEquals("keep", MDC.get("unrelated"));
	}

	@Test
	void anExceptionFromTheChainStillPropagatesWithTheHeaderSetAndALineForStatus500() {
		MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/routes");
		MockHttpServletResponse response = new MockHttpServletResponse();

		ServletException thrown = assertThrows(ServletException.class, () -> filter.doFilter(request, response,
				(req, res) -> {
					throw new ServletException("boom");
				}));

		assertEquals("boom", thrown.getMessage());
		assertUuidHeader(response);
		assertTrue(requestLines().get(0).getFormattedMessage().matches("GET /api/routes 500 \\d+ms"));
		assertAllKeysGone();
	}

	private static void assertUuidHeader(MockHttpServletResponse response) {
		assertDoesNotThrow(() -> UUID.fromString(response.getHeader(HEADER)));
	}

	@Test
	void theHealthCheckGetsAnIdButNoLineWhateverTheMethod() throws Exception {
		for (String method : List.of("GET", "HEAD")) {
			assertUuidHeader(call(method, "/actuator/health"));
		}
		assertUuidHeader(call("GET", "/actuator"));
		assertEquals(0, requestLines().size());
	}

	@Test
	void onlyTheActuatorTreeIsSkippedAndTheMetricsEndpointIsLogged() throws Exception {
		call("GET", "/actuatorx");
		call("GET", "/api/admin/metrics");

		assertEquals(2, requestLines().size());
	}

	@Test
	void theHeaderIsSetEvenWhenTheChainAlreadyCommittedTheResponse() throws Exception {
		MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/routes");
		MockHttpServletResponse response = call(request, (req, res) -> {
			res.getWriter().write("body");
			res.flushBuffer();
		});

		assertTrue(response.isCommitted());
		assertUuidHeader(response);
	}

	@Test
	void anUnexpectedExceptionAnswers500WithTheHeaderAndTheErrorAndTheLineShareTheId() throws Exception {
		MockMvc mvc = MockMvcBuilders.standaloneSetup(new Boom()).setControllerAdvice(new GlobalExceptionHandler())
				.addFilters(filter).build();

		String id = mvc.perform(get("/api/boom").header(HEADER, "boom-request-1")).andReturn().getResponse()
				.getHeader(HEADER);

		assertEquals("boom-request-1", id);
		ILoggingEvent error = events.list.stream().filter(e -> "Unhandled exception".equals(e.getMessage())).findFirst()
				.orElseThrow();
		assertEquals("boom-request-1", error.getMDCPropertyMap().get(RequestLogContext.REQUEST_ID));
		assertTrue(requestLines().get(0).getFormattedMessage().matches("GET /api/boom 500 \\d+ms"));
		assertEquals("boom-request-1", requestLines().get(0).getMDCPropertyMap().get(RequestLogContext.REQUEST_ID));
	}

	@Test
	void anUnreadableBodyAndABadPathValueAreLoggedWithoutTheValueTheClientSent() throws Exception {
		MockMvc mvc = MockMvcBuilders.standaloneSetup(new Boom()).setControllerAdvice(new GlobalExceptionHandler())
				.addFilters(filter).build();

		mvc.perform(post("/api/typed").header(HEADER, "typed-body-0001").contentType(MediaType.APPLICATION_JSON)
				.content("{\"id\":\"body-leak-marker\"}")).andExpect(status().isBadRequest());
		mvc.perform(get("/api/by/path-leak-marker").header(HEADER, "typed-path-0001")).andExpect(status().isBadRequest());

		assertEquals(2, events.list.stream().filter(e -> e.getLevel() == Level.WARN).count());
		// The WARN lines only: the request line holds the path as sent, by design.
		for (ILoggingEvent event : events.list.stream().filter(e -> e.getLevel() == Level.WARN).toList()) {
			assertFalse(event.getFormattedMessage().contains("leak-marker"), event.getFormattedMessage());
		}
		assertTrue(events.list.stream().anyMatch(e -> e.getFormattedMessage().contains("parameter id")));
	}

	@RestController
	static class Boom {

		@PostMapping("/api/typed")
		void typed(@RequestBody Typed body) {
		}

		@GetMapping("/api/by/{id}")
		String by(@PathVariable UUID id) {
			return id.toString();
		}


		@GetMapping("/api/boom")
		String boom() {
			throw new IllegalStateException("kaput");
		}
	}

	record Typed(UUID id) {
	}
}
