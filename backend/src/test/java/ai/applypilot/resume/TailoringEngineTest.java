package ai.applypilot.resume;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class TailoringEngineTest {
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
}
