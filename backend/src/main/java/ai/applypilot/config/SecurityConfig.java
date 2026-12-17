package ai.applypilot.config;

import ai.applypilot.security.JwtAuthFilter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import jakarta.servlet.DispatcherType;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.web.cors.CorsConfiguration;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.cors.CorsConfigurationSource;
import java.util.List;
import java.util.ArrayList;
import java.util.Objects;

@Configuration
public class SecurityConfig {
    @Bean FilterRegistrationBean<ApiRateLimitFilter> rateLimitFilterRegistration(ApiRateLimitFilter filter) {
        var registration = new FilterRegistrationBean<>(filter);
        registration.setEnabled(false); // The rate limiter runs at its explicit Spring Security chain position.
        return registration;
    }
    @Bean PasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(12); }
    @Bean CorsConfigurationSource corsConfigurationSource(@Value("${app.origin}") String origin,
                                                            @Value("${app.extension-origin:}") String extensionOrigin) {
        var allowedOrigins = new ArrayList<String>();
        allowedOrigins.add(origin);
        String extension = Objects.requireNonNullElse(extensionOrigin, "").trim();
        if (!extension.isEmpty()) {
            if (!extension.matches("^chrome-extension://[a-p]{32}$")) {
                throw new IllegalArgumentException("APP_EXTENSION_ORIGIN must be one exact Chrome extension origin.");
            }
            allowedOrigins.add(extension);
        }
        var config = new CorsConfiguration(); config.setAllowedOrigins(List.copyOf(allowedOrigins));
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("Authorization", "Content-Type", "X-ApplyPilot-Invite")); config.setAllowCredentials(true);
        var source = new UrlBasedCorsConfigurationSource(); source.registerCorsConfiguration("/**", config); return source;
    }
    @Bean SecurityFilterChain filterChain(HttpSecurity http, JwtAuthFilter jwt, ApiRateLimitFilter rateLimit) throws Exception {
        return http.csrf(c -> c.disable()).cors(c -> {}).sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(a -> a.dispatcherTypeMatchers(DispatcherType.ASYNC).permitAll()
                .requestMatchers(HttpMethod.GET, "/", "/index.html", "/assets/**").permitAll()
                .requestMatchers("/api/auth/**", "/api/health", "/api/live", "/api/agent/internal/**", "/error").permitAll()
                .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll().anyRequest().authenticated())
            .exceptionHandling(e -> e
                .authenticationEntryPoint((request, response, exception) -> {
                    response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                    response.setContentType("application/json");
                    response.getWriter().write("{\"code\":\"UNAUTHORIZED\",\"message\":\"Authentication is required.\"}");
                })
                .accessDeniedHandler((request, response, exception) -> {
                    response.setStatus(HttpServletResponse.SC_FORBIDDEN);
                    response.setContentType("application/json");
                    response.getWriter().write("{\"code\":\"FORBIDDEN\",\"message\":\"Access is not allowed.\"}");
                }))
            .addFilterBefore(jwt, UsernamePasswordAuthenticationFilter.class)
            .addFilterBefore(rateLimit, JwtAuthFilter.class).build();
    }
}
