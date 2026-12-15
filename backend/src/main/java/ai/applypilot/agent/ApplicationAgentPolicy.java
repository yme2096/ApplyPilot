package ai.applypilot.agent;

import java.util.Set;

public final class ApplicationAgentPolicy {
    public static final Set<String> MODES = Set.of("MANUAL", "ASSISTED", "AUTOPILOT");
    public static final int MAX_DAILY_APPLICATIONS = 20;
    private ApplicationAgentPolicy() {}
    public static boolean mayRunAutopilot(String mode, boolean requestedEnabled, boolean globalGate) {
        return !"AUTOPILOT".equals(mode) || !requestedEnabled || globalGate;
    }
    public static boolean shouldStopTask(String mode, boolean enabled, boolean paused) {
        return paused || ("AUTOPILOT".equals(mode) && !enabled);
    }
    public static boolean maySubmit(boolean candidatePermission, boolean globalGate, boolean adapterVerified) {
        // Deliberately fail closed until a permitted browser adapter and submission
        // confirmation protocol have passed controlled end-to-end qualification.
        return false;
    }
    public static boolean validDailyLimit(int limit) { return limit >= 0 && limit <= MAX_DAILY_APPLICATIONS; }
}
