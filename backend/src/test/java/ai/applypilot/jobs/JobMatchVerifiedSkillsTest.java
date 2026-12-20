package ai.applypilot.jobs;

import ai.applypilot.profile.ProfileRepository;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class JobMatchVerifiedSkillsTest {
    @Test void expiredJobCannotBeTreatedAsCurrentlyEligible() {
        var service=new JobMatchService(mock(ProfileRepository.class),mock(JdbcTemplate.class));
        UUID owner=UUID.randomUUID();
        var job=new SavedJob(owner,"Intern","Test","Remote",null,"Graduation 2027 to 2028.",null);
        job.setDeadlineAt(java.time.Instant.EPOCH);
        var result=service.calculateMatch(owner,job);
        assertThat(result.eligibilityStatus()).isEqualTo("NOT_ELIGIBLE");
        assertThat(result.eligibilityReasons()).anyMatch(reason->reason.contains("deadline"));
    }
    @Test void projectTextDoesNotCountAsAVerifiedSkill() {
        UUID owner=UUID.randomUUID();
        var profiles=mock(ProfileRepository.class);
        var jdbc=mock(JdbcTemplate.class);
        when(profiles.findById(owner)).thenReturn(Optional.empty());
        when(jdbc.queryForList(contains("skill_records"),eq(owner)))
            .thenReturn(List.of(Map.of("name","Java")));
        when(jdbc.queryForList(contains("FROM projects"),eq(owner)))
            .thenReturn(List.of(Map.of("name","Example project","description","Uses Kubernetes",
                    "technologies","Kubernetes")));
        var result=new JobMatchService(profiles,jdbc)
            .calculateMatch(owner,"Backend intern","Remote","Required: Java and Kubernetes.");
        assertThat(result.matchingRequirements()).contains("Java").doesNotContain("Kubernetes");
        assertThat(result.missingRequirements()).contains("Kubernetes");
        verify(jdbc).queryForList(contains("verified = TRUE"),eq(owner));
    }
}
