package com.wassel.backend.auth.service;

import org.hibernate.exception.ConstraintViolationException;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;

import java.sql.SQLException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

/**
 * SCRUM-305: the "login code not stored" WARN names the violated constraint and never the database's own message,
 * which quotes the values of the row (ids, hashes).
 */
class TwoFactorConstraintNameTests {

	@Test
	void theConstraintNameIsTakenFromHibernatesException() {
		var cause = new ConstraintViolationException("could not execute statement",
				new SQLException("Key (user_id)=(secret-row-value) already exists."), "login_codes_user_id_key");

		String name = TwoFactorService.constraintOf(new DataIntegrityViolationException("wrapped", cause));

		assertEquals("login_codes_user_id_key", name);
		assertFalse(name.contains("secret-row-value"));
	}

	@Test
	void anyOtherCauseIsNamedUnknownInsteadOfBeingQuoted() {
		assertEquals("unknown", TwoFactorService.constraintOf(
				new DataIntegrityViolationException("Key (user_id)=(secret-row-value)", new SQLException("x"))));
		assertEquals("unknown", TwoFactorService.constraintOf(new DataIntegrityViolationException("no cause")));
	}
}
