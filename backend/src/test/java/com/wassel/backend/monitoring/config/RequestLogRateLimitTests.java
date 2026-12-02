package com.wassel.backend.monitoring.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.MockMvcPrint;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * SCRUM-305: the 429 is written by {@code RateLimitFilter} itself, inside the security chain, and still carries the ID
 * with its WARN and the request line. Same properties as {@code RateLimitTests}, so the Spring context is reused.
 */
@SpringBootTest
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@ActiveProfiles("test")
@ExtendWith(OutputCaptureExtension.class)
@TestPropertySource(properties = {
		"wassel.auth.rate-limit.enabled=true",
		"wassel.auth.rate-limit.limits.login=3",
		"wassel.auth.rate-limit.limits.forgot-password=2",
		"wassel.auth.rate-limit.trusted-proxy-hops=0"
})
class RequestLogRateLimitTests {

	private static final String ADDRESS = "203.0.113.41";

	private static final JsonMapper JSON = JsonMapper.builder().build();

	@Autowired
	private MockMvc mockMvc;

	private ResultActions login(String id, String password) throws Exception {
		return mockMvc.perform(post("/api/auth/login").header(RequestLogFilter.HEADER, id).with(request -> {
			request.setRemoteAddr(ADDRESS);
			return request;
		}).contentType(MediaType.APPLICATION_JSON)
				.content("{\"email\":\"nobody@wassel.test\",\"password\":\"%s\"}".formatted(password)));
	}

	@Test
	void theRefused429HasTheIdTheRateLimitWarnAndTheRequestLine(CapturedOutput output) throws Exception {
		for (int i = 1; i <= 3; i++) {
			login("req-rate-limit-000" + i, "not-a-real-password").andExpect(status().isUnauthorized());
		}
		login("req-rate-limit-0004", "x").andExpect(status().isTooManyRequests())
				.andExpect(header().exists(HttpHeaders.RETRY_AFTER))
				.andExpect(header().string(RequestLogFilter.HEADER, "req-rate-limit-0004"));

		List<JsonNode> lines = output.getAll().lines().filter(line -> line.startsWith("{")).map(JSON::readTree)
				.filter(node -> "req-rate-limit-0004".equals(node.at("/http/request/id").asString())).toList();
		assertTrue(lines.stream().anyMatch(node -> "WARN".equals(node.at("/log/level").asString())
				&& node.at("/message").asString().startsWith("Rate limit reached")), lines.toString());
		assertTrue(lines.stream().anyMatch(node -> node.at("/message").asString().matches("POST /api/auth/login 429 \\d+ms")
				&& node.at("/http/response/status_code").asInt() == 429), lines.toString());
	}
}
