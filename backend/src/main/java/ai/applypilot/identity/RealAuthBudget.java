package ai.applypilot.identity;

import ai.applypilot.config.CardlessPolicy;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Locale;

/** Shared and email-scoped limits remain effective across multiple ingress peers. */
@Service
@Profile("realcloud")
public class RealAuthBudget {
    private final CardlessPolicy policy;
    public RealAuthBudget(CardlessPolicy policy) { this.policy=policy; }

    @Transactional(noRollbackFor=ResponseStatusException.class)
    public void check(String email) {
        try {
            String normalized=email.trim().toLowerCase(Locale.ROOT);
            String hash=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(normalized.getBytes(StandardCharsets.UTF_8)));
            Long global=policy.increment("applypilot:real:auth:global",60);
            Long account=policy.increment("applypilot:real:auth:email:"+hash,60);
            if (global==null || account==null || global>120 || account>8)
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"Too many authentication attempts. Try again in a minute.");
        } catch (java.security.NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }
}
