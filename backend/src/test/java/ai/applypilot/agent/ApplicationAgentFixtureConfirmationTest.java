package ai.applypilot.agent;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

class ApplicationAgentFixtureConfirmationTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test void accepts_only_confirmation_bound_to_exact_resume_version_and_answers() {
        UUID taskId=UUID.randomUUID(),resumeId=UUID.randomUUID();
        List<Map<String,Object>> answers=List.of(Map.of("question","Why this role?","answer","Synthetic evidence-based answer"));
        Map<String,Object> receipt=Map.of("status","CONFIRMED","confirmationId","fixture-123",
                "idempotencyKey",taskId.toString(),"resumeId",resumeId.toString(),"resumeVersion",3,
                "resumeSha256","a".repeat(64),"answerSnapshot",answers);
        assertTrue(ApplicationAgentService.fixtureConfirmationMatches(taskId,resumeId,3,"a".repeat(64),answers,receipt,mapper));
    }

    @Test void rejects_missing_or_mismatched_confirmation_evidence() {
        UUID taskId=UUID.randomUUID(),resumeId=UUID.randomUUID();
        List<Map<String,Object>> answers=List.of(Map.of("question","Why this role?","answer","Synthetic evidence-based answer"));
        Map<String,Object> base=Map.of("status","CONFIRMED","confirmationId","fixture-123",
                "idempotencyKey",taskId.toString(),"resumeId",resumeId.toString(),"resumeVersion",3,
                "resumeSha256","a".repeat(64),"answerSnapshot",answers);
        assertFalse(ApplicationAgentService.fixtureConfirmationMatches(taskId,resumeId,3,"a".repeat(64),answers,
                Map.of("status","CONFIRMED","confirmationId","fixture-123","resumeSha256","a".repeat(64)),mapper));
        var wrongHash=new java.util.HashMap<>(base);wrongHash.put("resumeSha256","b".repeat(64));
        assertFalse(ApplicationAgentService.fixtureConfirmationMatches(taskId,resumeId,3,"a".repeat(64),answers,wrongHash,mapper));
        var wrongVersion=new java.util.HashMap<>(base);wrongVersion.put("resumeVersion",2);
        assertFalse(ApplicationAgentService.fixtureConfirmationMatches(taskId,resumeId,3,"a".repeat(64),answers,wrongVersion,mapper));
        var wrongAnswers=new java.util.HashMap<>(base);wrongAnswers.put("answerSnapshot",List.of(Map.of("question","Why this role?","answer","Changed answer")));
        assertFalse(ApplicationAgentService.fixtureConfirmationMatches(taskId,resumeId,3,"a".repeat(64),answers,wrongAnswers,mapper));
    }
}
