package com.wassel.backend.common.exception;

import com.wassel.backend.absences.exception.AbsenceNotCancellableException;
import com.wassel.backend.absences.exception.AbsenceNotFoundException;
import com.wassel.backend.absences.exception.AbsenceOverlapException;
import com.wassel.backend.absences.exception.InvalidAbsenceDateException;
import com.wassel.backend.attendance.exception.InvalidAttendanceQueryException;
import com.wassel.backend.addressrequests.exception.AddressRequestConflictException;
import com.wassel.backend.addressrequests.exception.AddressRequestNotFoundException;
import com.wassel.backend.addressrequests.exception.InvalidAddressRequestException;
import com.wassel.backend.auth.exception.AuthEmailCapException;
import com.wassel.backend.auth.exception.CodeCooldownException;
import com.wassel.backend.auth.exception.InvalidCodeException;
import com.wassel.backend.auth.exception.InvalidCredentialsException;
import com.wassel.backend.auth.exception.InvalidPasswordTokenException;
import com.wassel.backend.auth.exception.LoginExpiredException;
import com.wassel.backend.drivers.exception.DriverAlreadyExistsException;
import com.wassel.backend.inbox.exception.InboxEventNotFoundException;
import com.wassel.backend.drivers.exception.DriverNotFoundException;
import com.wassel.backend.drivers.exception.DriverStatusConflictException;
import com.wassel.backend.drivers.exception.VehicleAssignmentConflictException;
import com.wassel.backend.reports.exception.InvalidTotalsRangeException;
import com.wassel.backend.routes.exception.ActiveRunConflictException;
import com.wassel.backend.routes.exception.BestRouteConflictException;
import com.wassel.backend.routes.exception.ProposalNotFoundException;
import com.wassel.backend.routes.exception.RouteAssignmentConflictException;
import com.wassel.backend.routes.exception.RouteCapacityExceededException;
import com.wassel.backend.routes.exception.RouteDriverChangedException;
import com.wassel.backend.routes.exception.RouteNotFoundException;
import com.wassel.backend.routes.exception.RouteOptimizationConflictException;
import com.wassel.backend.runs.exception.ConfirmationConflictException;
import com.wassel.backend.runs.exception.ConfirmationKeyReusedException;
import com.wassel.backend.runs.exception.RunNotFoundException;
import com.wassel.backend.runs.exception.RunStateConflictException;
import com.wassel.backend.schools.exception.CalendarDateConflictException;
import com.wassel.backend.schools.exception.HolidayAlreadyExistsException;
import com.wassel.backend.schools.exception.HolidayNotFoundException;
import com.wassel.backend.schools.exception.InvalidSchoolTimesException;
import com.wassel.backend.students.exception.InvalidImportException;
import com.wassel.backend.students.exception.InvalidStopOrderException;
import com.wassel.backend.students.exception.StudentAlreadyExistsException;
import com.wassel.backend.students.exception.StudentNotActiveException;
import com.wassel.backend.students.exception.StudentNotFoundException;
import com.wassel.backend.students.exception.StudentStatusConflictException;
import com.wassel.backend.users.exception.EmailAlreadyInUseException;
import com.wassel.backend.users.exception.RevokeNotAllowedException;
import com.wassel.backend.users.exception.UserNotFoundException;
import com.wassel.backend.vehicles.exception.VehicleAlreadyExistsException;
import com.wassel.backend.vehicles.exception.VehicleCapacityConflictException;
import com.wassel.backend.vehicles.exception.VehicleNotFoundException;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.validation.FieldError;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Translates exceptions thrown from controllers into RFC 9457 problem responses.
 *
 * <p>Logging severity: a request the client got wrong is logged at WARN with the message
 * only; an unexpected failure is logged at ERROR with its stack trace. Every handler below
 * goes through one of these two paths, so nothing is answered silently.
 */
@Slf4j
@RestControllerAdvice
public class GlobalExceptionHandler {

	@ExceptionHandler(MethodArgumentNotValidException.class)
	public ProblemDetail handleValidation(MethodArgumentNotValidException ex) {
		// Field names only: the exception's own message quotes each rejected value, and that is a password or a code.
		log.warn("Request rejected: MethodArgumentNotValidException: invalid fields {}",
				ex.getBindingResult().getFieldErrors().stream().map(FieldError::getField).distinct().toList());
		Map<String, String> errors = new LinkedHashMap<>();
		for (FieldError error : ex.getBindingResult().getFieldErrors()) {
			errors.putIfAbsent(error.getField(), error.getDefaultMessage());
		}
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Validation failed");
		problem.setProperty("errors", errors);
		return problem;
	}

	// Unparseable body or field, e.g. malformed JSON or a time that isn't HH:mm. Without this the
	// catch-all below would turn a client mistake into a 500.
	@ExceptionHandler(HttpMessageNotReadableException.class)
	public ProblemDetail handleUnreadableBody(HttpMessageNotReadableException ex) {
		// The cause's class only: the parser's message quotes the value it could not read.
		log.warn("Request rejected: HttpMessageNotReadableException: {}", ex.getMostSpecificCause().getClass().getSimpleName());
		return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Malformed request body");
	}

	// Path and query parameter conversion failures are client errors, not unexpected failures.
	@ExceptionHandler(MethodArgumentTypeMismatchException.class)
	public ProblemDetail handleTypeMismatch(MethodArgumentTypeMismatchException ex) {
		// The parameter's name only: the exception's message quotes the value that did not convert.
		log.warn("Request rejected: MethodArgumentTypeMismatchException: parameter {}", ex.getName());
		return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Invalid request parameter");
	}

	// Same "errors" shape as bean validation so clients can render it against the field.
	@ExceptionHandler(InvalidSchoolTimesException.class)
	public ProblemDetail handleInvalidSchoolTimes(InvalidSchoolTimesException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Validation failed");
		problem.setProperty("errors", Map.of("dismissalTime", ex.getMessage()));
		return problem;
	}

	// Same "errors" shape as validation, keyed by the offending field, so clients can show it there.
	@ExceptionHandler(HolidayAlreadyExistsException.class)
	public ProblemDetail handleHolidayAlreadyExists(HolidayAlreadyExistsException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Holiday already exists");
		problem.setProperty("errors", Map.of("date", ex.getMessage()));
		return problem;
	}

	@ExceptionHandler(HolidayNotFoundException.class)
	public ProblemDetail handleHolidayNotFound(HolidayNotFoundException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
	}

	// Same shape again for a date that clashes with another calendar entry (half-day vs holiday).
	@ExceptionHandler(CalendarDateConflictException.class)
	public ProblemDetail handleCalendarDateConflict(CalendarDateConflictException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Calendar date conflict");
		problem.setProperty("errors", Map.of("date", ex.getMessage()));
		return problem;
	}

	// Same shape again, keyed by plate number, for a duplicate vehicle plate within a school.
	@ExceptionHandler(VehicleAlreadyExistsException.class)
	public ProblemDetail handleVehicleAlreadyExists(VehicleAlreadyExistsException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Vehicle already exists");
		problem.setProperty("errors", Map.of("plateNumber", ex.getMessage()));
		return problem;
	}

	@ExceptionHandler(VehicleNotFoundException.class)
	public ProblemDetail handleVehicleNotFound(VehicleNotFoundException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
	}

	@ExceptionHandler(VehicleCapacityConflictException.class)
	public ProblemDetail handleVehicleCapacityConflict(VehicleCapacityConflictException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
	}

	// Same shape again, keyed by whichever field conflicted (email or phone), for a duplicate
	// driver within a school.
	@ExceptionHandler(DriverAlreadyExistsException.class)
	public ProblemDetail handleDriverAlreadyExists(DriverAlreadyExistsException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Driver already exists");
		problem.setProperty("errors", Map.of(ex.getField(), ex.getMessage()));
		return problem;
	}

	@ExceptionHandler(DriverNotFoundException.class)
	public ProblemDetail handleDriverNotFound(DriverNotFoundException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
	}

	// Same shape again, keyed by "status", for an action that doesn't make sense for the driver's
	// current status (e.g. resending an invite they've already accepted).
	@ExceptionHandler(DriverStatusConflictException.class)
	public ProblemDetail handleDriverStatusConflict(DriverStatusConflictException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Driver status conflict");
		problem.setProperty("errors", Map.of("status", ex.getMessage()));
		return problem;
	}

	// Same shape again, keyed by "vehicleId", for a vehicle that can't be assigned (deactivated,
	// or already assigned to another driver).
	@ExceptionHandler(VehicleAssignmentConflictException.class)
	public ProblemDetail handleVehicleAssignmentConflict(VehicleAssignmentConflictException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Vehicle assignment conflict");
		problem.setProperty("errors", Map.of("vehicleId", ex.getMessage()));
		return problem;
	}

	// A whole import that cannot be read as a list of numbered rows (SCRUM-300): the same "Validation failed" body as a
	// field error, keyed "students".
	@ExceptionHandler(InvalidImportException.class)
	public ProblemDetail handleInvalidImport(InvalidImportException ex) {
		logRejected(ex);
		return validationProblem("students", ex.getMessage());
	}

	// Same shape again, keyed by "guardianPhone", for a student that looks like a duplicate of
	// an existing one (same name and guardian phone) within a school.
	@ExceptionHandler(StudentAlreadyExistsException.class)
	public ProblemDetail handleStudentAlreadyExists(StudentAlreadyExistsException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Student already exists");
		problem.setProperty("errors", Map.of("guardianPhone", ex.getMessage()));
		return problem;
	}

	@ExceptionHandler(StudentNotFoundException.class)
	public ProblemDetail handleStudentNotFound(StudentNotFoundException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
	}

	// Same "errors" shape again, keyed by "studentId", for a student who isn't active enough to
	// be put on a route.
	@ExceptionHandler(StudentNotActiveException.class)
	public ProblemDetail handleStudentNotActive(StudentNotActiveException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Student not active");
		problem.setProperty("errors", Map.of("studentId", ex.getMessage()));
		return problem;
	}

	// Same "errors" shape again, keyed by "studentIds": the new order repeats a student, or
	// doesn't contain exactly the route's current stops. 400, not 409: this is about the shape
	// of the request body, not a conflict with something another request is doing.
	@ExceptionHandler(InvalidStopOrderException.class)
	public ProblemDetail handleInvalidStopOrder(InvalidStopOrderException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Invalid stop order");
		problem.setProperty("errors", Map.of("studentIds", ex.getMessage()));
		return problem;
	}

	@ExceptionHandler(RouteNotFoundException.class)
	public ProblemDetail handleRouteNotFound(RouteNotFoundException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
	}

	// Same shape again, keyed by whichever field conflicted (vehicleId or driverId): the vehicle
	// or driver is already on a different route, or the vehicle is inactive.
	@ExceptionHandler(RouteAssignmentConflictException.class)
	public ProblemDetail handleRouteAssignmentConflict(RouteAssignmentConflictException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Route assignment conflict");
		problem.setProperty("errors", Map.of(ex.getField(), ex.getMessage()));
		return problem;
	}

	// No "errors" map: the contract has this as a plain detail naming the current count and the
	// capacity, not a field error.
	// A plain detail, as the roster contract has it: it says what to do first (restore, take off the route, set a pin).
	@ExceptionHandler({ StudentStatusConflictException.class, BestRouteConflictException.class })
	public ProblemDetail handleRosterConflict(RuntimeException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
	}

	@ExceptionHandler(RouteCapacityExceededException.class)
	public ProblemDetail handleRouteCapacityExceeded(RouteCapacityExceededException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
	}

	// A plain detail, as the runs contract has it: it names the run (or the child on a bus) and what to wait for.
	@ExceptionHandler(ActiveRunConflictException.class)
	public ProblemDetail handleActiveRunConflict(ActiveRunConflictException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
	}

	// A plain detail naming the route's current driver, as the runs contract has it for a reassignment.
	@ExceptionHandler(RouteDriverChangedException.class)
	public ProblemDetail handleRouteDriverChanged(RouteDriverChangedException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
	}

	@ExceptionHandler(ProposalNotFoundException.class)
	public ProblemDetail handleProposalNotFound(ProposalNotFoundException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
	}

	// A required query parameter that is missing: a client mistake, with the "errors" shape of validation so the
	// client can show it against the parameter. Without this the catch-all below would answer 500.
	@ExceptionHandler(MissingServletRequestParameterException.class)
	public ProblemDetail handleMissingParameter(MissingServletRequestParameterException ex) {
		logRejected(ex);
		return validationProblem(ex.getParameterName(), ex.getParameterName() + " is required");
	}

	// Same "errors" shape, keyed by the parameter that was wrong (to, page, size or a repeated one): an attendance
	// query that makes no sense.
	@ExceptionHandler(InvalidAttendanceQueryException.class)
	public ProblemDetail handleInvalidAttendanceQuery(InvalidAttendanceQueryException ex) {
		logRejected(ex);
		return validationProblem(ex.getField(), ex.getMessage());
	}

	// Same "errors" shape as bean validation, keyed by whichever field was wrong (fromDate or
	// toDate): a reported absence's dates don't make sense.
	@ExceptionHandler(InvalidAbsenceDateException.class)
	public ProblemDetail handleInvalidAbsenceDate(InvalidAbsenceDateException ex) {
		logRejected(ex);
		return validationProblem(ex.getField(), ex.getMessage());
	}

	// Same "errors" shape again, keyed by "fromDate" as the contract specifies: a reported
	// absence overlaps another, non-cancelled one this child already has.
	@ExceptionHandler(AbsenceOverlapException.class)
	public ProblemDetail handleAbsenceOverlap(AbsenceOverlapException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Absence overlap");
		problem.setProperty("errors", Map.of("fromDate", ex.getMessage()));
		return problem;
	}

	// No "errors" map: the contract has this as a plain detail naming when the absence ended.
	@ExceptionHandler(AbsenceNotCancellableException.class)
	public ProblemDetail handleAbsenceNotCancellable(AbsenceNotCancellableException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
	}

	@ExceptionHandler(AbsenceNotFoundException.class)
	public ProblemDetail handleAbsenceNotFound(AbsenceNotFoundException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
	}

	// Same "errors" shape again, keyed by the field that was wrong (address, latitude, longitude, status).
	@ExceptionHandler(InvalidAddressRequestException.class)
	public ProblemDetail handleInvalidAddressRequest(InvalidAddressRequestException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Validation failed");
		problem.setProperty("errors", Map.of(ex.getField(), ex.getMessage()));
		return problem;
	}

	// Same "errors" shape again, keyed by the field of the date range that was wrong (to).
	@ExceptionHandler(InvalidTotalsRangeException.class)
	public ProblemDetail handleInvalidTotalsRange(InvalidTotalsRangeException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Validation failed");
		problem.setProperty("errors", Map.of(ex.getField(), ex.getMessage()));
		return problem;
	}

	// A plain detail, as the contract has it: a second pending request, or one already decided.
	@ExceptionHandler(AddressRequestConflictException.class)
	public ProblemDetail handleAddressRequestConflict(AddressRequestConflictException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
	}

	@ExceptionHandler(AddressRequestNotFoundException.class)
	public ProblemDetail handleAddressRequestNotFound(AddressRequestNotFoundException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
	}

	@ExceptionHandler(InboxEventNotFoundException.class)
	public ProblemDetail handleInboxEventNotFound(InboxEventNotFoundException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
	}

	// A plain detail, as the contract has it. Stops without a pin also get "studentIds" as an extra
	// property, not under "errors", because "errors" is for field messages.
	@ExceptionHandler(RouteOptimizationConflictException.class)
	public ProblemDetail handleRouteOptimizationConflict(RouteOptimizationConflictException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
		if (!ex.getStudentIds().isEmpty()) {
			problem.setProperty("studentIds", ex.getStudentIds());
		}
		return problem;
	}

	@ExceptionHandler(RunNotFoundException.class)
	public ProblemDetail handleRunNotFound(RunNotFoundException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
	}

	// A plain detail naming the run's state, as the runs contract has it.
	@ExceptionHandler(RunStateConflictException.class)
	public ProblemDetail handleRunStateConflict(RunStateConflictException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
	}

	// A plain detail naming the student's current status, as the runs contract has it.
	@ExceptionHandler(ConfirmationConflictException.class)
	public ProblemDetail handleConfirmationConflict(ConfirmationConflictException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
	}

	// A replayed confirmation whose key was used for something else: a client bug, never retried (runs contract).
	@ExceptionHandler(ConfirmationKeyReusedException.class)
	public ProblemDetail handleConfirmationKeyReused(ConfirmationKeyReusedException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.UNPROCESSABLE_ENTITY, ex.getMessage());
	}

	// A path that exists called with a method it does not serve (a POST to a read-only endpoint): a client mistake, 405
	// with the Allow header, not an unexpected failure with a stack trace in the log (SCRUM-276).
	@ExceptionHandler(HttpRequestMethodNotSupportedException.class)
	public ProblemDetail handleMethodNotSupported(HttpRequestMethodNotSupportedException ex,
			HttpServletResponse response) {
		logRejected(ex);
		if (ex.getSupportedHttpMethods() != null && !ex.getSupportedHttpMethods().isEmpty()) {
			response.setHeader(HttpHeaders.ALLOW, ex.getSupportedHttpMethods().stream().map(Object::toString)
					.collect(Collectors.joining(", ")));
		}
		return ProblemDetail.forStatusAndDetail(HttpStatus.METHOD_NOT_ALLOWED, "Method not allowed");
	}

	// A signed-in caller asking for a path nobody serves (a typo, or an actuator endpoint that is not exposed) is a
	// 404, not an unexpected failure with a stack trace in the log.
	@ExceptionHandler(NoResourceFoundException.class)
	public ProblemDetail handleNoResource(NoResourceFoundException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, "Not found");
	}

	@ExceptionHandler(UserNotFoundException.class)
	public ProblemDetail handleUserNotFound(UserNotFoundException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
	}

	// A 403 that keeps its own message (unlike the generic "Access denied"): the caller is allowed to use
	// the endpoint, just not on themselves.
	@ExceptionHandler(RevokeNotAllowedException.class)
	public ProblemDetail handleRevokeNotAllowed(RevokeNotAllowedException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.FORBIDDEN, ex.getMessage());
	}

	// Same shape again, keyed by "email", for an account email that is already taken.
	@ExceptionHandler(EmailAlreadyInUseException.class)
	public ProblemDetail handleEmailAlreadyInUse(EmailAlreadyInUseException ex) {
		logRejected(ex);
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "Email already in use");
		problem.setProperty("errors", Map.of("email", ex.getMessage()));
		return problem;
	}

	@ExceptionHandler(InvalidCredentialsException.class)
	public ProblemDetail handleInvalidCredentials(InvalidCredentialsException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.UNAUTHORIZED, ex.getMessage());
	}

	@ExceptionHandler(InvalidPasswordTokenException.class)
	public ProblemDetail handleInvalidPasswordToken(InvalidPasswordTokenException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, ex.getMessage());
	}

	@ExceptionHandler(InvalidCodeException.class)
	public ProblemDetail handleInvalidCode(InvalidCodeException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, ex.getMessage());
	}

	@ExceptionHandler(LoginExpiredException.class)
	public ProblemDetail handleLoginExpired(LoginExpiredException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.UNAUTHORIZED, ex.getMessage());
	}

	@ExceptionHandler(CodeCooldownException.class)
	public ProblemDetail handleCodeCooldown(CodeCooldownException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.TOO_MANY_REQUESTS, ex.getMessage());
	}

	// The daily cap on authentication email (SCRUM-289, docs/contracts/auth-email.md): not 429, which is the cooldown.
	// Not logged here: AuthEmailBudget has already logged the refusal, with the user and the limit that was hit.
	@ExceptionHandler(AuthEmailCapException.class)
	public ProblemDetail handleAuthEmailCap(AuthEmailCapException ex, HttpServletResponse response) {
		response.setHeader(HttpHeaders.RETRY_AFTER, String.valueOf(ex.getRetryAfterSeconds()));
		return ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE, ex.getMessage());
	}

	// Thrown by @PreAuthorize checks inside the MVC layer.
	@ExceptionHandler(AccessDeniedException.class)
	public ProblemDetail handleAccessDenied(AccessDeniedException ex) {
		logRejected(ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.FORBIDDEN, "Access denied");
	}

	// Last resort: anything not handled above is a bug or an outage, so it is ERROR with the stack trace.
	@ExceptionHandler(Exception.class)
	public ProblemDetail handleUnexpected(Exception ex) {
		log.error("Unhandled exception", ex);
		return ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR, "An unexpected error occurred");
	}

	/** A 400 in the "errors" shape of bean validation, with one field and its message. */
	private static ProblemDetail validationProblem(String field, String message) {
		ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Validation failed");
		problem.setProperty("errors", Map.of(field, message));
		return problem;
	}

	// WARN, the exception class only: the client sent something we refuse, which is expected traffic, not a fault.
	// The message is left out on purpose: many are built from the request's own data (a student's name and the
	// guardian's phone, an email, a plate), and these lines go to the hosted logs. The request line has the status.
	private static void logRejected(Exception ex) {
		log.warn("Request rejected: {}", ex.getClass().getSimpleName());
	}
}
