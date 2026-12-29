package ai.applypilot.jobs;

import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@Profile("!realcloud & !cardless & !test")
class LocalRecommendationSchedule {
    private final PersonalRecommendations recommendations;
    LocalRecommendationSchedule(PersonalRecommendations recommendations){this.recommendations=recommendations;}
    @Scheduled(fixedDelayString="${app.recommendations.poll-ms:60000}",initialDelayString="${app.recommendations.initial-delay-ms:30000}")
    void tick(){recommendations.tick();}
}
