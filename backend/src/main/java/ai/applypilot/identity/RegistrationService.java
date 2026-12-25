package ai.applypilot.identity;

import ai.applypilot.config.CardlessPolicy;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Consumes the invitation in the same transaction that creates the account. */
@Service
public class RegistrationService {
    private final AuthService auth;
    private final ObjectProvider<CardlessPolicy> policies;
    public RegistrationService(AuthService auth, ObjectProvider<CardlessPolicy> policies) {
        this.auth=auth; this.policies=policies;
    }
    @Transactional
    public AuthService.AuthResponse register(String email,String password,String invitation) {
        if(email.trim().toLowerCase(java.util.Locale.ROOT).endsWith("@guest.invalid")) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST,"Reserved email domain.");
        var policy=policies.getIfAvailable();
        if(policy!=null) policy.requireInvitation(email,invitation);
        return auth.register(email,password);
    }
}
