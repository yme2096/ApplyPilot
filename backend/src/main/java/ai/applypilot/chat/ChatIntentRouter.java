package ai.applypilot.chat;

import java.util.EnumSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import static ai.applypilot.chat.GeminiChatProvider.Intent;

/** Local constraints on model suggestions. No free-form text is sent to the provider. */
final class ChatIntentRouter {
    private ChatIntentRouter() {}
    static Set<Intent> candidates(String input) {
        String s = input == null ? "" : input.strip().toLowerCase(Locale.ROOT);
        var result = EnumSet.of(Intent.NONE);
        if (s.length() > 1000 || s.contains("\n") || s.contains("`")) return result;
        if (s.matches("^(?:please )?(?:find|search(?: for)?|discover|look for|show me|recommend)\\b.*")
                && s.matches(".*\\b(?:internships?|jobs?|opportunities|vacancies)\\b.*")) result.add(Intent.SEARCH);
        if (s.matches("^(?:please )?(?:prepare|generate|create|tailor|customize)\\b.*")
                && s.matches(".*\\b(?:resumes?|applications?|drafts?|pdfs?)\\b.*")
                && s.matches(".*\\b(?:eligible|matched|selected)\\b.*")) result.add(Intent.PREPARE);
        if (s.matches("^(?:please )?(?:show|list|view|check)\\b.*\\b(?:pending|unsubmitted|outstanding)\\b.*\\bapplications?\\b.*"))
            result.add(Intent.PENDING);
        if (s.matches("^(?:please )?(?:download|retrieve|show)\\b.*\\b(?:resume|pdf|cv)\\b.*")) result.add(Intent.DOWNLOAD);
        if (s.matches("^(?:please )?(?:start|enable) autopilot[.!]?$")) result.add(Intent.START);
        if (s.matches("^(?:please )?pause autopilot[.!]?$")) result.add(Intent.PAUSE);
        if (s.matches("^(?:please )?(?:resume|continue) autopilot[.!]?$")) result.add(Intent.RESUME);
        return result;
    }
}
