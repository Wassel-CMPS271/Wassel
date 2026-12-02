package com.wassel.backend.common.exception;

import com.wassel.backend.students.exception.StudentAlreadyExistsException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.security.access.AccessDeniedException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

@ExtendWith(OutputCaptureExtension.class)
class GlobalExceptionHandlerLoggingTests {

	private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

	@Test
	void unexpectedFailureIsLoggedAtErrorWithTheStackTrace(CapturedOutput output) {
		var problem = handler.handleUnexpected(new IllegalStateException("database unreachable"));

		assertEquals(500, problem.getStatus());
		assertEquals("An unexpected error occurred", problem.getDetail());

		assertTrue(output.getOut().contains("ERROR"), output.getAll());
		assertTrue(output.getOut().contains("Unhandled exception"), output.getAll());
		assertTrue(output.getOut().contains("IllegalStateException: database unreachable"), output.getAll());
	}

	@Test
	void clientMistakeIsLoggedAtWarnWithoutAStackTrace(CapturedOutput output) {
		handler.handleAccessDenied(new AccessDeniedException("not an admin"));

		assertTrue(output.getOut().contains("WARN"), output.getAll());
		assertTrue(output.getOut().contains("Request rejected: AccessDeniedException"), output.getAll());
		assertFalse(output.getOut().contains("not an admin"), "the message is not logged");
		assertFalse(output.getOut().contains("ERROR"), output.getAll());
		assertFalse(output.getOut().contains("\tat "), "a rejected request should not log a stack trace");
	}

	@Test
	void aDuplicateStudentRejectionNeverLogsTheChildsNameOrTheGuardiansPhone(CapturedOutput output) {
		handler.handleStudentAlreadyExists(new StudentAlreadyExistsException(
				"A student named Sara Haddad with guardian phone +96170123456 already exists."));

		assertTrue(output.getOut().contains("Request rejected: StudentAlreadyExistsException"), output.getAll());
		assertFalse(output.getOut().contains("Sara"), output.getAll());
		assertFalse(output.getOut().contains("96170123456"), output.getAll());
	}
}
