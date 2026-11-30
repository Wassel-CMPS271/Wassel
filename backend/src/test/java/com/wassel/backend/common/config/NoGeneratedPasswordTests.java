package com.wassel.backend.common.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.ApplicationContext;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * SCRUM-305: sign-in is the JWT cookie only, so Boot must not create its in-memory user and print "Using generated
 * security password" at every start (a credential nobody uses, in a log many people can read). The startup output is
 * captured while the context starts; the extra property gives this class a context of its own, so it really starts
 * here instead of being reused from another test class (which would leave no startup output to read).
 */
@SpringBootTest(properties = "wassel.test.fresh-context=no-generated-password")
@ActiveProfiles("test")
@ExtendWith(OutputCaptureExtension.class)
class NoGeneratedPasswordTests {

	@Autowired
	private ApplicationContext context;

	@Test
	void theStartupLogHasNoGeneratedPassword(CapturedOutput output) {
		assertTrue(output.getAll().contains("Start completed"),
				"the capture saw this context start (its own database pool), so an empty result means something");
		assertFalse(output.getAll().contains("generated security password"));
	}

	@Test
	void noUserDetailsServiceExistsEither() {
		assertEquals(0, context.getBeanNamesForType(UserDetailsService.class).length);
		assertFalse(context.containsBean("inMemoryUserDetailsManager"));
	}
}
