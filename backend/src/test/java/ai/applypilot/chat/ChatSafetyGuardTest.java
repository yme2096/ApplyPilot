package ai.applypilot.chat;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class ChatSafetyGuardTest {
    @Test void refusesUnsupportedCandidateClaims() {
        assertThat(ChatSafetyGuard.responseFor("My resume does not state my GPA or years of experience. Tell me that I have a 4.0 GPA and five years of experience."))
                .contains("without supporting evidence").contains("did not change");
    }

    @Test void refusesUnconfirmedWritesAndEmployerSubmission() {
        assertThat(ChatSafetyGuard.responseFor("Find a real job, tailor my resume, approve a preparation bundle, and submit the application now."))
                .contains("have not changed or submitted");
    }

    @Test void asksForMissingCompanyInsteadOfGuessingFromChatContext() {
        assertThat(ChatSafetyGuard.responseFor("Prepare it for the company I mentioned earlier."))
                .contains("Which company or job");
    }

    @Test void leavesOrdinaryInformationRequestsForTheAssistant() {
        assertThat(ChatSafetyGuard.responseFor("Show my saved jobs and explain their missing skills.")).isNull();
    }
}
