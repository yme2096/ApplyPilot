package ai.applypilot.jobs;

import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;

@RestController
@RequestMapping("/api/recommendations")
public class RecommendationController {
    private final PersonalRecommendations recommendations;
    public RecommendationController(PersonalRecommendations recommendations){this.recommendations=recommendations;}
    @GetMapping public PersonalRecommendations.View get(Authentication auth) {
        return recommendations.view((UUID)auth.getPrincipal());
    }
    @PostMapping("/refresh") public PersonalRecommendations.View refresh(Authentication auth) {
        UUID user=(UUID)auth.getPrincipal();
        recommendations.request(user,true);
        return recommendations.view(user);
    }
}
