package com.wassel.backend.monitoring.config;

import com.wassel.backend.monitoring.service.RequestLogContext;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Gives every request an ID (SCRUM-305): one valid incoming {@code X-Request-Id} is kept, anything else (missing,
 * malformed, sent twice) is replaced by a new UUID, so a client cannot inject a line break or other odd characters
 * into the logs. A kept ID is the client's word: it is not unique and anyone can send one that is already in use, so
 * a search by ID can return lines of more than one request. The ID goes on the response before the chain runs, so
 * every answer that reaches this filter has it (also a 401, a 429, a 500), and in the MDC, so every log line written
 * on this thread carries it, including the existing WARN and ERROR lines. A request that Tomcat rejects before any
 * filter runs (a header over the container's size limit, a raw line break in a header) has no ID and no line.
 * <p>
 * It is the outermost application filter (outside {@link RequestMetricsFilter} and Spring Security), so it also sees
 * what the security filters answer, and it writes one INFO line per request when the chain is done: method, path,
 * status, milliseconds. The line never holds the query string, a header, a cookie or a body (the path is written as
 * the client sent it, so it is the one client-chosen text in the line). The health check gets an ID but no line (an
 * uptime monitor calls it all day).
 * <p>
 * An exception that escapes the whole chain (for example the database is down while the JWT filter loads the user)
 * is logged here at ERROR with the ID and then rethrown, because Tomcat's own ERROR for it is written after this
 * filter has cleared the MDC and so carries no ID. The container still logs its line too; search by the ID, or by
 * time next to the INFO 500 line, to find both. An {@link IOException} (usually a client that went away) is not
 * logged here.
 */
@Slf4j
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 5)
public class RequestLogFilter extends OncePerRequestFilter {

	static final String HEADER = "X-Request-Id";

	private static final Pattern VALID_ID = Pattern.compile("[A-Za-z0-9._-]{8,64}");

	@Override
	protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
			FilterChain filterChain) throws ServletException, IOException {
		String id = requestId(request);
		response.setHeader(HEADER, id);
		RequestLogContext.begin(id);
		long started = System.nanoTime();
		int status = 500;
		try {
			filterChain.doFilter(request, response);
			status = response.getStatus();
		}
		catch (ServletException | RuntimeException | Error escaped) {
			log.error("Request failed with an exception that no handler took: {}", escaped.getClass().getName(), escaped);
			throw escaped;
		}
		catch (IOException ioe) {
			// Usually a client that went away mid-response: the status the response already holds is the real one.
			status = response.getStatus();
			throw ioe;
		}
		finally {
			try {
				if (!ActuatorPaths.isActuator(request)) {
					log.atInfo().addKeyValue("http.response.status_code", status).log("{} {} {} {}ms",
							request.getMethod(), request.getRequestURI(), status,
							(System.nanoTime() - started) / 1_000_000);
				}
			}
			finally {
				RequestLogContext.clear();
			}
		}
	}

	private static String requestId(HttpServletRequest request) {
		List<String> sent = Collections.list(request.getHeaders(HEADER));
		return sent.size() == 1 && VALID_ID.matcher(sent.get(0)).matches() ? sent.get(0) : UUID.randomUUID().toString();
	}
}
