package ai.applypilot;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

@SpringBootApplication
public class ApplyPilotApplication {
    @Configuration
    @Profile("!cardless & !realcloud")
    @EnableScheduling
    static class LocalPolling {}

    public static void main(String[] args) { SpringApplication.run(ApplyPilotApplication.class, args); }
}
