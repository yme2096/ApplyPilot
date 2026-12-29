package ai.applypilot.chat;

import java.util.Locale;

/** Recognize read-only account questions before any external provider routing. */
final class PrivateChatQueries {
    enum Kind { NAME, SKILLS, PROFILE, AUTOPILOT }
    private PrivateChatQueries() {}
    static Kind classify(String input) {
        String s = input == null ? "" : input.toLowerCase(Locale.ROOT).strip();
        if (!s.matches("^(?:what|who|which|show|list|tell|do|can|how|is|give)\\b.*")) return null;
        if (s.matches(".*\\bautopilot\\b.*") &&
            s.matches(".*\\b(?:status|today|completed|running|running now|last|failures|progress|processed|doing|results|activity)\\b.*")) return Kind.AUTOPILOT;
        if (s.matches(".*\\b(?:my|i)\\b.*") && s.matches(".*\\b(?:name|called)\\b.*")) return Kind.NAME;
        if (s.matches(".*\\b(?:my|i)\\b.*") && s.matches(".*\\bskills?\\b.*")
                && !s.matches(".*\\b(?:job|role|internship|missing|need|required|gap)\\b.*")) return Kind.SKILLS;
        if (s.matches(".*\\b(?:my|saved)\\s+(?:candidate )?profile\\b.*")
                && !s.matches(".*\\b(?:match|suit|suitable|eligible|internships?|jobs?)\\b.*")) return Kind.PROFILE;
        return null;
    }
}
