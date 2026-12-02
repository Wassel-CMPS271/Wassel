package com.wassel.backend.drivers.service;

import com.wassel.backend.auth.event.PasswordSetEvent;
import com.wassel.backend.auth.service.PasswordService;
import com.wassel.backend.drivers.dto.AssignVehicleRequest;
import com.wassel.backend.drivers.dto.CreateDriverRequest;
import com.wassel.backend.drivers.dto.DriverResponse;
import com.wassel.backend.drivers.entity.Driver;
import com.wassel.backend.drivers.entity.DriverStatus;
import com.wassel.backend.drivers.exception.DriverAlreadyExistsException;
import com.wassel.backend.drivers.exception.DriverNotFoundException;
import com.wassel.backend.drivers.exception.DriverStatusConflictException;
import com.wassel.backend.drivers.exception.VehicleAssignmentConflictException;
import com.wassel.backend.drivers.repository.DriverRepository;
import com.wassel.backend.users.entity.Role;
import com.wassel.backend.users.entity.User;
import com.wassel.backend.users.service.UserService;
import com.wassel.backend.vehicles.dto.VehicleResponse;
import com.wassel.backend.vehicles.service.VehicleService;
import lombok.RequiredArgsConstructor;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Manages a school's driver roster: inviting drivers and assigning them to vehicles. Every
 * method takes the school id explicitly and only ever touches that school's drivers, so callers
 * can't cross the tenant boundary. Vehicle eligibility is checked through {@link VehicleService},
 * never by touching the vehicles module's repository or entity directly.
 */
@Service
@RequiredArgsConstructor
public class DriverService {

	private static final String EMAIL_TAKEN_MESSAGE = "A driver with that email already exists.";

	private static final String PHONE_TAKEN_MESSAGE = "A driver with that phone number already exists.";

	private static final String NOT_FOUND_MESSAGE = "Driver not found.";

	private static final String VEHICLE_DEACTIVATED_MESSAGE = "Cannot assign a driver to a deactivated vehicle.";

	private final DriverRepository driverRepository;

	private final VehicleService vehicleService;

	private final UserService userService;

	private final PasswordService passwordService;

	/** The school's drivers, in invite order. */
	@Transactional(readOnly = true)
	public List<DriverResponse> listDrivers(UUID schoolId) {
		return driverRepository.findBySchoolIdOrderByInvitedAtAsc(schoolId).stream()
				.map(this::toResponse)
				.toList();
	}

	@Transactional
	public DriverResponse addDriver(UUID schoolId, CreateDriverRequest request) {
		requireNotTaken(schoolId, request);

		User user = userService.createInvitedUser(request.email(), Role.DRIVER, schoolId);
		Driver driver = Driver.builder()
				.schoolId(schoolId)
				.firstName(request.firstName())
				.lastName(request.lastName())
				.phone(request.phone())
				.email(request.email())
				.status(DriverStatus.INVITED)
				.invitedAt(Instant.now())
				.userId(user.getId())
				.build();
		try {
			driverRepository.saveAndFlush(driver);
		} catch (DataIntegrityViolationException e) {
			// Two requests adding the same email/phone at once: the unique constraints are the
			// backstop for the checks above.
			throw new DriverAlreadyExistsException("email", EMAIL_TAKEN_MESSAGE);
		}
		passwordService.sendInvite(user);
		return toResponse(driver);
	}

	/**
	 * Adds a driver who is already active with a password set and no invite email, for demo data
	 * (SCRUM-200): nothing is sent, so it works against fake addresses.
	 */
	@Transactional
	public DriverResponse addActiveDriver(UUID schoolId, CreateDriverRequest request, String rawPassword) {
		requireNotTaken(schoolId, request);
		User user = userService.createUser(request.email(), rawPassword, Role.DRIVER, schoolId);
		Driver driver = Driver.builder()
				.schoolId(schoolId)
				.firstName(request.firstName())
				.lastName(request.lastName())
				.phone(request.phone())
				.email(request.email())
				.status(DriverStatus.ACTIVE)
				.invitedAt(Instant.now())
				.userId(user.getId())
				.build();
		return toResponse(driverRepository.saveAndFlush(driver));
	}

	private void requireNotTaken(UUID schoolId, CreateDriverRequest request) {
		if (driverRepository.existsBySchoolIdAndEmailIgnoreCase(schoolId, request.email())) {
			throw new DriverAlreadyExistsException("email", EMAIL_TAKEN_MESSAGE);
		}
		if (driverRepository.existsBySchoolIdAndPhone(schoolId, request.phone())) {
			throw new DriverAlreadyExistsException("phone", PHONE_TAKEN_MESSAGE);
		}
	}

	/**
	 * Revokes a driver's access (SCRUM-98): the login account is disabled (so no new sign-in, and an open
	 * session ends at its next request), the status becomes DEACTIVATED, and the vehicle is released so
	 * another driver can take it. Routes are left as they are; the head of transportation reassigns them.
	 * Revoking a revoked driver changes nothing.
	 */
	@Transactional
	public DriverResponse revoke(UUID schoolId, UUID actorId, UUID driverId) {
		Driver driver = findOwned(schoolId, driverId);
		if (driver.getUserId() != null) {
			userService.setEnabled(schoolId, actorId, driver.getUserId(), Role.DRIVER, false);
		}
		driver.setStatus(DriverStatus.DEACTIVATED);
		driver.setAssignedVehicleId(null);
		return toResponse(driver);
	}

	/** Restores a revoked driver: back to ACTIVE, or INVITED if they never set a password. No vehicle comes back. */
	@Transactional
	public DriverResponse restore(UUID schoolId, UUID actorId, UUID driverId) {
		Driver driver = findOwned(schoolId, driverId);
		boolean hasPassword = false;
		if (driver.getUserId() != null) {
			hasPassword = userService.setEnabled(schoolId, actorId, driver.getUserId(), Role.DRIVER, true).hasPassword();
		}
		driver.setStatus(hasPassword ? DriverStatus.ACTIVE : DriverStatus.INVITED);
		return toResponse(driver);
	}

	/** Runs in the transaction that sets the password, so the driver and the password change together. */
	@EventListener
	@Transactional
	public void activateDriverWhoSetAPassword(PasswordSetEvent event) {
		driverRepository.findByUserId(event.userId())
				.filter(driver -> driver.getStatus() == DriverStatus.INVITED)
				.ifPresent(driver -> driver.setStatus(DriverStatus.ACTIVE));
	}

	@Transactional
	public DriverResponse resendInvite(UUID schoolId, UUID driverId) {
		Driver driver = findOwned(schoolId, driverId);
		if (driver.getStatus() != DriverStatus.INVITED) {
			throw new DriverStatusConflictException(
					"Cannot resend invite: driver is already %s.".formatted(statusLabel(driver)));
		}
		passwordService.sendInvite(accountOf(driver));
		driver.setInvitedAt(Instant.now());
		return toResponse(driver);
	}

	private User accountOf(Driver driver) {
		if (driver.getUserId() == null) {
			User user = userService.createInvitedUser(driver.getEmail(), Role.DRIVER, driver.getSchoolId());
			driver.setUserId(user.getId());
			return user;
		}
		return userService.findById(driver.getUserId()).orElseThrow();
	}

	@Transactional
	public DriverResponse assignToVehicle(UUID schoolId, UUID driverId, AssignVehicleRequest request) {
		Driver driver = findOwned(schoolId, driverId);
		if (driver.getStatus() == DriverStatus.DEACTIVATED) {
			throw new DriverStatusConflictException("Cannot assign a deactivated driver to a vehicle.");
		}

		// Throws VehicleNotFoundException (already mapped by the global exception handler) if the
		// vehicle doesn't exist or belongs to a different school.
		VehicleResponse vehicle = vehicleService.getOwnedVehicle(schoolId, request.vehicleId());
		if (!vehicle.isActive()) {
			throw new VehicleAssignmentConflictException(VEHICLE_DEACTIVATED_MESSAGE);
		}

		driverRepository.findBySchoolIdAndAssignedVehicleIdAndIdNot(schoolId, request.vehicleId(), driverId)
				.ifPresent(takenBy -> {
					throw new VehicleAssignmentConflictException("Vehicle is already assigned to %s %s."
							.formatted(takenBy.getFirstName(), takenBy.getLastName()));
				});

		driver.setAssignedVehicleId(request.vehicleId());
		try {
			driverRepository.saveAndFlush(driver);
		} catch (DataIntegrityViolationException e) {
			// Two drivers assigned to the same vehicle at once: the unique constraint is the
			// backstop for the check above.
			throw new VehicleAssignmentConflictException("Vehicle is already assigned to another driver.");
		}
		return toResponse(driver);
	}

	@Transactional
	public DriverResponse unassignFromVehicle(UUID schoolId, UUID driverId) {
		Driver driver = findOwned(schoolId, driverId);
		driver.setAssignedVehicleId(null);
		return toResponse(driver);
	}

	/** For the runs module: the id of the signed-in user's driver record, if they have one in this school. */
	@Transactional(readOnly = true)
	public Optional<UUID> findDriverIdForUser(UUID schoolId, UUID userId) {
		return driverRepository.findByUserId(userId)
				.filter(driver -> driver.getSchoolId().equals(schoolId))
				.map(Driver::getId);
	}

	/** For other modules (e.g. routes, putting a driver on a route) to look up one driver. */
	@Transactional(readOnly = true)
	public DriverResponse getOwnedDriver(UUID schoolId, UUID driverId) {
		return toResponse(findOwned(schoolId, driverId));
	}

	/**
	 * These drivers of this school by id, in one read, for the routes module's list (one read, not one per route). An id
	 * that is not this school's driver throws, like {@link #getOwnedDriver}.
	 */
	@Transactional(readOnly = true)
	public Map<UUID, DriverResponse> getOwnedDrivers(UUID schoolId, Collection<UUID> driverIds) {
		Map<UUID, DriverResponse> found = driverRepository.findBySchoolIdAndIdIn(schoolId, driverIds).stream()
				.collect(Collectors.toMap(Driver::getId, this::toResponse));
		if (!found.keySet().containsAll(driverIds)) {
			throw new DriverNotFoundException(NOT_FOUND_MESSAGE);
		}
		return found;
	}

	private Driver findOwned(UUID schoolId, UUID driverId) {
		return driverRepository.findBySchoolIdAndId(schoolId, driverId)
				.orElseThrow(() -> new DriverNotFoundException(NOT_FOUND_MESSAGE));
	}

	private String statusLabel(Driver driver) {
		return driver.getStatus().name().toLowerCase();
	}

	private DriverResponse toResponse(Driver driver) {
		return new DriverResponse(driver.getId(), driver.getFirstName(), driver.getLastName(),
				driver.getPhone(), driver.getEmail(), statusLabel(driver), driver.getInvitedAt(),
				driver.getAssignedVehicleId());
	}
}
