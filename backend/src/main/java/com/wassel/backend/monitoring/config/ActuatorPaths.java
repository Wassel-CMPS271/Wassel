package com.wassel.backend.monitoring.config;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.util.UrlPathHelper;

/** One rule for "this is an actuator request", shared by the metrics filter and the request log filter. */
final class ActuatorPaths {

	private ActuatorPaths() {
	}

	/** The actuator tree itself (any method), not any path that merely begins with the same letters. */
	static boolean isActuator(HttpServletRequest request) {
		String path = UrlPathHelper.defaultInstance.getPathWithinApplication(request);
		return "/actuator".equals(path) || path.startsWith("/actuator/");
	}
}
