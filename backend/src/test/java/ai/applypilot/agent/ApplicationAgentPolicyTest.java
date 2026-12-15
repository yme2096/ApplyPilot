package ai.applypilot.agent;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class ApplicationAgentPolicyTest {
    @Test
    void autopilotRequiresTheGlobalSafetyGate() {
        assertFalse(ApplicationAgentPolicy.mayRunAutopilot("AUTOPILOT", true, false));
        assertTrue(ApplicationAgentPolicy.mayRunAutopilot("AUTOPILOT", false, false));
        assertTrue(ApplicationAgentPolicy.mayRunAutopilot("MANUAL", true, false));
        assertTrue(ApplicationAgentPolicy.mayRunAutopilot("AUTOPILOT", true, true));
    }

    @Test
    void employerSubmissionRemainsDisabledEvenWhenAllFutureGatesAreTrue() {
        assertFalse(ApplicationAgentPolicy.maySubmit(true, true, false));
        assertFalse(ApplicationAgentPolicy.maySubmit(false, true, true));
        assertFalse(ApplicationAgentPolicy.maySubmit(true, false, true));
        assertFalse(ApplicationAgentPolicy.maySubmit(true, true, true));
    }

    @Test
    void dailySubmissionLimitIsBounded() {
        assertTrue(ApplicationAgentPolicy.validDailyLimit(0));
        assertTrue(ApplicationAgentPolicy.validDailyLimit(20));
        assertFalse(ApplicationAgentPolicy.validDailyLimit(-1));
        assertFalse(ApplicationAgentPolicy.validDailyLimit(21));
    }

    @Test
    void manualQueueRunsUnlessPausedButAutopilotMustBeEnabled() {
        assertFalse(ApplicationAgentPolicy.shouldStopTask("MANUAL", false, false));
        assertTrue(ApplicationAgentPolicy.shouldStopTask("MANUAL", false, true));
        assertTrue(ApplicationAgentPolicy.shouldStopTask("AUTOPILOT", false, false));
        assertFalse(ApplicationAgentPolicy.shouldStopTask("AUTOPILOT", true, false));
    }
}
