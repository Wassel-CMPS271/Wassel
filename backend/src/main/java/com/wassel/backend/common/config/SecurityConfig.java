package com.wassel.backend.common.config;

import jakarta.servlet.DispatcherType;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.filter.CorsFilter;
import org.springframework.web.filter.OncePerRequestFilter;

import java.util.List;

@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

	@Bean
	public SecurityFilterChain securityFilterChain(HttpSecurity http,
			@Qualifier("jwtAuthenticationFilter") OncePerRequestFilter jwtAuthenticationFilter,
			@Qualifier("rateLimitFilter") OncePerRequestFilter rateLimitFilter) throws Exception {
		http
				// No CSRF token: the auth cookie is SameSite=Strict (see AuthCookie). Re-enable if that is relaxed.
				.csrf(AbstractHttpConfigurer::disable)
				.cors(Customizer.withDefaults())
				.sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
				.authorizeHttpRequests(auth -> auth
						// An exception in the filter chain is re-dispatched to /error; without this it would
						// be answered with 401 instead of the real 500.
						.dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
						// The host's health check and uptime monitors have no session. Nothing else is open: the only
						// actuator endpoint exposed over HTTP is health (management.endpoints.web.exposure.include).
						// HEAD too: UptimeRobot's free plan checks with HEAD (SCRUM-304 saw a 401 and a false incident).
						.requestMatchers(HttpMethod.GET, "/actuator/health").permitAll()
						.requestMatchers(HttpMethod.HEAD, "/actuator/health").permitAll()
						.requestMatchers(HttpMethod.POST, "/api/auth/login", "/api/auth/2fa/verify",
								"/api/auth/2fa/resend", "/api/auth/logout", "/api/auth/forgot-password",
								"/api/auth/password").permitAll()
						.anyRequest().authenticated())
				.exceptionHandling(ex -> ex.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
				// After CORS, so a 429 still carries the CORS headers the browser needs to read it.
				.addFilterAfter(rateLimitFilter, CorsFilter.class)
				.addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);

		return http.build();
	}

	@Bean
	public CorsConfigurationSource corsConfigurationSource(
			@Value("${cors.allowed-origins}") List<String> allowedOrigins) {
		CorsConfiguration config = new CorsConfiguration();
		config.setAllowedOrigins(allowedOrigins);
		config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
		config.setAllowedHeaders(List.of("Content-Type"));
		// Without this a browser calling the backend directly (local development) cannot read how long to wait, or the
		// request ID to quote when something fails (SCRUM-305).
		config.setExposedHeaders(List.of("Retry-After", "X-Request-Id"));
		config.setAllowCredentials(true);

		UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
		source.registerCorsConfiguration("/api/**", config);
		return source;
	}

	@Bean
	public PasswordEncoder passwordEncoder() {
		return new BCryptPasswordEncoder();
	}
}
