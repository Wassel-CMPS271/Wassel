package com.wassel.backend.monitoring.service;

import org.slf4j.MDC;

import java.util.UUID;

/**
 * The MDC keys of a request (ECS names, so the JSON log nests them as {@code http.request.id}, {@code user.id},
 * {@code user.roles}) and how code outside {@code monitoring} adds the signed-in user. {@link RequestLogFilter} calls
 * {@link #begin} and {@link #clear}; the key list lives only here, so a key added later is cleared with the others.
 */
public final class RequestLogContext {

	public static final String REQUEST_ID = "http.request.id";

	public static final String USER_ID = "user.id";

	public static final String USER_ROLES = "user.roles";

	private RequestLogContext() {
	}

	/** Starts a request: from now on every line written on this thread carries the ID. */
	public static void begin(String requestId) {
		MDC.put(REQUEST_ID, requestId);
	}

	/** Ends a request: removes exactly our keys (never {@code MDC.clear()}), so nothing leaks to the next request. */
	public static void clear() {
		MDC.remove(REQUEST_ID);
		MDC.remove(USER_ID);
		MDC.remove(USER_ROLES);
	}

	/**
	 * Called once the user is loaded and enabled, so every later line of this request names the user (an id, never an
	 * email). A missing id or role is skipped: a logging helper must never turn an auth problem into a 500.
	 */
	public static void signedIn(UUID userId, String role) {
		if (userId != null) {
			MDC.put(USER_ID, userId.toString());
		}
		if (role != null) {
			MDC.put(USER_ROLES, role);
		}
	}
}
