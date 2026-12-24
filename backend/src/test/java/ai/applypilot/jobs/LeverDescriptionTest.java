package ai.applypilot.jobs;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class LeverDescriptionTest {
    @Test void includesRequirementsInSalaryDescription() throws Exception {
        var posting = new ObjectMapper().readTree("""
            {"descriptionPlain":"Software internship","salaryDescriptionPlain":"Requirements: Java or Python"}
            """);
        assertTrue(PublicJobDiscoveryService.leverDescription(posting).contains("Java or Python"));
    }
}
