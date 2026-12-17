package ai.applypilot.identity;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.UUID;

/** Account erasure is available only with the encrypted database document store. */
@Profile("realcloud")
@RestController
@RequestMapping("/api/account")
public class RealAccountController {
    private final UserRepository users;
    private final PasswordEncoder passwords;
    private final JdbcTemplate jdbc;
    public RealAccountController(UserRepository users, PasswordEncoder passwords, JdbcTemplate jdbc) {
        this.users=users; this.passwords=passwords; this.jdbc=jdbc;
    }
    public record Confirmation(@NotBlank @Size(max=128) String password, @NotBlank String confirmation) {}
    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void delete(Authentication auth, @Valid @RequestBody Confirmation body) {
        UUID id=(UUID)auth.getPrincipal();
        var user=users.findById(id).orElseThrow(()->new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (!"DELETE MY ACCOUNT".equals(body.confirmation()) || !passwords.matches(body.password(),user.getPasswordHash()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Confirm with your current password.");
        // These references restrict deletion until the owning tracking records are removed.
        jdbc.update("DELETE FROM application_tracking WHERE user_id=?",id);
        jdbc.update("DELETE FROM agent_master_resume WHERE user_id=?",id);
        jdbc.update("DELETE FROM registration_invites WHERE email=?",user.getEmail());
        users.delete(user);
        users.flush();
    }
}
