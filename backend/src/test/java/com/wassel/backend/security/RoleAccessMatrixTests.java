package com.wassel.backend.security;

import com.wassel.backend.users.entity.Role;
import com.wassel.backend.users.entity.User;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

/**
 * SCRUM-254: every endpoint against every role, in one table.
 *
 * <p>Each row says who may call an endpoint. For all five callers (admin, head of transportation,
 * driver, parent and signed out) the test checks the answer: an allowed caller must get past the
 * security check (anything but 401 or 403); a signed-in caller who is not allowed gets 403; a
 * signed-out caller gets 401 on anything that is not public. The test also reads every real endpoint
 * from Spring and fails when one is missing from the table, so nobody can add an endpoint and forget
 * its access rule. <b>A new endpoint goes into this table in the same pull request</b> (see
 * backend/CLAUDE.md).
 *
 * <p>A mismatch found here is raised on the owner's pull request or as a bug ticket, not fixed in
 * this test. The table states what the access rule <i>should</i> be.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class RoleAccessMatrixTests {

	/** The five callers. SIGNED_OUT sends no credentials at all. */
	private enum Caller {
		ADMIN(Role.ADMIN), HEAD_OF_TRANSPORT(Role.HEAD_OF_TRANSPORT), DRIVER(Role.DRIVER), PARENT(Role.PARENT),
		SIGNED_OUT(null);

		final Role role;

		Caller(Role role) {
			this.role = role;
		}
	}

	/** Who may call an endpoint. */
	private enum Access {
		/** No sign-in needed (the sign-in endpoints themselves). */
		PUBLIC(EnumSet.allOf(Caller.class)),
		/** Any signed-in user, whatever the role. */
		ANY_SIGNED_IN(EnumSet.of(Caller.ADMIN, Caller.HEAD_OF_TRANSPORT, Caller.DRIVER, Caller.PARENT)),
		ADMIN_ONLY(EnumSet.of(Caller.ADMIN)),
		HEAD_OF_TRANSPORT_ONLY(EnumSet.of(Caller.HEAD_OF_TRANSPORT)),
		/** The head's own reads that the admin may also call, read-only (SCRUM-277). */
		HEAD_OF_TRANSPORT_AND_ADMIN(EnumSet.of(Caller.HEAD_OF_TRANSPORT, Caller.ADMIN)),
		DRIVER_ONLY(EnumSet.of(Caller.DRIVER)),
		PARENT_ONLY(EnumSet.of(Caller.PARENT));

		final Set<Caller> allowed;

		Access(Set<Caller> allowed) {
			this.allowed = allowed;
		}
	}

	/**
	 * The role-access table: "METHOD path" exactly as the controller declares it (path variables in
	 * braces), and who may call it. Keep it grouped by area, in the order of the controllers.
	 */
	private static final Map<String, Access> TABLE = new LinkedHashMap<>();

	static {
		// auth: signing in and out is public; /me needs a session
		for (String path : List.of("/login", "/2fa/verify", "/2fa/resend", "/logout", "/forgot-password", "/password")) {
			TABLE.put("POST /api/auth" + path, Access.PUBLIC);
		}
		TABLE.put("GET /api/auth/me", Access.ANY_SIGNED_IN);

		// admin
		TABLE.put("POST /api/admin/head-of-transport", Access.ADMIN_ONLY);
		TABLE.put("PATCH /api/admin/head-of-transport/{id}/revoke", Access.ADMIN_ONLY);
		TABLE.put("PATCH /api/admin/head-of-transport/{id}/restore", Access.ADMIN_ONLY);
		TABLE.put("GET /api/admin/school-calendar/half-days", Access.ADMIN_ONLY);
		TABLE.put("POST /api/admin/school-calendar/half-days", Access.ADMIN_ONLY);
		TABLE.put("GET /api/admin/school-calendar/holidays", Access.ADMIN_ONLY);
		TABLE.put("POST /api/admin/school-calendar/holidays", Access.ADMIN_ONLY);
		TABLE.put("DELETE /api/admin/school-calendar/holidays/{id}", Access.ADMIN_ONLY);
		TABLE.put("GET /api/admin/school-settings/times", Access.ADMIN_ONLY);
		TABLE.put("PUT /api/admin/school-settings/times", Access.ADMIN_ONLY);
		TABLE.put("GET /api/admin/notification-deliveries/summary", Access.ADMIN_ONLY);
		TABLE.put("GET /api/admin/transport-overview", Access.ADMIN_ONLY);
		TABLE.put("GET /api/admin/metrics", Access.ADMIN_ONLY);

		// head of transportation
		TABLE.put("GET /api/head-of-transport/parents", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/parents", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PATCH /api/head-of-transport/parents/{id}/revoke", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PATCH /api/head-of-transport/parents/{id}/restore", Access.HEAD_OF_TRANSPORT_ONLY);

		TABLE.put("GET /api/head-of-transport/drivers", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/drivers", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PATCH /api/head-of-transport/drivers/{id}/resend-invite", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PATCH /api/head-of-transport/drivers/{id}/revoke", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PATCH /api/head-of-transport/drivers/{id}/restore", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PATCH /api/head-of-transport/drivers/{id}/vehicle", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("DELETE /api/head-of-transport/drivers/{id}/vehicle", Access.HEAD_OF_TRANSPORT_ONLY);

		TABLE.put("GET /api/head-of-transport/vehicles", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/vehicles", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PATCH /api/head-of-transport/vehicles/{id}/capacity", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PATCH /api/head-of-transport/vehicles/{id}/deactivate", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PATCH /api/head-of-transport/vehicles/{id}/reactivate", Access.HEAD_OF_TRANSPORT_ONLY);

		TABLE.put("GET /api/head-of-transport/students", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/students", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/students/import", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PATCH /api/head-of-transport/students/{id}/address", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PATCH /api/head-of-transport/students/{id}/location", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PATCH /api/head-of-transport/students/{id}/parent", Access.HEAD_OF_TRANSPORT_ONLY);
		// roster (SCRUM-270)
		TABLE.put("PUT /api/head-of-transport/students/{id}/status", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("GET /api/head-of-transport/students/{id}/best-route", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/students/{id}/best-route", Access.HEAD_OF_TRANSPORT_ONLY);

		TABLE.put("GET /api/head-of-transport/routes", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("GET /api/head-of-transport/routes/{id}", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/routes", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PUT /api/head-of-transport/routes/{id}", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("DELETE /api/head-of-transport/routes/{id}", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/routes/{id}/students", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("DELETE /api/head-of-transport/routes/{id}/students/{studentId}", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("PUT /api/head-of-transport/routes/{id}/stops", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/routes/{id}/optimization", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/routes/{id}/optimization/{proposalId}/apply", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("DELETE /api/head-of-transport/routes/{id}/optimization/{proposalId}", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/routes/generation", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/routes/generation/{proposalId}/apply", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("DELETE /api/head-of-transport/routes/generation/{proposalId}", Access.HEAD_OF_TRANSPORT_ONLY);

		TABLE.put("GET /api/driver/runs/today", Access.DRIVER_ONLY);
		TABLE.put("POST /api/driver/runs/{runId}/start", Access.DRIVER_ONLY);
		TABLE.put("POST /api/driver/runs/{runId}/end", Access.DRIVER_ONLY);
		TABLE.put("PUT /api/driver/runs/{runId}/students/{studentId}/confirmation", Access.DRIVER_ONLY);
		TABLE.put("PUT /api/driver/runs/{runId}/location-sharing", Access.DRIVER_ONLY);
		TABLE.put("PUT /api/driver/runs/{runId}/location", Access.DRIVER_ONLY);
		TABLE.put("GET /api/head-of-transport/runs/locations", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("GET /api/head-of-transport/runs", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/runs/{runId}/reassignments", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("GET /api/head-of-transport/runs/{runId}/reassignments", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("GET /api/head-of-transport/absences", Access.HEAD_OF_TRANSPORT_ONLY);

		// parent (SCRUM-238)
		TABLE.put("GET /api/parent/children/{studentId}/absences", Access.PARENT_ONLY);
		TABLE.put("POST /api/parent/children/{studentId}/absences", Access.PARENT_ONLY);
		TABLE.put("DELETE /api/parent/children/{studentId}/absences/{absenceId}", Access.PARENT_ONLY);

		// parent (SCRUM-240)
		TABLE.put("GET /api/parent/children", Access.PARENT_ONLY);
		TABLE.put("GET /api/parent/children/{studentId}/bus-location", Access.PARENT_ONLY);

		// attendance history and audit (SCRUM-265)
		TABLE.put("GET /api/parent/children/{studentId}/attendance", Access.PARENT_ONLY);
		TABLE.put("GET /api/head-of-transport/attendance", Access.HEAD_OF_TRANSPORT_AND_ADMIN);
		TABLE.put("GET /api/head-of-transport/attendance/audit", Access.HEAD_OF_TRANSPORT_AND_ADMIN);

		// address requests (SCRUM-269)
		TABLE.put("POST /api/parent/children/{studentId}/address-requests", Access.PARENT_ONLY);
		TABLE.put("GET /api/parent/children/{studentId}/address-requests", Access.PARENT_ONLY);
		TABLE.put("GET /api/head-of-transport/address-requests", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/address-requests/{id}/approve", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("POST /api/head-of-transport/address-requests/{id}/reject", Access.HEAD_OF_TRANSPORT_ONLY);
		// parent inbox (SCRUM-267)
		TABLE.put("GET /api/parent/inbox", Access.PARENT_ONLY);
		TABLE.put("GET /api/parent/inbox/unread-count", Access.PARENT_ONLY);
		TABLE.put("POST /api/parent/inbox/{id}/read", Access.PARENT_ONLY);
		TABLE.put("POST /api/parent/inbox/read-all", Access.PARENT_ONLY);

		// notification preferences (SCRUM-268)
		TABLE.put("GET /api/parent/notification-preferences", Access.PARENT_ONLY);
		TABLE.put("PUT /api/parent/notification-preferences", Access.PARENT_ONLY);
		// transport totals (SCRUM-271)
		TABLE.put("GET /api/head-of-transport/transport-totals", Access.HEAD_OF_TRANSPORT_ONLY);
		TABLE.put("GET /api/head-of-transport/transport-totals/export", Access.HEAD_OF_TRANSPORT_AND_ADMIN);
	}

	// Path variables are all ids, so one UUID fits every {name}; the service then answers 404 or 400.
	private static final String SOME_ID = "00000000-0000-4000-8000-0000000000aa";

	/**
	 * A valid JSON body for each endpoint that has a validated one. Spring checks the body before the
	 * role check, so a caller who is not allowed gets 400 instead of 403 when the body is invalid. These
	 * bodies are only sent to callers who are <b>not</b> allowed (the request never reaches the service,
	 * so nothing is created); an allowed caller gets "{}", which is stopped by validation, also before
	 * any data is written.
	 */
	private static final Map<String, String> VALID_BODIES = new LinkedHashMap<>();

	static {
		VALID_BODIES.put("POST /api/admin/head-of-transport", "{\"email\":\"someone@wassel.test\"}");
		VALID_BODIES.put("POST /api/admin/school-calendar/half-days", "{\"date\":\"2030-01-02\"}");
		VALID_BODIES.put("POST /api/admin/school-calendar/holidays", "{\"date\":\"2030-01-03\",\"name\":\"Test day\"}");
		VALID_BODIES.put("PUT /api/admin/school-settings/times", "{\"arrivalTime\":\"07:30\",\"dismissalTime\":\"14:00\"}");
		VALID_BODIES.put("POST /api/head-of-transport/parents", "{\"email\":\"someone@wassel.test\"}");
		VALID_BODIES.put("POST /api/head-of-transport/drivers", "{\"firstName\":\"Test\",\"lastName\":\"Driver\","
				+ "\"phone\":\"+961 3 123 456\",\"email\":\"driver@wassel.test\"}");
		VALID_BODIES.put("PATCH /api/head-of-transport/drivers/{id}/vehicle", "{\"vehicleId\":\"" + SOME_ID + "\"}");
		VALID_BODIES.put("PUT /api/driver/runs/{runId}/students/{studentId}/confirmation", "{\"status\":\"PICKED_UP\"}");
		VALID_BODIES.put("POST /api/head-of-transport/runs/{runId}/reassignments",
				"{\"driverId\":\"" + SOME_ID + "\",\"fromDriverId\":\"" + SOME_ID + "\"}");
		VALID_BODIES.put("PUT /api/driver/runs/{runId}/location-sharing", "{\"enabled\":true}");
		VALID_BODIES.put("PUT /api/driver/runs/{runId}/location",
				"{\"latitude\":33.9,\"longitude\":35.5,\"accuracyMeters\":10}");
		VALID_BODIES.put("POST /api/head-of-transport/vehicles", "{\"plateNumber\":\"A 123\",\"capacity\":10}");
		VALID_BODIES.put("PATCH /api/head-of-transport/vehicles/{id}/capacity", "{\"capacity\":10}");
		VALID_BODIES.put("POST /api/head-of-transport/students", "{\"firstName\":\"Test\",\"lastName\":\"Student\","
				+ "\"grade\":\"Grade 3\",\"guardianName\":\"Guardian\",\"guardianPhone\":\"+961 3 123 456\"}");
		VALID_BODIES.put("POST /api/head-of-transport/students/import", "{\"students\":[{\"row\":2,\"firstName\":\"Test\","
				+ "\"lastName\":\"Student\",\"grade\":\"Grade 3\",\"guardianName\":\"Guardian\","
				+ "\"guardianPhone\":\"+961 3 123 456\"}]}");
		VALID_BODIES.put("PATCH /api/head-of-transport/students/{id}/address", "{\"address\":\"Hamra Street, Beirut\"}");
		VALID_BODIES.put("PATCH /api/head-of-transport/students/{id}/location", "{\"latitude\":33.9,\"longitude\":35.5}");
		VALID_BODIES.put("PATCH /api/head-of-transport/students/{id}/parent", "{\"parentUserId\":\"" + SOME_ID + "\"}");
		VALID_BODIES.put("PUT /api/head-of-transport/students/{id}/status", "{\"status\":\"paused\"}");
		String route = "{\"name\":\"Test route\",\"vehicleId\":\"" + SOME_ID + "\",\"driverId\":\"" + SOME_ID + "\"}";
		VALID_BODIES.put("POST /api/head-of-transport/routes", route);
		VALID_BODIES.put("PUT /api/head-of-transport/routes/{id}", route);
		VALID_BODIES.put("POST /api/head-of-transport/routes/{id}/students", "{\"studentId\":\"" + SOME_ID + "\"}");
		VALID_BODIES.put("PUT /api/head-of-transport/routes/{id}/stops", "{\"studentIds\":[]}");
		VALID_BODIES.put("POST /api/parent/children/{studentId}/absences", "{\"fromDate\":\"2030-01-04\"}");
		VALID_BODIES.put("POST /api/parent/children/{studentId}/address-requests", "{\"address\":\"Hamra Street, Beirut\"}");
		VALID_BODIES.put("PUT /api/parent/notification-preferences", "{\"pickedUp\":true,\"droppedOff\":true,\"notPresent\":true,\"late\":true,\"lateAfterMinutes\":10}");
	}

	/**
	 * The query string for each endpoint with required query parameters (SCRUM-265). Spring resolves them before the
	 * role check, so without them a caller who is not allowed would get 400 instead of 403. Sent to every caller; the
	 * endpoints are reads, so nothing is written.
	 */
	private static final Map<String, String> VALID_QUERIES = new LinkedHashMap<>();

	static {
		String range = "from=2030-01-01&to=2030-01-31";
		VALID_QUERIES.put("GET /api/parent/children/{studentId}/attendance", range);
		VALID_QUERIES.put("GET /api/head-of-transport/attendance", range);
		VALID_QUERIES.put("GET /api/head-of-transport/attendance/audit", range);
	}

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	@Qualifier("requestMappingHandlerMapping")
	private RequestMappingHandlerMapping handlerMapping;

	private final UUID schoolId = UUID.randomUUID();

	/** Every "METHOD path" the application really serves, from Spring's own handler mapping. */
	private Set<String> realEndpoints() {
		Set<String> endpoints = new TreeSet<>();
		handlerMapping.getHandlerMethods().forEach((info, handler) -> {
			if (!handler.getBeanType().getPackageName().startsWith("com.wassel.backend")) {
				return;
			}
			endpoints.addAll(keysOf(info));
		});
		return endpoints;
	}

	private static List<String> keysOf(RequestMappingInfo info) {
		Set<RequestMethod> methods = info.getMethodsCondition().getMethods();
		assertTrue(!methods.isEmpty(), "an endpoint must declare its HTTP method, but " + info + " does not");
		List<String> keys = new ArrayList<>();
		for (String pattern : info.getPathPatternsCondition().getPatternValues()) {
			for (RequestMethod method : methods) {
				keys.add(method + " " + pattern);
			}
		}
		return keys;
	}

	@Test
	void everyEndpointOfTheApplicationIsInTheTable() {
		Set<String> missing = new TreeSet<>(realEndpoints());
		missing.removeAll(TABLE.keySet());

		assertTrue(missing.isEmpty(), "These endpoints have no row in RoleAccessMatrixTests.TABLE. Add each one with the "
				+ "role(s) that may call it, in the same pull request that adds the endpoint:\n  "
				+ String.join("\n  ", missing));
	}

	@Test
	void everyRowOfTheTableIsAnEndpointThatExists() {
		Set<String> stale = new TreeSet<>(TABLE.keySet());
		stale.removeAll(realEndpoints());

		assertTrue(stale.isEmpty(), "These rows of RoleAccessMatrixTests.TABLE match no endpoint any more (renamed or "
				+ "removed?). Remove or fix them:\n  " + String.join("\n  ", stale));
	}

	@TestFactory
	Stream<DynamicTest> everyCallerGetsTheExpectedAnswerFromEveryEndpoint() {
		List<DynamicTest> tests = new ArrayList<>();
		TABLE.forEach((endpoint, access) -> {
			for (Caller caller : Caller.values()) {
				tests.add(DynamicTest.dynamicTest(endpoint + " as " + caller, () -> check(endpoint, access, caller)));
			}
		});
		return tests.stream();
	}

	private void check(String endpoint, Access access, Caller caller) throws Exception {
		boolean allowed = access.allowed.contains(caller);
		MockHttpServletResponse response = call(endpoint, caller, allowed);
		int status = response.getStatus();
		String what = "%s as %s answered %d".formatted(endpoint, caller, status);
		if (allowed) {
			assertNotEquals(403, status, what + ", but this caller is allowed (expected anything but 401 and 403)");
			// Security's own 401 has an empty body. A public endpoint may still answer 401 with a body of its
			// own (resend, when there is no pending sign-in), which only shows the request reached the controller.
			boolean securityBlocked = status == 401
					&& (access != Access.PUBLIC || response.getContentAsString().isEmpty());
			assertTrue(!securityBlocked, what + ", but this caller is allowed (expected anything but 401 and 403)");
		}
		else if (caller == Caller.SIGNED_OUT) {
			assertEquals(401, status, what + ", expected 401 for a signed-out caller");
		}
		else {
			assertEquals(403, status, what + ", expected 403 for a signed-in caller without the role");
		}
	}

	/**
	 * Calls the endpoint as the caller, with a made-up id in every path variable. A caller who is allowed
	 * sends "{}" (so no data is written); one who is not sends a valid body, so the role check, not
	 * validation, is what answers.
	 */
	private MockHttpServletResponse call(String endpoint, Caller caller, boolean allowed) throws Exception {
		String[] parts = endpoint.split(" ", 2);
		String path = parts[1].replaceAll("\\{[^}]+}", SOME_ID);
		String query = VALID_QUERIES.get(endpoint);
		if (query != null) {
			path += "?" + query;
		}
		String body = allowed ? "{}" : VALID_BODIES.getOrDefault(endpoint, "{}");
		MockHttpServletRequestBuilder request = request(org.springframework.http.HttpMethod.valueOf(parts[0]), path)
				.contentType(MediaType.APPLICATION_JSON)
				.content(body);
		if (caller.role != null) {
			request = request.with(signedInAs(caller.role));
		}
		return mockMvc.perform(request).andReturn().getResponse();
	}

	private RequestPostProcessor signedInAs(Role role) {
		User user = User.builder().id(UUID.randomUUID()).email(role + "@wassel.test").passwordHash("x").role(role)
				.schoolId(schoolId).build();
		return authentication(new UsernamePasswordAuthenticationToken(user, null,
				List.of(new SimpleGrantedAuthority("ROLE_" + role))));
	}
}
