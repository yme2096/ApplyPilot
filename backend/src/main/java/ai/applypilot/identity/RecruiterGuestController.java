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
        guests.checkBudget();
        return guests.create();
    }
}
