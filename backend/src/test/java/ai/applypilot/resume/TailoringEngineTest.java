package ai.applypilot.resume;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class TailoringEngineTest {
    @Test void matchesOnlyTechnicalSkillsPresentInBothDocuments() {
        assertThat(TailoringEngine.matchedKeywords("Looking for Java, SQL in one month, 000 names", "Skills: Java, Python"))
            .containsExactly("Java");
    }
    @Test void prioritizesOnlyExistingSkillsAndWholeProjectBlocks() {
        String source = "Alex Example\nSkills\nPython, Java, SQL\nProjects\nGarden App\nBuilt a Python app.\n\nTask Tracker\nBuilt a Java service.\nEducation\nExample College";
        String result = TailoringEngine.tailor(source, "Java backend engineer", "Engineer");
        assertThat(result).contains("Java, Python, SQL", "Task Tracker\nBuilt a Java service.", "Garden App\nBuilt a Python app.", "Example College");
        assertThat(result.indexOf("Task Tracker")).isLessThan(result.indexOf("Garden App"));
        assertThat(result).doesNotContain("TAILORED FOR:", "review all details");
    }
    @Test void preservesNegativeClaimsAndUnstructuredText() {
        String source = "Name\nSkills\nJava, no Kubernetes experience\nEducation\nCollege";
        assertThat(TailoringEngine.tailor(source, "Kubernetes", "Role")).isEqualTo(source);
    }

    @Test void createsSummaryOnlyFromExplicitRelevantSkills() {
        String source = "Example Candidate\nSkills\nJava, SQL, Python\nProjects\nBuilt a tracker.";
        String result = TailoringEngine.tailor(source, "Java backend engineer using SQL and Kubernetes", "Backend Intern");
        assertThat(result).contains("PROFESSIONAL SUMMARY", "Backend software engineering candidate with skills in Java, SQL.")
                .doesNotContain("Kubernetes");
    }

    @Test void neverPromotesNegativeOrExistingSummaryClaims() {
        String source = "Name\nSkills\nJava, no SQL experience\nEducation\nCollege";
        assertThat(TailoringEngine.tailor(source, "Java SQL", "Backend")).isEqualTo(source);
        String existing = "Name\nSummary\nCandidate profile\nSkills\nJava, SQL";
        assertThat(TailoringEngine.tailor(existing, "Java SQL", "Backend")).isEqualTo(existing);
    }
}
