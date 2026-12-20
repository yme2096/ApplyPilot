package ai.applypilot.agent;

import ai.applypilot.jobs.PublicJobDiscoveryService;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

class ApplicationAgentPreferenceTest {
    private ApplicationAgentService.Settings settings(List<String> roles, List<String> locations, boolean internshipOnly) {
        return new ApplicationAgentService.Settings(UUID.randomUUID(), "MANUAL", false, false, false, 0,
                "java internship", roles, locations, 2028, internshipOnly, 720, false, false);
    }

    private PublicJobDiscoveryService.PublicJob job(String title, String location, String description) {
        return new PublicJobDiscoveryService.PublicJob(title, "Synthetic Co", location, description,
                null, List.of(), "https://jobs.example.test/apply", "https://jobs.example.test");
    }

    @Test
    void includesConfiguredJavaInternRoleAndRejectsUnmatchedLocations() {
        var target = settings(List.of("java developer intern"), List.of("remote"), true);
        assertTrue(ApplicationAgentService.matchesPreferences(target,
                job("Java Developer Intern", "Remote", "Build Java services.")));
        assertFalse(ApplicationAgentService.matchesPreferences(target,
                job("Java Developer Intern", "Pune", "Build Java services.")));
    }

    @Test
    void internshipFilterRequiresInternshipLanguageRatherThanInternalSubstring() {
        var target = settings(List.of(), List.of(), true);
        assertTrue(ApplicationAgentService.matchesPreferences(target,
                job("Backend Intern", "Remote", "Java and Spring Boot.")));
        assertFalse(ApplicationAgentService.matchesPreferences(target,
                job("Internal Backend Engineer", "Remote", "Java and Spring Boot.")));
        assertTrue(ApplicationAgentService.matchesPreferences(settings(List.of(), List.of(), false),
                job("Backend Engineer", "Remote", "Java and Spring Boot.")));
    }

    @Test
    void matchesRoleVariantsWithoutConfusingJavaAndJavaScript() {
        var target = settings(List.of("full-stack engineer"), List.of(), true);
        assertTrue(ApplicationAgentService.matchesPreferences(target,
                job("Full Stack Engineering Intern", "India", "Build services.")));
        assertFalse(ApplicationAgentService.matchesPreferences(target,
                job("Sales Intern", "India", "Customer outreach.")));
        assertFalse(ApplicationAgentService.matchesPreferences(settings(List.of("Java intern"), List.of(), true),
                job("JavaScript Intern", "India", "Frontend work.")));
    }

    @Test void respectsLocationAliasesExpiredListingsAndExcludedGraduationYears() {
        var target = settings(List.of("software engineer"), List.of("Bangalore","Hyderabad","Chennai"),true);
        assertTrue(ApplicationAgentService.matchesPreferences(target,job("SDE Intern","Bengaluru, India","Java")));
        assertTrue(ApplicationAgentService.matchesPreferences(target,job("Software Engineer Intern","Chennai","Java")));
        assertTrue(ApplicationAgentService.matchesPreferences(target,job("Software Engineer Intern","Hyderabad","Java")));
        assertFalse(ApplicationAgentService.matchesPreferences(target,job("Software Engineer Intern","Hyderabad","Graduating in 2027.")));
        assertFalse(ApplicationAgentService.matchesPreferences(target,job("Software Engineer","Chennai","Mentor a software intern.")));
        assertFalse(ApplicationAgentService.matchesPreferences(target,new PublicJobDiscoveryService.PublicJob(
                "SDE Intern","Fictional","Bangalore","Java","",List.of(),"https://example.test/job","",java.time.Instant.EPOCH)));
    }
}
