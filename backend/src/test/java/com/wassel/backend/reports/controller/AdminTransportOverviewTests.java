package com.wassel.backend.reports.controller;

import com.jayway.jsonpath.JsonPath;
import com.wassel.backend.common.RunCriteriaSupport;
import com.wassel.backend.runs.entity.Run;
import com.wassel.backend.runs.entity.RunDirection;
import com.wassel.backend.runs.repository.RunRepository;
import com.wassel.backend.schools.entity.SchoolSettings;
import com.wassel.backend.users.entity.Role;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockHttpServletResponse;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * SCRUM-276: the admin's one-day transport overview, from {@code docs/contracts/admin-transport-overview.md}. The
 * school, drivers, parents and the head's own endpoints are real (the {@link RunCriteriaSupport} fixtures), so the
 * overview is compared with what the head and the totals answer for the same day.
 */
class AdminTransportOverviewTests extends RunCriteriaSupport {

	private static final String OVERVIEW = "/api/admin/transport-overview";

	private static final String TOTALS = "/api/head-of-transport/transport-totals";

	private static final Set<String> NOT_ON_ADMIN_ROWS = Set.of("id", "date", "locationSharing");

	@Autowired
	private RunRepository runRepository;

	@Autowired
	private EntityManagerFactory entityManagerFactory;

	private MockHttpServletResponse overview(String date) throws Exception {
		var request = get(OVERVIEW).with(as(Role.ADMIN, UUID.randomUUID()));
		return send(date == null ? request : request.param("date", date));
	}

	private String okOverview(String date) throws Exception {
		MockHttpServletResponse response = overview(date);
		assertEquals(200, response.getStatus(), response.getContentAsString());
		return response.getContentAsString();
	}

	private String headTotals(String date) throws Exception {
		MockHttpServletResponse response = send(get(TOTALS).param("from", date).param("to", date).with(head()));
		assertEquals(200, response.getStatus(), response.getContentAsString());
		return response.getContentAsString();
	}

	private static Map<String, Object> asMap(String json, String path) {
		return JsonPath.read(json, path);
	}

	/** The head's row for the same route and direction, without what an admin row does not carry. */
	private Map<String, Object> headRow(String headRuns, String routeId, String direction) {
		List<Map<String, Object>> rows = JsonPath.read(headRuns,
				"$.runs[?(@.route.id == '" + routeId + "' && @.direction == '" + direction + "')]");
		assertEquals(1, rows.size());
		Map<String, Object> row = new HashMap<>(rows.get(0));
		NOT_ON_ADMIN_ROWS.forEach(row::remove);
		return row;
	}

	private Map<String, Object> adminRow(String overview, String routeId, String direction) {
		List<Map<String, Object>> rows = JsonPath.read(overview,
				"$.runs[?(@.route.id == '" + routeId + "' && @.direction == '" + direction + "')]");
		assertEquals(1, rows.size());
		return rows.get(0);
	}

	@Test
	void todayListsEveryRouteBothDirectionsNotStartedAndNothingIsWritten() throws Exception {
		Bus a = aBus("Route A");
		Bus b = aBus("Route B");
		onRoute(a, aStudent("Ali", null), aStudent("Amal", null));
		onRoute(b, aStudent("Bana", null));

		String body = okOverview(null);

		assertEquals(WEDNESDAY.toString(), JsonPath.read(body, "$.date"));
		assertEquals("SCHOOL_DAY", JsonPath.read(body, "$.dayType"));
		assertEquals(3, (int) JsonPath.read(body, "$.studentsOnRoutes"));
		assertEquals(List.of("Route A", "Route A", "Route B", "Route B"), JsonPath.read(body, "$.runs[*].route.name"));
		assertEquals(List.of("MORNING", "AFTERNOON", "MORNING", "AFTERNOON"), JsonPath.read(body, "$.runs[*].direction"));
		assertEquals(List.of("NOT_STARTED", "NOT_STARTED", "NOT_STARTED", "NOT_STARTED"),
				JsonPath.read(body, "$.runs[*].state"));
		assertEquals(List.of(2, 2, 1, 1), JsonPath.read(body, "$.runs[*].counts.students"));
		for (Map<String, Object> row : JsonPath.<List<Map<String, Object>>>read(body, "$.runs")) {
			NOT_ON_ADMIN_ROWS.forEach(key -> assertFalse(row.containsKey(key), key));
			assertNull(row.get("startedAt"));
			assertNull(row.get("endedAt"));
		}
		assertEquals(0, (int) JsonPath.read(body, "$.figures.runs"));
		// A read: the head's totals still know of no run, so the overview created none.
		assertEquals(0, (int) JsonPath.read(headTotals(WEDNESDAY.toString()), "$.days[0].runs"));
	}

	@Test
	void theHeadsOwnListStillCreatesTheRunsAfterAnAdminRead() throws Exception {
		Bus a = aBus("Route A");
		onRoute(a, aStudent("Ali", null));
		String seen = okOverview(null);

		String headRuns = headRuns(null);

		assertEquals(2, (int) JsonPath.read(headRuns, "$.runs.length()"));
		assertEquals(2, (int) JsonPath.read(headTotals(WEDNESDAY.toString()), "$.days[0].runs"));
		// What the admin saw for a run nobody had opened is the row the head then gets.
		for (String direction : List.of("MORNING", "AFTERNOON")) {
			assertEquals(headRow(headRuns, a.routeId(), direction), adminRow(seen, a.routeId(), direction));
		}
	}

	@Test
	void aRowEqualsTheHeadsRowForTheSameRouteAndDirection() throws Exception {
		Bus a = aBus("Route A");
		UUID ali = aStudent("Ali", null);
		UUID amal = aStudent("Amal", null);
		UUID aya = aStudent("Aya", null);
		onRoute(a, ali, amal, aya);
		String morning = runId(a, "MORNING");
		assertEquals(200, start(a, morning).getStatus());
		assertEquals(200, confirm(a, morning, ali, "PICKED_UP").getStatus());
		assertEquals(200, confirm(a, morning, amal, "NOT_PRESENT").getStatus());
		assertEquals(200, confirm(a, morning, aya, "PICKED_UP").getStatus());
		assertEquals(200, confirm(a, morning, aya, "DROPPED_OFF").getStatus());
		assertEquals(200, end(a, morning).getStatus());

		String admin = okOverview(null);
		String head = headRuns(null);

		for (String direction : List.of("MORNING", "AFTERNOON")) {
			assertEquals(headRow(head, a.routeId(), direction), adminRow(admin, a.routeId(), direction), direction);
		}
		assertEquals("FINISHED", adminRow(admin, a.routeId(), "MORNING").get("state"));
		assertEquals(Map.of("students", 3, "absent", 0, "pickedUp", 2, "droppedOff", 1, "notPresent", 1),
				adminRow(admin, a.routeId(), "MORNING").get("counts"));
	}

	@Test
	void theFiguresAreTheHeadsTotalsRowForTheDayAndTheRosterIsTheHeadsToo() throws Exception {
		Bus a = aBus("Route A");
		UUID ali = aStudent("Ali", null);
		UUID amal = aStudent("Amal", null);
		onRoute(a, ali, amal);
		String morning = runId(a, "MORNING");
		assertEquals(200, start(a, morning).getStatus());
		assertEquals(200, confirm(a, morning, ali, "PICKED_UP").getStatus());
		assertEquals(200, confirm(a, morning, amal, "NOT_PRESENT").getStatus());

		String admin = okOverview(null);
		String totals = headTotals(WEDNESDAY.toString());

		assertEquals(asMap(totals, "$.days[0]").entrySet().stream().filter(e -> !e.getKey().equals("date"))
				.collect(java.util.stream.Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue)),
				asMap(admin, "$.figures"));
		assertEquals((int) JsonPath.read(totals, "$.studentsOnRoutes"), (int) JsonPath.read(admin, "$.studentsOnRoutes"));
		assertEquals(1, (int) JsonPath.read(admin, "$.figures.pickedUp"));
		assertEquals(1, (int) JsonPath.read(admin, "$.figures.notPresent"));
	}

	@Test
	void anAbsenceShowsInTheRowAndTheFiguresAndAConfirmationWinsInTheRow() throws Exception {
		Bus a = aBus("Route A");
		UUID parent = aParent();
		UUID ali = aStudent("Ali", parent);
		onRoute(a, ali, aStudent("Amal", null));
		absentToday(parent, ali);

		String before = okOverview(null);

		assertEquals(1, (int) JsonPath.read(adminRow(before, a.routeId(), "MORNING"), "$.counts.absent"));
		assertEquals(1, (int) JsonPath.read(before, "$.figures.absent"));

		String morning = runId(a, "MORNING");
		assertEquals(200, start(a, morning).getStatus());
		assertEquals(200, confirm(a, morning, ali, "PICKED_UP").getStatus());
		String after = okOverview(null);

		assertEquals(0, (int) JsonPath.read(adminRow(after, a.routeId(), "MORNING"), "$.counts.absent"));
		assertEquals(1, (int) JsonPath.read(adminRow(after, a.routeId(), "AFTERNOON"), "$.counts.absent"));
		assertEquals(1, (int) JsonPath.read(after, "$.figures.absent"));
	}

	@Test
	void aPastDayListsOnlyTheRunsThatWereMadeAndAnUnopenedDayListsNone() throws Exception {
		Bus a = aBus("Route A");
		onRoute(a, aStudent("Ali", null));
		runId(a, "MORNING");
		setNow(LocalDate.of(2026, 11, 5), LocalTime.of(7, 0));
		Bus b = aBus("Route B");
		onRoute(b, aStudent("Bana", null));

		String wednesday = okOverview(WEDNESDAY.toString());
		String tuesday = okOverview("2026-11-03");

		assertEquals(List.of(a.routeId(), a.routeId()), JsonPath.read(wednesday, "$.runs[*].route.id"));
		assertEquals(2, (int) JsonPath.read(wednesday, "$.figures.runs"));
		assertEquals(List.of(), JsonPath.read(tuesday, "$.runs"));
		assertEquals(0, (int) JsonPath.read(tuesday, "$.figures.runs"));
		// The roster is the roster now, whatever day is asked.
		assertEquals(2, (int) JsonPath.read(tuesday, "$.studentsOnRoutes"));
		// Asking for a past day did not make it a day with runs.
		assertEquals(0, (int) JsonPath.read(headTotals("2026-11-03"), "$.days[0].runs"));
	}

	@Test
	void aFutureDateIs400OnDateAndAMalformedOneIs400AndAnEmptyOneIsToday() throws Exception {
		MockHttpServletResponse future = overview(WEDNESDAY.plusDays(1).toString());
		assertEquals(400, future.getStatus());
		assertEquals("The date must not be after today", JsonPath.read(future.getContentAsString(), "$.errors.date"));

		MockHttpServletResponse nonsense = overview("nonsense");
		assertEquals(400, nonsense.getStatus());
		assertEquals("Invalid request parameter", JsonPath.read(nonsense.getContentAsString(), "$.detail"));

		assertEquals(WEDNESDAY.toString(), JsonPath.read(okOverview(""), "$.date"));
		assertEquals(WEDNESDAY.toString(), JsonPath.read(okOverview(WEDNESDAY.toString()), "$.date"));
	}

	@Test
	void aWeekendAndACalendarHolidayAreHolidaysWithNoRowsAndAHalfDayHasNoDismissalTime() throws Exception {
		Bus a = aBus("Route A");
		onRoute(a, aStudent("Ali", null));
		LocalDate tuesday = LocalDate.of(2026, 11, 3);
		aHoliday(tuesday);
		aHalfDay(WEDNESDAY);

		String saturday = okOverview("2026-10-31");
		String holiday = okOverview(tuesday.toString());
		String halfDay = okOverview(null);

		for (String body : List.of(saturday, holiday)) {
			assertEquals("HOLIDAY", JsonPath.read(body, "$.dayType"));
			assertEquals(List.of(), JsonPath.read(body, "$.runs"));
		}
		assertEquals("HALF_DAY", JsonPath.read(halfDay, "$.dayType"));
		assertEquals("07:30", JsonPath.read(adminRow(halfDay, a.routeId(), "MORNING"), "$.schoolTime"));
		assertNull(adminRow(halfDay, a.routeId(), "AFTERNOON").get("schoolTime"));
	}

	@Test
	void aDeletedRouteIsNotListedButItsRunsStillCountInTheFigures() throws Exception {
		Bus a = aBus("Route A");
		Bus b = aBus("Route B");
		onRoute(a, aStudent("Ali", null));
		onRoute(b, aStudent("Bana", null));
		runId(a, "MORNING");
		assertEquals(204, send(delete(ROUTES + "/" + a.routeId()).with(head())).getStatus());

		String body = okOverview(null);

		assertEquals(List.of("Route B", "Route B"), JsonPath.read(body, "$.runs[*].route.name"));
		assertEquals(2, (int) JsonPath.read(body, "$.figures.runs"));
	}

	@Test
	void anotherSchoolsAdminSeesOnlyTheirOwnSchool() throws Exception {
		Bus a = aBus("Route A");
		onRoute(a, aStudent("Ali", null));
		runId(a, "MORNING");

		MockHttpServletResponse other = send(get(OVERVIEW).with(as(Role.ADMIN, UUID.randomUUID(), UUID.randomUUID())));

		assertEquals(200, other.getStatus());
		String body = other.getContentAsString();
		assertEquals(List.of(), JsonPath.read(body, "$.runs"));
		assertEquals(0, (int) JsonPath.read(body, "$.studentsOnRoutes"));
		assertEquals(0, (int) JsonPath.read(body, "$.figures.runs"));
		assertFalse(body.contains(a.routeId()));
		assertFalse(body.contains(a.vehicleId().toString()));
	}

	@Test
	void onlyAnAdminMaySeeItAndNoSessionIs401() throws Exception {
		assertEquals(401, send(get(OVERVIEW)).getStatus());
		for (Role role : List.of(Role.HEAD_OF_TRANSPORT, Role.DRIVER, Role.PARENT)) {
			assertEquals(403, send(get(OVERVIEW).with(as(role, UUID.randomUUID()))).getStatus(), role.name());
		}
	}

	@Test
	void theJsonKeysAreTheSamplesKeys() throws Exception {
		Bus a = aBus("Route A");
		onRoute(a, aStudent("Ali", null));
		String real = okOverview(null);
		String sample = Files.readString(Path.of("../docs/contracts/samples/admin-transport-overview/overview.json"));
		for (String path : List.of("$", "$.figures", "$.runs[0]", "$.runs[0].route", "$.runs[0].vehicle",
				"$.runs[0].driver", "$.runs[0].counts")) {
			assertEquals(asMap(sample, path).keySet(), asMap(real, path).keySet(), path);
		}

		String holiday = Files.readString(Path.of("../docs/contracts/samples/admin-transport-overview/overview-holiday.json"));
		setNow(LocalDate.of(2026, 11, 7), LocalTime.of(7, 0));
		String saturday = okOverview(null);
		assertEquals(asMap(holiday, "$").keySet(), asMap(saturday, "$").keySet());
		assertEquals(asMap(holiday, "$.figures").keySet(), asMap(saturday, "$.figures").keySet());

		String future = Files.readString(Path.of("../docs/contracts/samples/admin-transport-overview/overview-future-date.json"));
		MockHttpServletResponse rejected = overview("2026-11-08");
		assertEquals(asMap(future, "$").keySet(), asMap(rejected.getContentAsString(), "$").keySet());
		assertTrue(asMap(future, "$.errors").containsKey("date"));
	}

	// ---- the cases the first version left out (SCRUM-276 review, findings 4, 3, 21, 22) ----

	@Test
	void todayWithARunForOneDirectionOnlyListsTheOtherNotStartedWithItsAbsences() throws Exception {
		Bus a = aBus("Route A");
		UUID parent = aParent();
		UUID ali = aStudent("Ali", parent);
		UUID amal = aStudent("Amal", null);
		onRoute(a, ali, amal);
		String morning = runId(a, "MORNING");
		assertEquals(200, start(a, morning).getStatus());
		absentToday(parent, ali);
		// Only the morning run exists: the afternoon one is taken away, as if it had not been opened yet.
		runRepository.delete(runOf(a, RunDirection.AFTERNOON));

		String body = okOverview(null);

		assertEquals(List.of("IN_PROGRESS", "NOT_STARTED"), JsonPath.read(body, "$.runs[*].state"));
		assertEquals(List.of("MORNING", "AFTERNOON"), JsonPath.read(body, "$.runs[*].direction"));
		Map<String, Object> afternoon = adminRow(body, a.routeId(), "AFTERNOON");
		assertEquals(Map.of("students", 2, "absent", 1, "pickedUp", 0, "droppedOff", 0, "notPresent", 0),
				afternoon.get("counts"));
		assertNull(afternoon.get("startedAt"));
		assertEquals(1, (int) JsonPath.read(body, "$.figures.runs"));
		// The read made nothing: still one run on the day.
		assertEquals(1, runRepository.findBySchoolIdAndRunDateAndRouteIdIn(school, WEDNESDAY,
				List.of(UUID.fromString(a.routeId()))).size());
	}

	@Test
	void aPastDayShowsTheCountsAbsencesAndConfirmationsOfItsRunsAndTheHeadsRowsAgree() throws Exception {
		Bus a = aBus("Route A");
		UUID parent = aParent();
		UUID ali = aStudent("Ali", parent);
		UUID amal = aStudent("Amal", null);
		UUID aya = aStudent("Aya", null);
		onRoute(a, ali, amal, aya);
		String morning = runId(a, "MORNING");
		assertEquals(200, start(a, morning).getStatus());
		absentToday(parent, ali);
		assertEquals(200, confirm(a, morning, amal, "PICKED_UP").getStatus());
		assertEquals(200, confirm(a, morning, aya, "NOT_PRESENT").getStatus());
		assertEquals(200, end(a, morning).getStatus());
		setNow(LocalDate.of(2026, 11, 5), LocalTime.of(7, 0));

		String admin = okOverview(WEDNESDAY.toString());
		String head = headRuns(WEDNESDAY.toString());

		assertEquals(List.of("FINISHED", "NOT_STARTED"), JsonPath.read(admin, "$.runs[*].state"));
		assertEquals(Map.of("students", 3, "absent", 1, "pickedUp", 1, "droppedOff", 0, "notPresent", 1),
				adminRow(admin, a.routeId(), "MORNING").get("counts"));
		for (String direction : List.of("MORNING", "AFTERNOON")) {
			assertEquals(headRow(head, a.routeId(), direction), adminRow(admin, a.routeId(), direction), direction);
		}
		assertEquals(1, (int) JsonPath.read(admin, "$.figures.pickedUp"));
		assertEquals(1, (int) JsonPath.read(admin, "$.figures.notPresent"));
		assertEquals(1, (int) JsonPath.read(admin, "$.figures.absent"));
		assertEquals(asMap(headTotals(WEDNESDAY.toString()), "$.days[0]").get("pickedUp"),
				JsonPath.read(admin, "$.figures.pickedUp"));
	}

	@Test
	void eachSchoolsAdminSeesOnlyTheirOwnRoutesWhenBothSchoolsHaveData() throws Exception {
		Bus a = aBus("Route A");
		onRoute(a, aStudent("Ali", null), aStudent("Amal", null));
		UUID schoolA = school;
		school = UUID.randomUUID();
		schoolSettingsRepository.save(SchoolSettings.builder().schoolId(school)
				.arrivalTime(LocalTime.of(7, 30)).dismissalTime(LocalTime.of(14, 0)).build());
		Bus b = aBus("Route B");
		onRoute(b, aStudent("Bana", null));
		UUID schoolB = school;

		String ofA = send(get(OVERVIEW).with(as(Role.ADMIN, UUID.randomUUID(), schoolA))).getContentAsString();
		String ofB = send(get(OVERVIEW).with(as(Role.ADMIN, UUID.randomUUID(), schoolB))).getContentAsString();

		assertEquals(List.of("Route A", "Route A"), JsonPath.read(ofA, "$.runs[*].route.name"));
		assertEquals(List.of("Route B", "Route B"), JsonPath.read(ofB, "$.runs[*].route.name"));
		assertEquals(2, (int) JsonPath.read(ofA, "$.studentsOnRoutes"));
		assertEquals(1, (int) JsonPath.read(ofB, "$.studentsOnRoutes"));
		assertFalse(ofA.contains(b.routeId()) || ofA.contains(b.vehicleId().toString()));
		assertFalse(ofB.contains(a.routeId()) || ofB.contains(a.vehicleId().toString()));
		// A schoolId sent by the caller is ignored: the school is the admin's own.
		String forged = send(get(OVERVIEW).param("schoolId", schoolB.toString())
				.with(as(Role.ADMIN, UUID.randomUUID(), schoolA))).getContentAsString();
		assertEquals(List.of("Route A", "Route A"), JsonPath.read(forged, "$.runs[*].route.name"));
	}

	@Test
	void aHolidayWithRunsAlreadyMadeHasNoRowsButTheFiguresStillCountThem() throws Exception {
		Bus a = aBus("Route A");
		onRoute(a, aStudent("Ali", null));
		runId(a, "MORNING");
		aHoliday(WEDNESDAY);

		String body = okOverview(null);

		assertEquals("HOLIDAY", JsonPath.read(body, "$.dayType"));
		assertEquals(List.of(), JsonPath.read(body, "$.runs"));
		assertEquals(2, (int) JsonPath.read(body, "$.figures.runs"));
	}

	@Test
	void todayAskedByItsDateOrWithAnEmptyDateListsTheUnopenedRowsLikeTheDefaultCall() throws Exception {
		Bus a = aBus("Route A");
		onRoute(a, aStudent("Ali", null));

		String byDefault = okOverview(null);
		String byDate = okOverview(WEDNESDAY.toString());
		String byEmpty = okOverview("");

		assertEquals(List.of("NOT_STARTED", "NOT_STARTED"), JsonPath.read(byDate, "$.runs[*].state"));
		List<Object> rows = JsonPath.read(byDefault, "$.runs");
		assertEquals(rows, JsonPath.<List<Object>>read(byDate, "$.runs"));
		assertEquals(rows, JsonPath.<List<Object>>read(byEmpty, "$.runs"));
		assertEquals(0, (int) JsonPath.read(headTotals(WEDNESDAY.toString()), "$.days[0].runs"));
	}

	@Test
	void aDateBeforeTheEarliestDayIs400OnDateAndTheEarliestDayItselfIsAnswered() throws Exception {
		for (String tooEarly : List.of("0001-01-01", "2019-12-31")) {
			MockHttpServletResponse response = overview(tooEarly);
			assertEquals(400, response.getStatus(), tooEarly);
			assertEquals("The date must not be before 2020-01-01",
					JsonPath.read(response.getContentAsString(), "$.errors.date"), tooEarly);
		}
		String earliest = okOverview("2020-01-01");
		assertEquals("2020-01-01", JsonPath.read(earliest, "$.date"));
	}

	@Test
	void aWrongMethodIs405WithAllowAndNotA500() throws Exception {
		for (var request : List.of(post(OVERVIEW), put(OVERVIEW), delete(OVERVIEW))) {
			MockHttpServletResponse response = send(request.with(as(Role.ADMIN, UUID.randomUUID())));
			assertEquals(405, response.getStatus(), request.toString());
			assertEquals("GET", response.getHeader("Allow"));
			assertEquals("Method not allowed", JsonPath.read(response.getContentAsString(), "$.detail"));
		}
	}

	@Test
	void theNumberOfStatementsDoesNotGrowWithTheNumberOfRoutes() throws Exception {
		Bus first = aBus("Route 1");
		onRoute(first, aStudent("S1", null));
		okOverview(null); // warm up, so one-time work is not counted
		long withOne = statementsFor(() -> okOverview(null));
		long routesWithOne = statementsFor(() -> send(get(ROUTES).with(head())));

		for (int n = 2; n <= 8; n++) {
			Bus bus = aBus("Route " + n);
			onRoute(bus, aStudent("S" + n, null));
		}
		okOverview(null);
		long withEight = statementsFor(() -> okOverview(null));
		long routesWithEight = statementsFor(() -> send(get(ROUTES).with(head())));

		assertEquals(16, (int) JsonPath.read(okOverview(null), "$.runs.length()"));
		assertEquals(withOne, withEight, "the admin overview must not send more statements for more routes");
		assertEquals(routesWithOne, routesWithEight, "listing routes must not send more statements for more routes");
	}

	/** The SQL statements the app sends while this runs. */
	private long statementsFor(ThrowingRunnable call) throws Exception {
		Statistics statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
		statistics.setStatisticsEnabled(true);
		statistics.clear();
		call.run();
		return statistics.getPrepareStatementCount();
	}

	private interface ThrowingRunnable {

		Object run() throws Exception;
	}

	private Run runOf(Bus bus, RunDirection direction) {
		return runRepository.findBySchoolIdAndRunDateAndRouteIdIn(school, WEDNESDAY, List.of(UUID.fromString(bus.routeId())))
				.stream().filter(run -> run.getDirection() == direction).findFirst().orElseThrow();
	}
}
