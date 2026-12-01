package com.wassel.backend.routes.service;

import com.wassel.backend.drivers.dto.DriverResponse;
import com.wassel.backend.drivers.service.DriverService;
import com.wassel.backend.routes.dto.AssignStudentRequest;
import com.wassel.backend.routes.dto.ChildRouteInfo;
import com.wassel.backend.routes.dto.DriverReassignment;
import com.wassel.backend.routes.dto.DriverRouteResponse;
import com.wassel.backend.routes.dto.DriverRouteStop;
import com.wassel.backend.routes.dto.ProposalOrderResponse;
import com.wassel.backend.routes.dto.ProposalResponse;
import com.wassel.backend.routes.dto.ReorderStopsRequest;
import com.wassel.backend.routes.dto.RouteDriverSummary;
import com.wassel.backend.routes.dto.RouteRequest;
import com.wassel.backend.routes.dto.RouteResponse;
import com.wassel.backend.routes.dto.RouteSchoolResponse;
import com.wassel.backend.routes.dto.RouteSummaryResponse;
import com.wassel.backend.routes.dto.RouteVehicleSummary;
import com.wassel.backend.routes.dto.StopResponse;
import com.wassel.backend.routes.dto.StudentRouteResponse;
import com.wassel.backend.routes.entity.Route;
import com.wassel.backend.routes.entity.RouteProposal;
import com.wassel.backend.routes.entity.RouteVersion;
import com.wassel.backend.routes.dto.BestRoutePlacementResponse;
import com.wassel.backend.routes.dto.BestRouteResponse;
import com.wassel.backend.routes.dto.RouteOptionResponse;
import com.wassel.backend.routes.dto.RouteSkipReason;
import com.wassel.backend.routes.dto.SkippedRouteResponse;
import com.wassel.backend.routes.exception.BestRouteConflictException;
import com.wassel.backend.routes.exception.ActiveRunConflictException;
import com.wassel.backend.routes.exception.ProposalNotFoundException;
import com.wassel.backend.routes.exception.RouteAssignmentConflictException;
import com.wassel.backend.routes.exception.RouteCapacityExceededException;
import com.wassel.backend.routes.exception.RouteDriverChangedException;
import com.wassel.backend.routes.exception.RouteNotFoundException;
import com.wassel.backend.routes.exception.RouteOptimizationConflictException;
import com.wassel.backend.routes.repository.RouteProposalRepository;
import com.wassel.backend.routes.repository.RouteRepository;
import com.wassel.backend.routes.repository.RouteVersionRepository;
import com.wassel.backend.routing.service.Coordinate;
import com.wassel.backend.routing.service.RouteOptimizer;
import com.wassel.backend.routing.service.RouteTimings;
import com.wassel.backend.routing.service.TravelTimes;
import com.wassel.backend.schools.config.SchoolLocationProperties;
import com.wassel.backend.schools.service.SchoolSettingsService;
import com.wassel.backend.students.dto.StudentResponse;
import com.wassel.backend.students.exception.StudentNotActiveException;
import com.wassel.backend.students.service.StudentService;
import com.wassel.backend.vehicles.dto.VehicleResponse;
import com.wassel.backend.vehicles.service.VehicleService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.NestedExceptionUtils;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Manages a school's routes: create, list, edit, delete, which students ride each one
 * (SCRUM-209), and their arrival times (SCRUM-212). Every method takes the school id explicitly
 * and only ever touches that school's routes, so callers can't cross the tenant boundary.
 * Vehicle, driver and student eligibility are checked through
 * {@link VehicleService}/{@link DriverService}/{@link StudentService}, never by touching those
 * modules' repositories or entities directly.
 *
 * <p>{@code studentCount}, {@code seatsLeft}, {@code stops} and every stop's {@code arrivalTime}
 * are always computed fresh from {@code StudentService}/{@link RouteTimings}, never cached on
 * {@code Route} itself — a reorder or a new pin changes them on the next read with nothing to
 * invalidate.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class RouteService {

	private static final String NOT_FOUND_MESSAGE = "Route not found.";

	private static final String VEHICLE_DEACTIVATED_MESSAGE = "Cannot put a deactivated vehicle on a route.";

	private static final String DRIVER_DEACTIVATED_MESSAGE = "Cannot put a deactivated driver on a route.";

	private static final String PROPOSAL_NOT_FOUND_MESSAGE = "Proposal not found.";

	private static final DateTimeFormatter BUS_TIME = DateTimeFormatter.ofPattern("HH:mm");

	private final RouteRepository routeRepository;

	private final RouteProposalRepository proposalRepository;

	private final RouteVersionRepository versionRepository;

	private final RouteOptimizer routeOptimizer;

	private final VehicleService vehicleService;

	private final DriverService driverService;

	private final StudentService studentService;

	private final SchoolSettingsService schoolSettingsService;

	private final SchoolLocationProperties schoolLocation;

	private final TravelTimes travelTimes;

	private final ActiveRunGuard activeRunGuard;

	private final Clock clock;

	/**
	 * The school's routes, oldest first. Four reads however many routes there are (the routes, their vehicles, their
	 * drivers and the student counts), not four per route (SCRUM-276).
	 */
	@Transactional(readOnly = true)
	public List<RouteSummaryResponse> listRoutes(UUID schoolId) {
		List<Route> routes = routeRepository.findBySchoolIdOrderByCreatedAtAsc(schoolId);
		if (routes.isEmpty()) {
			return List.of();
		}
		Map<UUID, VehicleResponse> vehicles = vehicleService.getOwnedVehicles(schoolId,
				routes.stream().map(Route::getVehicleId).collect(Collectors.toSet()));
		Map<UUID, DriverResponse> drivers = driverService.getOwnedDrivers(schoolId,
				routes.stream().map(Route::getDriverId).collect(Collectors.toSet()));
		Map<UUID, Long> counts = studentService.countsByRoute(schoolId,
				routes.stream().map(Route::getId).toList());
		return routes.stream().map(route -> summaryOf(route, vehicles.get(route.getVehicleId()),
				drivers.get(route.getDriverId()), counts.getOrDefault(route.getId(), 0L))).toList();
	}

	@Transactional(readOnly = true)
	public RouteResponse getRoute(UUID schoolId, UUID routeId) {
		return toResponse(schoolId, findOwned(schoolId, routeId));
	}

	/**
	 * For the runs module: the route a driver is on, if any. A driver is on at most one route. The students are
	 * read once and the times, order and guardians all come from that read. Deliberately not
	 * {@code @Transactional}: the arrival times may wait on the road provider (up to its 3 s timeout), and a
	 * transaction around that would hold a database connection the whole time. Each read below is its own short one.
	 */
	public Optional<DriverRouteResponse> findRouteOfDriver(UUID schoolId, UUID driverId) {
		return routeRepository.findBySchoolIdAndDriverId(schoolId, driverId).map(route -> {
			VehicleResponse vehicle = vehicleService.getOwnedVehicle(schoolId, route.getVehicleId());
			DriverResponse driver = driverService.getOwnedDriver(schoolId, route.getDriverId());
			List<StudentResponse> onRoute = studentService.listOnRoute(schoolId, route.getId());
			Map<UUID, LocalTime> arrivals = schedule(onRoute, schoolSettingsService.getTimes(schoolId).arrivalTime())
					.arrivals();
			List<DriverRouteStop> stops = new ArrayList<>(onRoute.size());
			for (int i = 0; i < onRoute.size(); i++) {
				StudentResponse student = onRoute.get(i);
				stops.add(new DriverRouteStop(student.id(), i + 1, student.firstName(), student.lastName(),
						student.address(), student.latitude(), student.longitude(), arrivals.get(student.id()),
						student.guardianName(), student.guardianPhone()));
			}
			return new DriverRouteResponse(route.getId(), route.getName(),
					new RouteVehicleSummary(vehicle.id(), vehicle.plateNumber(), vehicle.capacity()),
					new RouteDriverSummary(driver.id(), driver.firstName(), driver.lastName()), stops);
		});
	}

	/**
	 * For the runs module's live estimate (SCRUM-262): a route's stops in order, with pins and arrival times, or empty
	 * when the route is gone. No vehicle or driver read. Not {@code @Transactional}, like {@link #findRouteOfDriver}:
	 * the arrival times come from the same cached schedule and may wait on the road provider when a pin is new.
	 */
	public Optional<List<StopResponse>> findStops(UUID schoolId, UUID routeId) {
		return routeRepository.findBySchoolIdAndId(schoolId, routeId).map(route -> stopsOf(schoolId, route.getId(),
				schoolSettingsService.getTimes(schoolId).arrivalTime()));
	}

	/** For the runs module: just the id of the route a driver is on, without the stops or any road time. */
	@Transactional(readOnly = true)
	public Optional<UUID> findRouteIdOfDriver(UUID schoolId, UUID driverId) {
		return routeRepository.findBySchoolIdAndDriverId(schoolId, driverId).map(Route::getId);
	}

	/**
	 * These routes' names by id, in one read, for the {@code attendance} module. A route that is gone (deleted) or not
	 * in this school is missing from the map; no stops or road times are worked out.
	 */
	@Transactional(readOnly = true)
	public Map<UUID, String> findRouteNames(UUID schoolId, Collection<UUID> routeIds) {
		if (routeIds.isEmpty()) {
			return Map.of();
		}
		return routeRepository.findBySchoolIdAndIdIn(schoolId, routeIds).stream()
				.collect(Collectors.toMap(Route::getId, Route::getName));
	}

	/**
	 * Works out every route's arrival times once, which fills the road-time cache (a route whose pairs are all
	 * cached never calls the provider again). Called at startup, after a restart empties the cache. One route
	 * that fails is logged and skipped. Not transactional, for the reason {@link #findRouteOfDriver} gives.
	 * shortcut: one request per route, so more routes than the provider's per-minute cap leaves the rest cold
	 * until first use; spread the calls out if a school ever has that many.
	 */
	public void warmTravelTimes() {
		for (Route route : routeRepository.findAll()) {
			try {
				UUID schoolId = route.getSchoolId();
				schedule(studentService.listOnRoute(schoolId, route.getId()),
						schoolSettingsService.getTimes(schoolId).arrivalTime());
			} catch (RuntimeException e) {
				log.warn("Could not warm travel times for route {}: {}", route.getId(), e.getClass().getSimpleName());
			}
		}
	}

	@Transactional
	public RouteResponse createRoute(UUID schoolId, RouteRequest request) {
		VehicleResponse vehicle = requireActiveVehicle(schoolId, request.vehicleId());
		DriverResponse driver = requireUsableDriver(schoolId, request.driverId());
		checkNoConflict(schoolId, vehicle.id(), driver.id(), null);

		Route route = Route.builder()
				.schoolId(schoolId)
				.name(request.name())
				.vehicleId(vehicle.id())
				.driverId(driver.id())
				.build();
		try {
			route = routeRepository.saveAndFlush(route);
		} catch (DataIntegrityViolationException e) {
			throw lostRace(e);
		}
		return toResponse(schoolId, route, vehicle, driver);
	}

	@Transactional
	public RouteResponse editRoute(UUID schoolId, UUID routeId, RouteRequest request) {
		// Vehicle, then route: the order every capacity check locks in (SCRUM-259), so a seat change
		// on the vehicle being put here waits for this, or this for it.
		vehicleService.lockVehicles(schoolId, List.of(request.vehicleId()));
		Route route = findLockedOwned(schoolId, routeId);
		if (!request.vehicleId().equals(route.getVehicleId()) || !request.driverId().equals(route.getDriverId())) {
			activeRunGuard.blockReasonForRouteChange(schoolId, routeId, route.getName()).ifPresent(reason -> {
				throw new ActiveRunConflictException(reason);
			});
		}
		// Only a vehicle or driver being put on the route must be usable: a rename must not fail
		// because the ones it already has were deactivated since.
		VehicleResponse vehicle = request.vehicleId().equals(route.getVehicleId())
				? vehicleService.getOwnedVehicle(schoolId, request.vehicleId())
				: requireActiveVehicle(schoolId, request.vehicleId());
		DriverResponse driver = request.driverId().equals(route.getDriverId())
				? driverService.getOwnedDriver(schoolId, request.driverId())
				: requireUsableDriver(schoolId, request.driverId());
		checkNoConflict(schoolId, vehicle.id(), driver.id(), routeId);
		// A smaller vehicle swapped in must still fit the students already on the route (SCRUM-241); a vehicle
		// kept as it is needs no recheck, since its own capacity change already went through this same rule.
		if (!request.vehicleId().equals(route.getVehicleId())) {
			long currentCount = studentService.countOnRoute(schoolId, routeId);
			if (currentCount > vehicle.capacity()) {
				throw new RouteCapacityExceededException(
						"The route has %d students but the vehicle seats %d.".formatted(currentCount, vehicle.capacity()));
			}
		}

		route.setName(request.name());
		route.setVehicleId(vehicle.id());
		route.setDriverId(driver.id());
		try {
			routeRepository.saveAndFlush(route);
		} catch (DataIntegrityViolationException e) {
			throw lostRace(e);
		}
		return toResponse(schoolId, route, vehicle, driver);
	}

	@Transactional
	public void deleteRoute(UUID schoolId, UUID routeId) {
		// The route's runs are locked before the route, the order a reassignment takes them in (runs, then route), so
		// the two never wait on each other in a circle. A run being started waits for this, or this for it: the guard
		// below judges the state the start leaves, never one it is about to change.
		Route seen = findOwned(schoolId, routeId);
		// A run in progress would be left with no driver able to end it, and its children on a bus until tomorrow.
		activeRunGuard.blockReasonForRouteDelete(schoolId, routeId, seen.getName()).ifPresent(reason -> {
			throw new ActiveRunConflictException(reason);
		});
		Route route = findLockedOwned(schoolId, routeId);
		studentService.clearRoute(schoolId, routeId);
		proposalRepository.deleteForRoute(schoolId, routeId);
		versionRepository.deleteForRoute(schoolId, routeId);
		routeRepository.delete(route);
	}

	/**
	 * Adds a student as the route's new last stop. Capacity is checked against the route's
	 * current occupants before the student is resolved, so a full route answers
	 * {@link RouteCapacityExceededException} even for an unknown student id, the same
	 * "cheapest check first" order {@code OrToolsRouteOptimizer} uses for capacity vs. time.
	 * Re-adding a student already on this exact route skips the capacity check: they're already
	 * counted in {@code currentCount}, so adding them again takes no new seat.
	 * {@link StudentService#assignToRoute} throws 404/409 if the student doesn't exist, belongs
	 * to another school, or isn't active; it also moves a student off any other route they were
	 * already on, so no seat is held on two routes at once. Moving a student who is on a bus today
	 * (a confirmation on a run in progress) off their route is a 409 ({@link ActiveRunConflictException}).
	 * The route's row is locked before anything is counted (SCRUM-259), so two adds, or an add and
	 * a seat change, cannot both pass the capacity check on the same count.
	 */
	@Transactional
	public RouteResponse addStudent(UUID schoolId, UUID routeId, AssignStudentRequest request) {
		Route route = findLockedOwned(schoolId, routeId);
		if (!studentService.isOnRoute(schoolId, request.studentId(), routeId)) {
			VehicleResponse vehicle = vehicleService.getOwnedVehicle(schoolId, route.getVehicleId());
			long currentCount = studentService.countOnRoute(schoolId, routeId);
			if (currentCount >= vehicle.capacity()) {
				throw new RouteCapacityExceededException("The route has %d students but the vehicle seats %d."
						.formatted(currentCount, vehicle.capacity()));
			}
			// Not on this route yet, so this may move them off another one; re-adding one already here moves no one.
			requireNotOnABus(schoolId, request.studentId());
		}
		studentService.assignToRoute(schoolId, request.studentId(), routeId);
		return toResponse(schoolId, route);
	}

	/**
	 * 404s if the student exists but isn't currently a stop on this particular route, and 409s
	 * ({@link ActiveRunConflictException}) while they are on a bus today. The 404 is checked first, so a wrong
	 * route is never answered with a 409 about the right one.
	 */
	@Transactional
	public RouteResponse removeStudent(UUID schoolId, UUID routeId, UUID studentId) {
		Route route = findOwned(schoolId, routeId);
		if (studentService.isOnRoute(schoolId, studentId, routeId)) {
			requireNotOnABus(schoolId, studentId);
		}
		studentService.removeFromRoute(schoolId, studentId, routeId);
		return toResponse(schoolId, route);
	}

	/**
	 * Sets the route's whole stop order by hand (SCRUM-210): the fallback that keeps the route
	 * usable before the optimizer (SCRUM-202/203) proposes one. {@link StudentService#reorderRoute}
	 * rejects a list that repeats a student or doesn't contain exactly the route's current stops.
	 */
	@Transactional
	public RouteResponse reorderStops(UUID schoolId, UUID routeId, ReorderStopsRequest request) {
		Route route = findOwned(schoolId, routeId);
		studentService.reorderRoute(schoolId, routeId, request.studentIds());
		return toResponse(schoolId, route);
	}

	/**
	 * Asks the optimizer for a better order and saves it as the route's one pending proposal
	 * (SCRUM-203); the route itself is not changed. Every call that gets as far as the optimizer
	 * clears the previous proposal first, even when this answer is not feasible, so an older
	 * proposal can never be applied after a newer one found nothing. A route with no stops, no
	 * school arrival time or a stop without a pin can't be optimized (409), and that leaves the
	 * previous proposal as it was.
	 *
	 * <p>ponytail: the solve (at most 2 s) runs inside this transaction and holds a connection;
	 * fine for one school, read the route first and save after if pool pressure ever shows up.
	 */
	@Transactional
	public ProposalResponse propose(UUID schoolId, UUID routeId) {
		Route route = findOwned(schoolId, routeId);
		List<StudentResponse> onRoute = studentService.listOnRoute(schoolId, routeId);
		LocalTime schoolArrival = schoolSettingsService.getTimes(schoolId).arrivalTime();
		if (onRoute.isEmpty()) {
			throw new RouteOptimizationConflictException("The route has no stops to optimize.");
		}
		if (schoolArrival == null) {
			throw new RouteOptimizationConflictException("The school's arrival time is not set.");
		}
		List<StudentResponse> unpinned = onRoute.stream().filter(student -> !hasPin(student)).toList();
		if (!unpinned.isEmpty()) {
			String names = unpinned.stream().map(student -> student.firstName() + " " + student.lastName())
					.collect(Collectors.joining(", "));
			throw new RouteOptimizationConflictException("These students have no map pin: " + names + ".",
					unpinned.stream().map(StudentResponse::id).toList());
		}

		int capacity = vehicleService.getOwnedVehicle(schoolId, route.getVehicleId()).capacity();
		List<RouteOptimizer.Stop> stops = onRoute.stream()
				.map(student -> new RouteOptimizer.Stop(student.id(), pinOf(student))).toList();
		RouteOptimizer.Plan plan = routeOptimizer.optimize(stops, schoolCoordinate(), capacity, schoolArrival);

		Schedule currentSchedule = schedule(onRoute, schoolArrival);
		ProposalOrderResponse current = new ProposalOrderResponse(currentSchedule.drivingTime().toMinutes(),
				stopsOf(onRoute, currentSchedule.arrivals()));
		proposalRepository.deleteForRoute(schoolId, routeId);
		if (!plan.feasible()) {
			return new ProposalResponse(null, false, current, null, plan.reasons());
		}

		List<UUID> proposedOrder = plan.stops().stream().map(RouteOptimizer.PlannedStop::studentId).toList();
		RouteProposal proposal;
		try {
			proposal = proposalRepository.saveAndFlush(RouteProposal.builder().schoolId(schoolId).routeId(routeId)
					.baseOrder(onRoute.stream().map(StudentResponse::id).toList()).proposedOrder(proposedOrder)
					.build());
		} catch (DataIntegrityViolationException e) {
			// Two proposes at once: both cleared the old proposal, and the unique route_id let one insert win.
			throw new RouteOptimizationConflictException("Another optimization of this route was just made. Try again.");
		}

		Map<UUID, StudentResponse> byId = onRoute.stream().collect(Collectors.toMap(StudentResponse::id, s -> s));
		Map<UUID, LocalTime> proposedArrivals = new HashMap<>();
		plan.stops().forEach(stop -> proposedArrivals.put(stop.studentId(), stop.arrivalTime()));
		ProposalOrderResponse proposed = new ProposalOrderResponse(plan.totalDrivingTime().toMinutes(),
				stopsOf(proposedOrder.stream().map(byId::get).toList(), proposedArrivals));
		return new ProposalResponse(proposal.getId(), true, current, proposed, List.of());
	}

	/**
	 * Makes a pending proposal the route's order and keeps the order it replaces as a version.
	 * The proposal is claimed with a delete that reports whether it removed a row, so two applies
	 * of the same proposal can't both succeed (the loser gets the 404 of a proposal that is gone).
	 * A 409 for a route whose stops or order changed since the proposal rolls the claim back, so
	 * the proposal stays.
	 *
	 * <p>ponytail: a manual reorder or a student change that commits between the comparison and
	 * the write below is overwritten. Closing it takes a route-row lock that every stop-changing
	 * method also takes.
	 */
	@Transactional
	public RouteResponse applyProposal(UUID schoolId, UUID routeId, UUID proposalId) {
		Route route = findOwned(schoolId, routeId);
		RouteProposal proposal = proposalRepository.findBySchoolIdAndRouteIdAndId(schoolId, routeId, proposalId)
				.orElseThrow(() -> new ProposalNotFoundException(PROPOSAL_NOT_FOUND_MESSAGE));
		if (proposalRepository.claim(schoolId, routeId, proposalId) == 0) {
			throw new ProposalNotFoundException(PROPOSAL_NOT_FOUND_MESSAGE);
		}
		List<UUID> currentOrder = studentService.listOnRoute(schoolId, routeId).stream()
				.map(StudentResponse::id).toList();
		if (!currentOrder.equals(proposal.getBaseOrder())) {
			throw new RouteOptimizationConflictException(
					"The route's stops or their order changed since this proposal was made. Optimize again.");
		}
		versionRepository.save(RouteVersion.builder().schoolId(schoolId).routeId(routeId).stopOrder(currentOrder)
				.build());
		studentService.reorderRoute(schoolId, routeId, proposal.getProposedOrder());
		return toResponse(schoolId, route);
	}

	/** Drops a pending proposal; the route is untouched. 404 if it is already gone. */
	@Transactional
	public void discardProposal(UUID schoolId, UUID routeId, UUID proposalId) {
		findOwned(schoolId, routeId);
		if (proposalRepository.claim(schoolId, routeId, proposalId) == 0) {
			throw new ProposalNotFoundException(PROPOSAL_NOT_FOUND_MESSAGE);
		}
	}

	/**
	 * This student's current route and display position (SCRUM-238/239), or empty if they're not
	 * on a route, or their route vanished between the lookup and this call (treated the same as
	 * "no route" rather than a 404 that names a route the caller never asked about). The route id
	 * itself comes from {@link StudentService#getRouteId}, since {@code routeId} is a column on
	 * {@code Student}, not on {@code Route}; position is this student's rank in
	 * {@link StudentService#listOnRoute}'s order, matching how every other response numbers stops.
	 */
	@Transactional(readOnly = true)
	public Optional<StudentRouteResponse> findStudentRoute(UUID schoolId, UUID studentId) {
		UUID routeId = studentService.getRouteId(schoolId, studentId);
		if (routeId == null) {
			return Optional.empty();
		}
		return routeRepository.findBySchoolIdAndId(schoolId, routeId).flatMap(route -> {
			List<StudentResponse> stops = studentService.listOnRoute(schoolId, routeId);
			for (int i = 0; i < stops.size(); i++) {
				if (stops.get(i).id().equals(studentId)) {
					return Optional.of(new StudentRouteResponse(route.getId(), route.getName(), i + 1));
				}
			}
			return Optional.empty();
		});
	}

	/**
	 * The route, driver, vehicle and expected pickup time of each of these children (SCRUM-240), for the
	 * {@code parent} module. A child on no route, or whose route vanished, is missing from the answer (the same
	 * "no route" treatment {@link #findStudentRoute} gives). The pickup time is the child's arrival time from the
	 * same {@link #schedule} the route's own stops use, so it is null exactly when theirs would be (no pin, no school
	 * arrival time, or a route that would start before 06:00). The work is per distinct route, not per child:
	 * siblings share one route read, one roster read and one schedule.
	 */
	@Transactional(readOnly = true)
	public Map<UUID, ChildRouteInfo> findRoutesForChildren(UUID schoolId, Collection<UUID> studentIds) {
		Map<UUID, UUID> routeOfChild = studentService.findRouteIds(schoolId, studentIds);
		Map<UUID, ChildRouteInfo> result = new HashMap<>();
		if (routeOfChild.isEmpty()) {
			return result;
		}
		LocalTime schoolArrival = schoolSettingsService.getTimes(schoolId).arrivalTime();
		routeOfChild.values().stream().distinct().forEach(routeId ->
				routeRepository.findBySchoolIdAndId(schoolId, routeId).ifPresent(route -> {
					DriverResponse driver = driverService.getOwnedDriver(schoolId, route.getDriverId());
					VehicleResponse vehicle = vehicleService.getOwnedVehicle(schoolId, route.getVehicleId());
					Map<UUID, LocalTime> arrivals = schedule(studentService.listOnRoute(schoolId, routeId), schoolArrival)
							.arrivals();
					routeOfChild.forEach((studentId, childRouteId) -> {
						if (childRouteId.equals(routeId)) {
							result.put(studentId, new ChildRouteInfo(route.getId(), route.getName(),
									new ChildRouteInfo.Driver(driver.id(), driver.firstName(), driver.lastName(),
											driver.phone()),
									new RouteVehicleSummary(vehicle.id(), vehicle.plateNumber(), vehicle.capacity()),
									arrivals.get(studentId)));
						}
					});
				}));
		return result;
	}

	/**
	 * Gives the route to another driver, for a run's reassignment (SCRUM-264). Joins the caller's transaction, which
	 * has locked the route's run rows first (run rows, then this route row). The route's current driver must be
	 * {@code fromDriverId}, unless it already is {@code toDriverId}: then nothing changes, so a retry is harmless.
	 * Unlike {@link #editRoute} it never asks {@code ActiveRunGuard}: changing the driver mid-run is the point. The
	 * replacement must be active and on no other route; the vehicle stays.
	 */
	@Transactional
	public DriverReassignment reassignDriver(UUID schoolId, UUID routeId, UUID fromDriverId, UUID toDriverId) {
		Route route = findLockedOwned(schoolId, routeId);
		DriverResponse current = driverService.getOwnedDriver(schoolId, route.getDriverId());
		if (toDriverId.equals(current.id())) {
			return new DriverReassignment(RouteDriverSummary.of(current), RouteDriverSummary.of(current));
		}
		if (!fromDriverId.equals(current.id())) {
			throw new RouteDriverChangedException("The driver of this run is now %s %s. Reload and try again."
					.formatted(current.firstName(), current.lastName()));
		}
		DriverResponse replacement = driverService.getOwnedDriver(schoolId, toDriverId);
		if ("deactivated".equals(replacement.status())) {
			throw new RouteAssignmentConflictException("driverId", DRIVER_DEACTIVATED_MESSAGE);
		}
		if (!"active".equals(replacement.status())) {
			throw new RouteAssignmentConflictException("driverId", "Driver has not set up their account yet.");
		}
		findByDriver(schoolId, toDriverId, routeId).ifPresent(taken -> {
			throw new RouteAssignmentConflictException("driverId",
					"Driver is already on route \"%s\".".formatted(taken.getName()));
		});
		try {
			routeRepository.updateDriverId(schoolId, routeId, toDriverId);
		} catch (DataIntegrityViolationException e) {
			// Only the driver is written, so only the driver's unique key can be the race. Anything else is a bug:
			// it stays a 500, and is not reported as a vehicle problem.
			if (!violatesDriverKey(e)) {
				throw e;
			}
			throw lostRace(e);
		}
		return new DriverReassignment(RouteDriverSummary.of(current), RouteDriverSummary.of(replacement));
	}

	/** Who drives the route as stored now, for a run to re-check under its lock (SCRUM-264). No road-provider wait. */
	@Transactional(readOnly = true)
	public Optional<UUID> findDriverIdOfRoute(UUID schoolId, UUID routeId) {
		return routeRepository.findDriverIdBySchoolIdAndId(schoolId, routeId);
	}

	/**
	 * Takes a student off the route they are on, if any, for archiving or pausing them (SCRUM-270). A student with a
	 * confirmation on a run in progress today stays until it ends (409, {@link ActiveRunConflictException}), as in
	 * {@link #removeStudent}. A student on no route is left as they are.
	 */
	@Transactional
	public void releaseFromRoute(UUID schoolId, UUID studentId) {
		UUID routeId = studentService.getRouteId(schoolId, studentId);
		if (routeId == null) {
			return;
		}
		requireNotOnABus(schoolId, studentId);
		studentService.removeFromRoute(schoolId, studentId, routeId);
	}

	/**
	 * The routes this student could go on, best first (SCRUM-270, docs/contracts/roster.md): for each route of the school
	 * that has a seat, the stop position that adds the fewest driving minutes ({@link RouteTimings}, so the same legs and
	 * the same "first pickup not before 06:00" rule as the route's own schedule), ties broken by route name. A full route,
	 * and a route that could not be driven whatever the place, are skipped with the reason. Changes nothing. The student
	 * must be active, on no route, with a pin, and the school must have an arrival time (409 otherwise).
	 *
	 * <p>shortcut: one travel-time matrix per route that has a seat, so a school with many routes asks the road provider
	 * once for each (its cache serves every pair it already knows); one matrix for the whole fleet would pass the
	 * provider's size limit.
	 */
	@Transactional(readOnly = true)
	public BestRouteResponse bestRoutes(UUID schoolId, UUID studentId) {
		StudentResponse student = requirePlaceable(schoolId, studentId);
		LocalTime schoolArrival = requireSchoolArrival(schoolId);
		List<RouteOptionResponse> options = new ArrayList<>();
		List<SkippedRouteResponse> skipped = new ArrayList<>();
		for (Route route : routeRepository.findBySchoolIdOrderByCreatedAtAsc(schoolId)) {
			Placement placement = place(route, student, schoolArrival);
			if (placement.option() != null) {
				options.add(placement.option());
			}
			else {
				skipped.add(new SkippedRouteResponse(route.getId(), route.getName(), placement.skipped()));
			}
		}
		options.sort(Comparator.comparingInt(RouteOptionResponse::extraMinutes)
				.thenComparing(RouteOptionResponse::routeName).thenComparing(RouteOptionResponse::routeId));
		return new BestRouteResponse(studentId, options.isEmpty() ? null : options.get(0), List.copyOf(options),
				List.copyOf(skipped));
	}

	/**
	 * Puts the student on the best route at the best place ({@link #bestRoutes}). The chosen route's row is locked and
	 * its seats and schedule are worked out again under the lock (SCRUM-259), so two students cannot both take the last
	 * seat: the later one is told the route changed (409) and can ask again. Answers with where, what it added and the
	 * route as it is now. 409 when no route can take them.
	 *
	 * <p>ponytail: the matrices are read inside this transaction and may wait on the road provider (its 3 s timeout) while
	 * it holds a connection, as {@link #propose} does; fine for one school.
	 */
	@Transactional
	public BestRoutePlacementResponse placeOnBestRoute(UUID schoolId, UUID studentId) {
		RouteOptionResponse choice = bestRoutes(schoolId, studentId).recommended();
		if (choice == null) {
			throw new BestRouteConflictException(
					"No route has a free seat and a schedule that can be driven for this student.");
		}
		Route route = findLockedOwned(schoolId, choice.routeId());
		StudentResponse student = requirePlaceable(schoolId, studentId);
		RouteOptionResponse now = place(route, student, requireSchoolArrival(schoolId)).option();
		if (now == null) {
			throw new BestRouteConflictException("The route filled up or changed while it was being chosen. Try again.");
		}
		studentService.assignToRouteAt(schoolId, studentId, route.getId(), now.position());
		return new BestRoutePlacementResponse(now.position(), now.extraMinutes(), now.arrivalTime(),
				toResponse(schoolId, route));
	}

	/** The student, if they may be placed: active, on no route, with a pin (409 each). 404 if they are not in the school. */
	private StudentResponse requirePlaceable(UUID schoolId, UUID studentId) {
		StudentResponse student = studentService.getStudent(schoolId, studentId);
		if (!"active".equals(student.status())) {
			throw new StudentNotActiveException("Only active students can be placed on a route.");
		}
		if (studentService.getRouteId(schoolId, studentId) != null) {
			throw new BestRouteConflictException(
					"The student is already on a route. Take them off it first, or move them by hand.");
		}
		if (!hasPin(student)) {
			throw new BestRouteConflictException("The student has no pin yet. Set their address or place the pin first.");
		}
		return student;
	}

	private LocalTime requireSchoolArrival(UUID schoolId) {
		LocalTime arrival = schoolSettingsService.getTimes(schoolId).arrivalTime();
		if (arrival == null) {
			throw new BestRouteConflictException(
					"The school's arrival time is not set, so no pickup time can be worked out.");
		}
		return arrival;
	}

	/** The best place on one route, or why there is none. */
	private record Placement(RouteOptionResponse option, RouteSkipReason skipped) {
	}

	private Placement place(Route route, StudentResponse student, LocalTime schoolArrival) {
		UUID schoolId = route.getSchoolId();
		int seats = vehicleService.getOwnedVehicle(schoolId, route.getVehicleId()).capacity();
		List<StudentResponse> stops = studentService.listOnRoute(schoolId, route.getId());
		if (seats - stops.size() < 1) {
			return new Placement(null, RouteSkipReason.FULL);
		}
		// Only pinned stops are on the schedule (the contract skips the others), so the cost is worked out over them and
		// the place is mapped back to the full list of stops afterwards.
		List<Integer> pinnedAt = new ArrayList<>();
		List<Coordinate> points = new ArrayList<>();
		for (int i = 0; i < stops.size(); i++) {
			if (hasPin(stops.get(i))) {
				pinnedAt.add(i);
				points.add(pinOf(stops.get(i)));
			}
		}
		int pinned = pinnedAt.size();
		points.add(pinOf(student));
		points.add(schoolCoordinate());
		Duration[][] matrix = travelTimes.matrix(points);
		int newPoint = pinned;
		int schoolPoint = pinned + 1;
		int[] current = new int[pinned];
		for (int i = 0; i < pinned; i++) {
			current[i] = i;
		}
		long base = pinned == 0 ? 0
				: RouteTimings.schedule(matrix, current, schoolPoint, schoolArrival).drivingTime().toMinutes();
		int bestSlot = -1;
		long bestExtra = 0;
		RouteTimings.Timing bestTiming = null;
		for (int slot = 0; slot <= pinned; slot++) {
			int[] order = new int[pinned + 1];
			int at = 0;
			for (int i = 0; i < slot; i++) {
				order[at++] = i;
			}
			order[at++] = newPoint;
			for (int i = slot; i < pinned; i++) {
				order[at++] = i;
			}
			RouteTimings.Timing timing = RouteTimings.schedule(matrix, order, schoolPoint, schoolArrival);
			if (timing.startsTooEarly()) {
				continue;
			}
			long extra = timing.drivingTime().toMinutes() - base;
			if (bestSlot < 0 || extra < bestExtra) {
				bestSlot = slot;
				bestExtra = extra;
				bestTiming = timing;
			}
		}
		if (bestSlot < 0) {
			return new Placement(null, RouteSkipReason.STARTS_TOO_EARLY);
		}
		int index;
		if (pinned == 0) {
			index = stops.size();
		}
		else if (bestSlot < pinned) {
			index = pinnedAt.get(bestSlot);
		}
		else {
			index = pinnedAt.get(pinned - 1) + 1;
		}
		return new Placement(new RouteOptionResponse(route.getId(), route.getName(), index + 1, (int) bestExtra,
				bestTiming.arrivals().get(bestSlot), seats - stops.size()), null);
	}

	private VehicleResponse requireActiveVehicle(UUID schoolId, UUID vehicleId) {
		VehicleResponse vehicle = vehicleService.getOwnedVehicle(schoolId, vehicleId);
		if (!vehicle.isActive()) {
			throw new RouteAssignmentConflictException("vehicleId", VEHICLE_DEACTIVATED_MESSAGE);
		}
		return vehicle;
	}

	private DriverResponse requireUsableDriver(UUID schoolId, UUID driverId) {
		DriverResponse driver = driverService.getOwnedDriver(schoolId, driverId);
		if ("deactivated".equals(driver.status())) {
			throw new RouteAssignmentConflictException("driverId", DRIVER_DEACTIVATED_MESSAGE);
		}
		return driver;
	}

	/**
	 * Two requests claimed the same vehicle or driver at once and the unique constraints were the
	 * backstop for {@link #checkNoConflict}. PostgreSQL aborts the transaction when a statement
	 * fails, so nothing may query before this is thrown; the constraint name says which one lost.
	 * The other route's name is not known here, unlike the message {@code checkNoConflict} gives.
	 */
	private RouteAssignmentConflictException lostRace(DataIntegrityViolationException e) {
		return violatesDriverKey(e)
				? new RouteAssignmentConflictException("driverId", "Driver is already on another route.")
				: new RouteAssignmentConflictException("vehicleId", "Vehicle is already on another route.");
	}

	private static boolean violatesDriverKey(DataIntegrityViolationException e) {
		return String.valueOf(NestedExceptionUtils.getMostSpecificCause(e).getMessage()).toLowerCase()
				.contains("uq_routes_school_driver");
	}

	/** {@code excludedRouteId} is null for create (no route to exclude yet) or the route being edited. */
	private void checkNoConflict(UUID schoolId, UUID vehicleId, UUID driverId, UUID excludedRouteId) {
		findByVehicle(schoolId, vehicleId, excludedRouteId).ifPresent(taken -> {
			throw new RouteAssignmentConflictException("vehicleId",
					"Vehicle is already on route \"%s\".".formatted(taken.getName()));
		});
		findByDriver(schoolId, driverId, excludedRouteId).ifPresent(taken -> {
			throw new RouteAssignmentConflictException("driverId",
					"Driver is already on route \"%s\".".formatted(taken.getName()));
		});
	}

	private Optional<Route> findByVehicle(UUID schoolId, UUID vehicleId, UUID excludedRouteId) {
		return excludedRouteId == null ? routeRepository.findBySchoolIdAndVehicleId(schoolId, vehicleId)
				: routeRepository.findBySchoolIdAndVehicleIdAndIdNot(schoolId, vehicleId, excludedRouteId);
	}

	private Optional<Route> findByDriver(UUID schoolId, UUID driverId, UUID excludedRouteId) {
		return excludedRouteId == null ? routeRepository.findBySchoolIdAndDriverId(schoolId, driverId)
				: routeRepository.findBySchoolIdAndDriverIdAndIdNot(schoolId, driverId, excludedRouteId);
	}

	/**
	 * A student with a confirmation on a run in progress today stays on their route until the run ends (409). The
	 * text is built here: the name and the route are this side's to read, and the time is in the {@link Clock}'s zone.
	 */
	private void requireNotOnABus(UUID schoolId, UUID studentId) {
		activeRunGuard.studentOnBus(schoolId, studentId).ifPresent(bus -> {
			String bound = routeRepository.findBySchoolIdAndId(schoolId, bus.routeId())
					.map(route -> "the " + route.getName() + " bus").orElse("a bus");
			throw new ActiveRunConflictException("%s is on %s (%s %s). Move them after the run ends.".formatted(
					studentService.getStudent(schoolId, studentId).firstName(), bound, bus.action(),
					BUS_TIME.format(bus.at().atZone(clock.getZone()))));
		});
	}

	private Route findOwned(UUID schoolId, UUID routeId) {
		return routeRepository.findBySchoolIdAndId(schoolId, routeId)
				.orElseThrow(() -> new RouteNotFoundException(NOT_FOUND_MESSAGE));
	}

	private Route findLockedOwned(UUID schoolId, UUID routeId) {
		return routeRepository.findLockedBySchoolIdAndId(schoolId, routeId)
				.orElseThrow(() -> new RouteNotFoundException(NOT_FOUND_MESSAGE));
	}

	private RouteSummaryResponse summaryOf(Route route, VehicleResponse vehicle, DriverResponse driver) {
		return summaryOf(route, vehicle, driver, studentService.countOnRoute(route.getSchoolId(), route.getId()));
	}

	private RouteSummaryResponse summaryOf(Route route, VehicleResponse vehicle, DriverResponse driver, long students) {
		int studentCount = (int) students;
		return new RouteSummaryResponse(route.getId(), route.getName(),
				new RouteVehicleSummary(vehicle.id(), vehicle.plateNumber(), vehicle.capacity()),
				new RouteDriverSummary(driver.id(), driver.firstName(), driver.lastName()),
				studentCount, vehicle.capacity() - studentCount);
	}

	private RouteResponse toResponse(UUID schoolId, Route route) {
		return toResponse(schoolId, route, vehicleService.getOwnedVehicle(schoolId, route.getVehicleId()),
				driverService.getOwnedDriver(schoolId, route.getDriverId()));
	}

	private RouteResponse toResponse(UUID schoolId, Route route, VehicleResponse vehicle, DriverResponse driver) {
		RouteSummaryResponse summary = summaryOf(route, vehicle, driver);
		LocalTime schoolArrival = schoolSettingsService.getTimes(schoolId).arrivalTime();
		RouteSchoolResponse school = new RouteSchoolResponse(schoolLocation.latitude(), schoolLocation.longitude(),
				schoolArrival);
		return new RouteResponse(summary.id(), summary.name(), summary.vehicle(), summary.driver(),
				summary.studentCount(), summary.seatsLeft(), school, stopsOf(schoolId, route.getId(), schoolArrival));
	}

	/** In position order, with each pinned stop's arrival time (SCRUM-212), or null per {@link #schedule}. */
	private List<StopResponse> stopsOf(UUID schoolId, UUID routeId, LocalTime schoolArrival) {
		List<StudentResponse> onRoute = studentService.listOnRoute(schoolId, routeId);
		return stopsOf(onRoute, schedule(onRoute, schoolArrival).arrivals());
	}

	/** The given students as stops numbered 1..n in the order given, each with its time from {@code arrivalTimes} if any. */
	private List<StopResponse> stopsOf(List<StudentResponse> inOrder, Map<UUID, LocalTime> arrivalTimes) {
		List<StopResponse> stops = new ArrayList<>(inOrder.size());
		for (int i = 0; i < inOrder.size(); i++) {
			StudentResponse student = inOrder.get(i);
			stops.add(new StopResponse(student.id(), i + 1, student.firstName(), student.lastName(),
					student.address(), student.latitude(), student.longitude(), arrivalTimes.get(student.id())));
		}
		return stops;
	}

	/** Each pinned stop's arrival time and the route's total driving time, from {@link #schedule}. */
	private record Schedule(Map<UUID, LocalTime> arrivals, Duration drivingTime) {
	}

	/**
	 * The arrival-time rule from the routing contract: backwards from the school's arrival time,
	 * over only the stops that have a pin, in position order ({@link RouteTimings}). No arrival
	 * times (an empty map) when the school's arrival time isn't set yet, no stop has a pin, or the
	 * computed schedule isn't drivable ({@link RouteTimings.Timing#startsTooEarly()}) — the
	 * contract treats that as "no times" rather than publishing a schedule that starts before a
	 * bus realistically could. The driving time is still the sum of the legs in that last case, and
	 * zero in the first two.
	 */
	private Schedule schedule(List<StudentResponse> onRoute, LocalTime schoolArrival) {
		List<StudentResponse> pinned = onRoute.stream().filter(this::hasPin).toList();
		if (schoolArrival == null || pinned.isEmpty()) {
			return new Schedule(Map.of(), Duration.ZERO);
		}
		List<Coordinate> pins = pinned.stream().map(this::pinOf).toList();
		RouteTimings.Timing timing = RouteTimings.schedule(travelTimes, pins, schoolCoordinate(), schoolArrival);
		if (timing.startsTooEarly()) {
			return new Schedule(Map.of(), timing.drivingTime());
		}
		Map<UUID, LocalTime> arrivalTimes = new HashMap<>();
		for (int i = 0; i < pinned.size(); i++) {
			arrivalTimes.put(pinned.get(i).id(), timing.arrivals().get(i));
		}
		return new Schedule(arrivalTimes, timing.drivingTime());
	}

	private boolean hasPin(StudentResponse student) {
		return student.latitude() != null && student.longitude() != null;
	}

	private Coordinate pinOf(StudentResponse student) {
		return new Coordinate(student.latitude().doubleValue(), student.longitude().doubleValue());
	}

	private Coordinate schoolCoordinate() {
		return new Coordinate(schoolLocation.latitude().doubleValue(), schoolLocation.longitude().doubleValue());
	}
}
