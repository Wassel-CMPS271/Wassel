package com.wassel.backend.students.service;

import com.wassel.backend.geocoding.service.GeocodeResult;
import com.wassel.backend.geocoding.service.Geocoder;
import com.wassel.backend.students.dto.CreateStudentRequest;
import com.wassel.backend.students.dto.ImportRowResult;
import com.wassel.backend.students.dto.ImportStudentRow;
import com.wassel.backend.students.dto.ImportStudentsRequest;
import com.wassel.backend.students.dto.ImportStudentsResponse;
import com.wassel.backend.students.dto.LinkParentRequest;
import com.wassel.backend.students.dto.StudentResponse;
import com.wassel.backend.students.dto.UpdateStudentAddressRequest;
import com.wassel.backend.students.dto.UpdateStudentLocationRequest;
import com.wassel.backend.students.entity.Student;
import com.wassel.backend.students.entity.StudentStatus;
import com.wassel.backend.students.exception.InvalidImportException;
import com.wassel.backend.students.exception.InvalidStopOrderException;
import com.wassel.backend.students.exception.StudentAlreadyExistsException;
import com.wassel.backend.students.exception.StudentNotActiveException;
import com.wassel.backend.students.exception.StudentNotFoundException;
import com.wassel.backend.students.exception.StudentStatusConflictException;
import com.wassel.backend.students.repository.StudentRepository;
import com.wassel.backend.users.entity.Role;
import com.wassel.backend.users.service.UserService;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validator;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Manages a school's student roster. Every method takes the school id explicitly and only ever
 * touches that school's students, so callers can't cross the tenant boundary. Parent eligibility
 * for linking is checked through {@link UserService}, never by touching the users module's
 * repository or entity directly (beyond the {@code users.entity.User}/{@code Role} types every
 * module may reference).
 */
@Service
@RequiredArgsConstructor
public class StudentService {

	private static final String DUPLICATE_MESSAGE_FORMAT =
			"A student named %s %s with guardian phone %s already exists.";

	private static final String NOT_FOUND_MESSAGE = "Student not found.";

	private static final String NOT_ACTIVE_MESSAGE = "Only active students can be added to a route.";

	private static final String NOT_ON_ROUTE_MESSAGE = "Student is not on this route.";

	/** The status changes the roster allows (SCRUM-270); asking for the status a student already has is always fine. */
	private static final Map<StudentStatus, Set<StudentStatus>> ALLOWED_CHANGES = Map.of(
			StudentStatus.ACTIVE, Set.of(StudentStatus.PAUSED, StudentStatus.INACTIVE),
			StudentStatus.PAUSED, Set.of(StudentStatus.ACTIVE, StudentStatus.INACTIVE),
			StudentStatus.INACTIVE, Set.of(StudentStatus.ACTIVE));

	private static final String DUPLICATE_STOP_MESSAGE = "A student appears more than once in the new order.";

	private static final String STOPS_DONT_MATCH_MESSAGE =
			"The new order must contain exactly the route's current stops.";

	private final StudentRepository studentRepository;

	private final UserService userService;

	private final Geocoder geocoder;

	private final Validator validator;

	/**
	 * The school's students, oldest first, optionally narrowed by a free-text query (matched
	 * against first name, last name, and guardian name), status, grade, and/or route. A blank or
	 * {@code "all"} value, or an unrecognized status, is treated as "no filter on that dimension",
	 * matching the leniency of the frontend's mock filters.
	 */
	@Transactional(readOnly = true)
	public List<StudentResponse> listStudents(UUID schoolId, String query, String status, String grade,
			String route) {
		return studentRepository
				.search(schoolId, parseStatus(status), normalize(grade), normalize(route), normalize(query))
				.stream()
				.map(this::toResponse)
				.toList();
	}

	/**
	 * An address is optional (SCRUM-213); when given, it's geocoded the same as a later address
	 * change (SCRUM-211) — a brand-new student has no pin yet, so there's nothing manually placed
	 * to protect, unlike {@link #updateAddress}.
	 */
	@Transactional
	public StudentResponse addStudent(UUID schoolId, CreateStudentRequest request) {
		if (studentRepository.existsBySchoolIdAndFirstNameIgnoreCaseAndLastNameIgnoreCaseAndGuardianPhone(
				schoolId, request.firstName(), request.lastName(), request.guardianPhone())) {
			throw new StudentAlreadyExistsException(DUPLICATE_MESSAGE_FORMAT
					.formatted(request.firstName(), request.lastName(), request.guardianPhone()));
		}

		Student.StudentBuilder student = Student.builder()
				.schoolId(schoolId)
				.firstName(request.firstName())
				.lastName(request.lastName())
				.grade(request.grade())
				.guardianName(request.guardianName())
				.guardianPhone(request.guardianPhone())
				.status(StudentStatus.ACTIVE)
				.address(request.address());
		if (request.address() != null) {
			Optional<GeocodeResult> result = geocoder.geocode(request.address());
			student.latitude(result.map(GeocodeResult::latitude).orElse(null));
			student.longitude(result.map(GeocodeResult::longitude).orElse(null));
		}
		return toResponse(studentRepository.saveAndFlush(student.build()));
	}

	/** The most rows one import may carry, counted as sent. */
	public static final int MAX_IMPORT_ROWS = 500;

	private static final String IMPORT_SIZE_MESSAGE = "Import between 1 and " + MAX_IMPORT_ROWS + " students at a time.";

	private static final String IMPORT_ROW_NUMBER_MESSAGE = "Every row needs a row number of 1 or more.";

	/**
	 * Adds many students at once and answers for every row (SCRUM-300, docs/contracts/students-import.md). A request that is
	 * malformed as a whole (no rows, over 500, a missing or repeated row number) throws {@link InvalidImportException} and
	 * creates nobody. Otherwise each row stands alone: it is checked as single create checks its body (one message per
	 * field), then against the roster and against the earlier valid rows of the request, and only then is it created or
	 * rejected. The created rows are saved together in one transaction, in request order, so an unexpected failure saves
	 * nobody. No address is read, so nothing is geocoded.
	 *
	 * <p>The roster is asked with the same derived query as single create. A repeat inside the request is a repeat when
	 * the guardian phone is equal and {@link StudentRepository#nameKey} gives the names the same key, so both use the
	 * database's own letter-case comparison. That is one short query per row, with the keys compared in memory: 500
	 * siblings on one phone cost 500 key queries, not one per pair. Known limit (as for single create): the check is
	 * read-then-write, and no unique index backs it.
	 */
	@Transactional
	public ImportStudentsResponse importStudents(UUID schoolId, ImportStudentsRequest request) {
		List<ImportStudentRow> rows = request == null ? null : request.students();
		if (rows == null || rows.isEmpty() || rows.size() > MAX_IMPORT_ROWS) {
			throw new InvalidImportException(IMPORT_SIZE_MESSAGE);
		}
		Set<Integer> seen = new HashSet<>();
		Integer repeated = null;
		for (ImportStudentRow row : rows) {
			if (row == null || row.row() == null || row.row() < 1) {
				throw new InvalidImportException(IMPORT_ROW_NUMBER_MESSAGE);
			}
			if (!seen.add(row.row()) && repeated == null) {
				repeated = row.row();
			}
		}
		if (repeated != null) {
			throw new InvalidImportException("Row " + repeated + " appears more than once.");
		}

		// Valid rows seen so far: guardian phone, then name key, to the row number of the first copy.
		Map<String, Map<String, Integer>> earlierByPhone = new HashMap<>();
		List<ImportRowResult> results = new ArrayList<>();
		// For each created row, its place in results and the entity that will carry its id once saved.
		List<Integer> createdAt = new ArrayList<>();
		List<Student> toCreate = new ArrayList<>();
		for (ImportStudentRow row : rows) {
			CreateStudentRequest clean = new CreateStudentRequest(row.firstName(), row.lastName(), row.grade(),
					row.guardianName(), row.guardianPhone(), null);
			Map<String, String> errors = fieldErrors(clean);
			if (errors.isEmpty()) {
				errors = duplicateErrors(schoolId, row.row(), clean, earlierByPhone);
			}
			if (!errors.isEmpty()) {
				results.add(ImportRowResult.rejected(row.row(), errors));
				continue;
			}
			toCreate.add(Student.builder().schoolId(schoolId).firstName(clean.firstName()).lastName(clean.lastName())
					.grade(clean.grade()).guardianName(clean.guardianName()).guardianPhone(clean.guardianPhone())
					.status(StudentStatus.ACTIVE).build());
			createdAt.add(results.size());
			results.add(null);
		}

		List<Student> saved = studentRepository.saveAllAndFlush(toCreate);
		for (int i = 0; i < saved.size(); i++) {
			int place = createdAt.get(i);
			results.set(place, ImportRowResult.created(rows.get(place).row(), toResponse(saved.get(i))));
		}
		return new ImportStudentsResponse(saved.size(), rows.size() - saved.size(), results);
	}

	/** One message per field, and "is required" wins over any other message for the same field. */
	private Map<String, String> fieldErrors(CreateStudentRequest request) {
		Map<String, String> errors = new LinkedHashMap<>();
		for (ConstraintViolation<CreateStudentRequest> violation : validator.validate(request)) {
			String field = violation.getPropertyPath().toString();
			String message = violation.getMessage();
			String current = errors.get(field);
			if (current == null || (message.endsWith(" is required") && !current.endsWith(" is required"))) {
				errors.put(field, message);
			}
		}
		return errors;
	}

	private Map<String, String> duplicateErrors(UUID schoolId, Integer row, CreateStudentRequest request,
			Map<String, Map<String, Integer>> earlierByPhone) {
		// A repeat of an earlier row is named as such even when that row was itself already in the roster, and a later
		// copy names the first one.
		Map<String, Integer> sameNames = earlierByPhone.computeIfAbsent(request.guardianPhone(), phone -> new HashMap<>());
		Integer first = sameNames.putIfAbsent(studentRepository.nameKey(request.firstName(), request.lastName()), row);
		if (first != null) {
			return Map.of("guardianPhone", "Same student and guardian phone as row " + first + ".");
		}
		if (studentRepository.existsBySchoolIdAndFirstNameIgnoreCaseAndLastNameIgnoreCaseAndGuardianPhone(schoolId,
				request.firstName(), request.lastName(), request.guardianPhone())) {
			return Map.of("guardianPhone", DUPLICATE_MESSAGE_FORMAT.formatted(request.firstName(),
					request.lastName(), request.guardianPhone()));
		}
		return Map.of();
	}

	/**
	 * Saving a new address re-geocodes it (SCRUM-211), unless {@code manualPin} is set: a pin
	 * placed by hand is never overwritten by a lookup, no matter how the address changes. A
	 * failed or empty lookup clears any previous (non-manual) pin — it belonged to the old
	 * address, not this one — leaving the student needing a manual pin, the same meaning
	 * {@code latitude: null} already has everywhere else.
	 */
	@Transactional
	public StudentResponse updateAddress(UUID schoolId, UUID studentId, UpdateStudentAddressRequest request) {
		Student student = findOwned(schoolId, studentId);
		student.setAddress(request.address());
		if (!student.isManualPin()) {
			Optional<GeocodeResult> result = geocoder.geocode(request.address());
			student.setLatitude(result.map(GeocodeResult::latitude).orElse(null));
			student.setLongitude(result.map(GeocodeResult::longitude).orElse(null));
		}
		return toResponse(student);
	}

	@Transactional
	public StudentResponse updateLocation(UUID schoolId, UUID studentId, UpdateStudentLocationRequest request) {
		Student student = findOwned(schoolId, studentId);
		student.setLatitude(request.latitude());
		student.setLongitude(request.longitude());
		student.setManualPin(true);
		return toResponse(student);
	}

	@Transactional
	public StudentResponse linkParent(UUID schoolId, UUID studentId, LinkParentRequest request) {
		Student student = findOwned(schoolId, studentId);
		// Throws UserNotFoundException (mapped 404) if no such parent exists in this school.
		userService.getOwnedUser(schoolId, request.parentUserId(), Role.PARENT);
		student.setParentUserId(request.parentUserId());
		return toResponse(student);
	}

	/**
	 * The student's status now, after checking they may go to {@code target} (SCRUM-270, docs/contracts/roster.md): an
	 * archived student can only be restored to active, every other change is allowed, and the status they already have is
	 * a change of nothing. Throws {@link StudentStatusConflictException} (409) otherwise, and
	 * {@link StudentNotFoundException} (404) for a student that is not in this school. Read-only, so a caller can check
	 * before it releases the student's route.
	 */
	@Transactional(readOnly = true)
	public StudentStatus requireChange(UUID schoolId, UUID studentId, StudentStatus target) {
		StudentStatus current = findOwned(schoolId, studentId).getStatus();
		if (current != target && !ALLOWED_CHANGES.get(current).contains(target)) {
			throw new StudentStatusConflictException("An archived student can only be restored to active.");
		}
		return current;
	}

	/** Gives the student this status, under the rules of {@link #requireChange}. The same status again changes nothing. */
	@Transactional
	public StudentResponse changeStatus(UUID schoolId, UUID studentId, StudentStatus target) {
		requireChange(schoolId, studentId, target);
		Student student = findOwned(schoolId, studentId);
		student.setStatus(target);
		return toResponse(student);
	}

	/**
	 * Puts an active student on a route, as its new last stop. A student already on a different
	 * route is moved: this just overwrites {@code routeId}/{@code stopPosition} on the student's
	 * own row, so the old route's count drops without anything else to clean up. Takes a plain
	 * route id, the same way {@code route} on this entity is a plain string: this module never
	 * imports the routes module.
	 */
	@Transactional
	public void assignToRoute(UUID schoolId, UUID studentId, UUID routeId) {
		Student student = findOwned(schoolId, studentId);
		if (student.getStatus() != StudentStatus.ACTIVE) {
			throw new StudentNotActiveException(NOT_ACTIVE_MESSAGE);
		}
		if (routeId.equals(student.getRouteId())) {
			return; // already a stop on this route: keep their place, don't move them to the end
		}
		Integer maxPosition = studentRepository.findMaxStopPosition(schoolId, routeId);
		student.setRouteId(routeId);
		student.setStopPosition((maxPosition == null ? 0 : maxPosition) + 1);
	}

	/**
	 * Puts an active student on a route at this stop position (1 is the first stop), for the best-route insertion
	 * (SCRUM-270). The route's stops are rewritten as a clean 1..n with the student in their place, like
	 * {@link #reorderRoute}. Takes no seat check (the routes module does that, under the route's lock) and, like
	 * {@link #assignToRoute}, refuses a student who is not active. A student already on this route is moved to the place.
	 */
	@Transactional
	public void assignToRouteAt(UUID schoolId, UUID studentId, UUID routeId, int position) {
		Student student = findOwned(schoolId, studentId);
		if (student.getStatus() != StudentStatus.ACTIVE) {
			throw new StudentNotActiveException(NOT_ACTIVE_MESSAGE);
		}
		List<Student> stops = new ArrayList<>(
				studentRepository.findBySchoolIdAndRouteIdOrderByStopPositionAsc(schoolId, routeId));
		stops.removeIf(stop -> stop.getId().equals(studentId));
		int index = Math.max(0, Math.min(position - 1, stops.size()));
		stops.add(index, student);
		student.setRouteId(routeId);
		for (int i = 0; i < stops.size(); i++) {
			stops.get(i).setStopPosition(i + 1);
		}
	}

	/** Throws if the student isn't currently a stop on this particular route. */
	@Transactional
	public void removeFromRoute(UUID schoolId, UUID studentId, UUID routeId) {
		Student student = findOwned(schoolId, studentId);
		if (!routeId.equals(student.getRouteId())) {
			throw new StudentNotFoundException(NOT_ON_ROUTE_MESSAGE);
		}
		student.setRouteId(null);
		student.setStopPosition(null);
	}

	/** For the routes module to compute {@code studentCount}/{@code seatsLeft}. */
	@Transactional(readOnly = true)
	public long countOnRoute(UUID schoolId, UUID routeId) {
		return studentRepository.countBySchoolIdAndRouteId(schoolId, routeId);
	}

	/**
	 * How many students are on each of these routes, in one read, for the routes module's list. A route with none is
	 * missing from the map; the count is {@link #countOnRoute}'s.
	 */
	@Transactional(readOnly = true)
	public Map<UUID, Long> countsByRoute(UUID schoolId, Collection<UUID> routeIds) {
		if (routeIds.isEmpty()) {
			return Map.of();
		}
		return studentRepository.countByRoute(schoolId, routeIds).stream()
				.collect(Collectors.toMap(StudentRepository.RouteCount::getRouteId, StudentRepository.RouteCount::getTotal));
	}

	/**
	 * The ids of the students on each of these routes, in one read, for the runs module's day. No order; a route with
	 * no student is missing from the map.
	 */
	@Transactional(readOnly = true)
	public Map<UUID, List<UUID>> listIdsOnRoutes(UUID schoolId, Collection<UUID> routeIds) {
		if (routeIds.isEmpty()) {
			return Map.of();
		}
		return studentRepository.findMembersOfRoutes(schoolId, routeIds).stream()
				.collect(Collectors.groupingBy(StudentRepository.RouteMember::getRouteId,
						Collectors.mapping(StudentRepository.RouteMember::getStudentId, Collectors.toList())));
	}

	/** How many active students are on a route now, for the {@code reports} module's transport totals (SCRUM-271). */
	@Transactional(readOnly = true)
	public long countOnRoutes(UUID schoolId) {
		return studentRepository.countBySchoolIdAndStatusAndRouteIdIsNotNull(schoolId, StudentStatus.ACTIVE);
	}

	/**
	 * Whether this student is already a stop on this exact route, so the routes module can skip
	 * the capacity check for them: re-adding them takes no new seat, since they're already
	 * counted in {@link #countOnRoute}.
	 */
	@Transactional(readOnly = true)
	public boolean isOnRoute(UUID schoolId, UUID studentId, UUID routeId) {
		return studentRepository.existsBySchoolIdAndIdAndRouteId(schoolId, studentId, routeId);
	}

	/**
	 * Releases every student on this route: for when the route itself is deleted, so nobody is
	 * left pointing at a route id that no longer exists.
	 */
	@Transactional
	public void clearRoute(UUID schoolId, UUID routeId) {
		studentRepository.findBySchoolIdAndRouteIdOrderByStopPositionAsc(schoolId, routeId)
				.forEach(student -> {
					student.setRouteId(null);
					student.setStopPosition(null);
				});
	}

	/**
	 * Replaces the route's whole stop order. {@code studentIds} must contain exactly the route's
	 * current stops, no more, no fewer, none repeated — this moves nobody on or off the route,
	 * it only reorders. Positions are rewritten as a clean 1..n (unlike {@link #assignToRoute}'s
	 * watermark), since the whole order is being replaced at once.
	 */
	@Transactional
	public void reorderRoute(UUID schoolId, UUID routeId, List<UUID> studentIds) {
		List<Student> currentStops = studentRepository.findBySchoolIdAndRouteIdOrderByStopPositionAsc(schoolId, routeId);
		Set<UUID> currentIds = currentStops.stream().map(Student::getId).collect(Collectors.toSet());
		Set<UUID> givenIds = new HashSet<>(studentIds);

		if (givenIds.size() != studentIds.size()) {
			throw new InvalidStopOrderException(DUPLICATE_STOP_MESSAGE);
		}
		if (!givenIds.equals(currentIds)) {
			throw new InvalidStopOrderException(STOPS_DONT_MATCH_MESSAGE);
		}

		Map<UUID, Student> byId = currentStops.stream().collect(Collectors.toMap(Student::getId, student -> student));
		for (int i = 0; i < studentIds.size(); i++) {
			byId.get(studentIds.get(i)).setStopPosition(i + 1);
		}
	}

	/**
	 * Sets, for each route, exactly these students in this order (positions 1..n): everyone now on
	 * those routes is released first, then each listed student is placed, which also moves a
	 * student off any other route. For the routes module's generate-all apply (SCRUM-207), so unlike
	 * {@link #reorderRoute} it can change who is on a route, and unlike {@link #assignToRoute} it
	 * loads the students in one query. Every student must exist in this school and be active.
	 */
	@Transactional
	public void placeOnRoutes(UUID schoolId, Map<UUID, List<UUID>> studentsByRoute) {
		studentsByRoute.keySet().forEach(routeId -> clearRoute(schoolId, routeId));
		Set<UUID> ids = studentsByRoute.values().stream().flatMap(List::stream).collect(Collectors.toSet());
		if (ids.isEmpty()) {
			return;
		}
		Map<UUID, Student> byId = studentRepository.findBySchoolIdAndIdIn(schoolId, ids).stream()
				.collect(Collectors.toMap(Student::getId, student -> student));
		studentsByRoute.forEach((routeId, order) -> {
			for (int i = 0; i < order.size(); i++) {
				Student student = byId.get(order.get(i));
				if (student == null) {
					throw new StudentNotFoundException(NOT_FOUND_MESSAGE);
				}
				if (student.getStatus() != StudentStatus.ACTIVE) {
					throw new StudentNotActiveException(NOT_ACTIVE_MESSAGE);
				}
				student.setRouteId(routeId);
				student.setStopPosition(i + 1);
			}
		});
	}

	/** The route's stops, in position order, for the routes module to build its {@code Stop} shape. */
	@Transactional(readOnly = true)
	public List<StudentResponse> listOnRoute(UUID schoolId, UUID routeId) {
		return studentRepository.findBySchoolIdAndRouteIdOrderByStopPositionAsc(schoolId, routeId).stream()
				.map(this::toResponse)
				.toList();
	}

	/**
	 * A single student, scoped to the school. For a module (e.g. {@code absences}) that only
	 * needs one student's current name and other roster fields, not a parent-ownership check.
	 * Throws {@link StudentNotFoundException} if the id doesn't exist in this school.
	 */
	@Transactional(readOnly = true)
	public StudentResponse getStudent(UUID schoolId, UUID studentId) {
		return toResponse(findOwned(schoolId, studentId));
	}

	/**
	 * This student, only if they exist in this school <em>and</em> are linked to this parent;
	 * empty otherwise (wrong school, unknown id, or someone else's child). For the {@code
	 * absences} module (and, later, {@code parent}) to check parent ownership of a studentId
	 * path variable in one call, without exposing {@link #findOwned} or the repository.
	 */
	@Transactional(readOnly = true)
	public Optional<StudentResponse> findChildOf(UUID schoolId, UUID parentUserId, UUID studentId) {
		return studentRepository.findBySchoolIdAndId(schoolId, studentId)
				.filter(student -> parentUserId.equals(student.getParentUserId()))
				.map(this::toResponse);
	}

	/** Every child linked to this parent, by first name (contract, SCRUM-240) — for the {@code parent} module. */
	@Transactional(readOnly = true)
	public List<StudentResponse> listChildrenOf(UUID schoolId, UUID parentUserId) {
		return studentRepository.findBySchoolIdAndParentUserIdOrderByFirstNameAsc(schoolId, parentUserId).stream()
				.map(this::toResponse)
				.toList();
	}

	/**
	 * This student's current route id, or {@code null} if they're not on one. For the {@code
	 * routes} module to look up a student's route without this module exposing
	 * {@code routeId}/{@code stopPosition} on {@link StudentResponse} itself.
	 */
	@Transactional(readOnly = true)
	public UUID getRouteId(UUID schoolId, UUID studentId) {
		return findOwned(schoolId, studentId).getRouteId();
	}

	/**
	 * Each of these students' current route id, in one read, for the {@code runs} module to tell who has left the
	 * route they were confirmed on. A student on no route, or not in this school, is missing from the map.
	 */
	@Transactional(readOnly = true)
	public Map<UUID, UUID> findRouteIds(UUID schoolId, Collection<UUID> studentIds) {
		if (studentIds.isEmpty()) {
			return Map.of();
		}
		return studentRepository.findBySchoolIdAndIdIn(schoolId, studentIds).stream()
				.filter(student -> student.getRouteId() != null)
				.collect(Collectors.toMap(Student::getId, Student::getRouteId));
	}

	/**
	 * These students of this school by id, in one read, for the {@code attendance} module to name the students of a page.
	 * An id that is not in the school is missing from the map.
	 */
	@Transactional(readOnly = true)
	public Map<UUID, StudentResponse> findStudents(UUID schoolId, Collection<UUID> studentIds) {
		if (studentIds.isEmpty()) {
			return Map.of();
		}
		return studentRepository.findBySchoolIdAndIdIn(schoolId, studentIds).stream()
				.collect(Collectors.toMap(Student::getId, this::toResponse));
	}

	private StudentStatus parseStatus(String status) {
		String normalized = normalize(status);
		if (normalized == null) {
			return null;
		}
		try {
			return StudentStatus.valueOf(normalized.toUpperCase());
		} catch (IllegalArgumentException e) {
			return null;
		}
	}

	private String normalize(String value) {
		if (value == null) {
			return null;
		}
		String trimmed = value.trim();
		return (trimmed.isEmpty() || trimmed.equalsIgnoreCase("all")) ? null : trimmed;
	}

	private Student findOwned(UUID schoolId, UUID studentId) {
		return studentRepository.findBySchoolIdAndId(schoolId, studentId)
				.orElseThrow(() -> new StudentNotFoundException(NOT_FOUND_MESSAGE));
	}

	private StudentResponse toResponse(Student student) {
		return new StudentResponse(student.getId(), student.getFirstName(), student.getLastName(),
				student.getGrade(), student.getGuardianName(), student.getGuardianPhone(),
				student.getStatus().name().toLowerCase(), student.getAddress(), student.getLatitude(),
				student.getLongitude(), student.getRoute(), student.getParentUserId(), student.getCreatedAt());
	}
}
