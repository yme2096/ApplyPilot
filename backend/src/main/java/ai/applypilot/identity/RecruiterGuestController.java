package ai.applypilot.identity;

import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("realcloud")
@RequestMapping("/api/auth")
public class RecruiterGuestController {
    private final RecruiterGuestService guests;
    public RecruiterGuestController(RecruiterGuestService guests) { this.guests=guests; }
    @PostMapping("/guest")
    public AuthService.AuthResponse start() {
        try {
            guests.checkBudget();
            return guests.create();
        } catch (RuntimeException ex) {
            if (!(ex instanceof org.springframework.web.server.ResponseStatusException)) {
                Throwable root=ex;
                while(root.getCause()!=null && root.getCause()!=root) root=root.getCause();
                String state=root instanceof java.sql.SQLException sql ? sql.getSQLState() : "n/a";
                org.slf4j.LoggerFactory.getLogger(RecruiterGuestController.class)
                    .error("Guest creation failed: type={}, root={}, sqlState={}",ex.getClass().getSimpleName(),root.getClass().getSimpleName(),state);
            }
            throw ex;
        }
    }
}
