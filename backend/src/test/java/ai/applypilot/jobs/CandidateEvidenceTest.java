package ai.applypilot.jobs;

import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class CandidateEvidenceTest {
    @Test void automaticAnswersRequireDirectSupport() {
        assertTrue(CandidateEvidence.directlySupports("Java", List.of("Skills: Java, SQL")));
        assertFalse(CandidateEvidence.directlySupports("Java and Kubernetes", List.of("Skills: Java, SQL")));
        assertFalse(CandidateEvidence.directlySupports("Java", List.of("Skills: JavaScript")));
        assertFalse(CandidateEvidence.directlySupports("Led a team", List.of()));
    }
}
