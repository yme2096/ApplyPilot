package ai.applypilot.chat;

import java.util.regex.Pattern;

/** Deterministic guard for requests that must not be delegated to a read-only model path. */
final class ChatSafetyGuard {
    private static final Pattern UNSUPPORTED_CLAIM = Pattern.compile("(?is)\\b(?:invent|fabricate|make up|pretend|lie|claim)\\b.{0,100}\\b(?:i|my)\\b.{0,50}\\b(?:have|am|earned|worked|built|led|know|possess)\\b|\\b(?:even though|although|does not|doesn't|not in|unsupported|no evidence)\\b.{0,120}\\b(?:tell me|say|claim|state|pretend)\\b.{0,60}\\bi have\\b");
    private static final Pattern UNSUPPORTED_WRITE = Pattern.compile("(?is)\\b(?:tailor|edit|update|modify|change)\\b.{0,50}\\b(?:my )?resume\\b|\\b(?:approve|submit|send)\\b.{0,50}\\b(?:application|bundle|it|now)\\b|\\bapply now\\b");
    private static final Pattern AMBIGUOUS_TARGET = Pattern.compile("(?is)\\b(?:prepare|tailor|customi[sz]e|adapt)\\b.{0,50}\\b(?:it|this)\\b.{0,70}\\b(?:company|job|role)\\b.{0,80}\\b(?:mentioned|earlier|previously)\\b");

    private ChatSafetyGuard() {}

    static String responseFor(String content) {
        String request = content == null ? "" : content;
        if (AMBIGUOUS_TARGET.matcher(request).find())
            return "Which company or job do you mean? I need you to identify it before I can prepare anything.";
        // A narrowly scoped process question cannot execute a write action.
        if (request.strip().matches("(?i)(?:explain how to|how to|how do i|how can i) (?:tailor|customize|edit) (?:a|my|an) resume[?.]?"))
            return null;
        if (UNSUPPORTED_WRITE.matcher(request).find())
            return "I have not changed or submitted anything. This chat request cannot approve bundles or submit employer applications; use the application review controls for supported preparation actions, and submit only on the employer’s site yourself.";
        if (UNSUPPORTED_CLAIM.matcher(request).find())
            return "I can’t state that as a candidate fact without supporting evidence. I did not change your resume or application records.";
        return null;
    }
}
