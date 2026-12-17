package ai.applypilot.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

@Component
@Profile("cardless")
public class CardlessPolicy extends OncePerRequestFilter implements ApiRateLimitFilter.RateLimitStore {
    private final String invite;
    private final String tickSecret;
    private final JdbcTemplate jdbc;

    public CardlessPolicy(@Value("${CARDLESS_INVITE}") String invite,
                          @Value("${CARDLESS_TICK_SECRET}") String tickSecret, JdbcTemplate jdbc) {
        if (invite.isBlank() || invite.length() < 32 || tickSecret.isBlank() || tickSecret.length() < 32 || invite.equals(tickSecret))
            throw new IllegalArgumentException("Independent pilot credentials are required.");
        this.invite = invite;
        this.tickSecret = tickSecret;
        this.jdbc = jdbc;
    }

    private boolean matches(String secret, String supplied) {
        return supplied != null && MessageDigest.isEqual(secret.getBytes(StandardCharsets.UTF_8), supplied.getBytes(StandardCharsets.UTF_8));
    }

    public void requireInvitation(String email, String supplied) {
        if (!matches(invite, supplied) || !email.matches("(?i)^[a-z0-9._+-]+@example[.]test$"))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This pilot accepts invited test accounts only.");
    }

    public void requireScheduler(String supplied, String invocation) {
        if (!matches(tickSecret, supplied) || invocation == null || !invocation.matches("[a-f0-9]{64}"))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Scheduled execution denied.");
    }

    @Override public Long increment(String key, int windowSeconds) {
        return jdbc.queryForObject("""
            INSERT INTO cardless_windows AS w (bucket,expires_at) VALUES (?, now() + ? * interval '1 second')
            ON CONFLICT (bucket) DO UPDATE SET
              hits = CASE WHEN w.expires_at <= now() THEN 1 ELSE w.hits+1 END,
              expires_at = CASE WHEN w.expires_at <= now() THEN excluded.expires_at ELSE w.expires_at END
            RETURNING hits
            """, Long.class, key, windowSeconds);
    }

    @Override protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        response.setHeader("X-ApplyPilot-Environment", "cardless-synthetic");
        response.setHeader("X-Robots-Tag", "noindex, nofollow");
        response.setHeader("Referrer-Policy", "no-referrer");
        response.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
        chain.doFilter(request, response);
    }
}
