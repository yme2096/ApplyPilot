package ai.applypilot.jobs;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class SkillRequirementReaderTest {
    @Test void separatesExplicitPreferredAndUnclassifiedMentions() {
        var result=SkillRequirementReader.read("Required: Java and Kubernetes. Python is a plus. We use Docker.");
        assertThat(result.required()).containsExactlyInAnyOrder("Java","Kubernetes");
        assertThat(result.preferred()).contains("Python","Docker");
    }
    @Test void alternativeLanguagesAreNotIndividuallyMandatory() {
        var result=SkillRequirementReader.read("Must know Java or Python.");
        assertThat(result.required()).isEmpty();
        assertThat(result.alternatives()).isTrue();
    }
    @Test void acceptsIndianCityAliasesWithoutForeignRemoteAssumptions() {
        assertThat(PublicJobDiscoveryService.locationMatches("Bengaluru, India","bangalore")).isTrue();
        assertThat(PublicJobDiscoveryService.locationMatches("Hyderabad, India","india")).isTrue();
        assertThat(PublicJobDiscoveryService.locationMatches("Remote - United States","india")).isFalse();
        assertThat(PublicJobDiscoveryService.locationMatches("Remote - United States","india-remote")).isFalse();
        assertThat(PublicJobDiscoveryService.locationMatches("Remote, India","india-remote")).isTrue();
        assertThat(PublicJobDiscoveryService.locationMatches("Bengaluru, India","bangalore-remote")).isFalse();
    }
}
