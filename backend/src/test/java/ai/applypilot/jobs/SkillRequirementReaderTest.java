package ai.applypilot.jobs;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class SkillRequirementReaderTest {
    @Test void preservesPublicPostingSectionsAndSeparatesOptionalSkills() {
        String text=PublicJobDiscoveryService.structuredText(
            "&lt;p&gt;Requirements&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Must know Java.&lt;/li&gt;&lt;/ul&gt;&lt;p&gt;Nice to have&lt;/p&gt;&lt;p&gt;Docker&lt;/p&gt;");
        assertThat(text).contains("Requirements\nMust know Java.","Nice to have\nDocker");
        var skills=SkillRequirementReader.read(text);
        assertThat(skills.required()).contains("Java").doesNotContain("Docker");
        assertThat(skills.preferred()).contains("Docker");
    }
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
