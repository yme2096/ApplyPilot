package ai.applypilot.jobs;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/** Interprets only explicit eligibility criteria that can be compared with verified profile fields. */
final class EligibilityAnalyzer {
    record Result(String status, List<String> reasons) {}
    private static final String MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|summer|fall|winter|spring)";
    // Match an explicit graduation clause, never an arbitrary second year later in the posting.
    private static final Pattern GRADUATION = Pattern.compile(
        "\\b(?:graduat(?:e|es|ing|ion)|class of|batch of|degree completion)" +
        "(?:\\s+(?:date|year|expected|must be|is|in|of|from|between)){0,4}\\s*[:–-]?\\s*" +
        "(" + MONTH + "\\s+)?(20\\d{2})\\b" +
        "(?:\\s*(to|and|or|through|[-–—/])\\s*(" + MONTH + "\\s+)?(20\\d{2})\\b)?");
    private static final Pattern EXPERIENCE = Pattern.compile(
        "\\b(?:\\d{1,2}|one|two|three|four|five)(?:\\s*[-–]\\s*\\d{1,2})?\\s*\\+?\\s*(?:years?|yrs?|months?)\\b[^.;\\n]{0,55}\\bexperience\\b" +
        "|\\b(?:prior|previous)\\s+(?:internship|professional experience)|\\b(?:minimum|min)\\.?\\s+experience\\s*:?\\s*\\d+");
    private static final Pattern OTHER_ATTESTATIONS = Pattern.compile(
        "\\b(?:work authori[sz]ation|authori[sz]ed to work|sponsor(?:ship|ed)?|visa|citizenship|citizen|security clearance|" +
        "currently enrolled|must be enrolled|enrolled in|pursuing|returning to school|final year|final internship|high school|" +
        "bachelor|master|doctoral|ph\\.?d|b\\.?tech|gpa|cgpa|must reside|must be based|must be able to|must be available)\\b",
        Pattern.CASE_INSENSITIVE);

    Result analyze(String title, String description, Integer graduationYear) {
        String text = ((title == null ? "" : title) + " " + (description == null ? "" : description)).toLowerCase(Locale.ROOT);
        List<String> reasons = new ArrayList<>();
        var clause = GRADUATION.matcher(text);
        // A preferred experience statement is not a mandatory eligibility condition.
        boolean experience = java.util.Arrays.stream(text.split("[\\n;]|(?<=[.!?])\\s+"))
            .filter(part -> !part.matches("(?s).*\\b(?:preferred|optional|nice.to.have|bonus|a plus)\\b.*"))
            .anyMatch(part -> EXPERIENCE.matcher(part).find());
        if (clause.find()) {
            int low = Integer.parseInt(clause.group(2));
            int high = clause.group(5) == null ? low : Integer.parseInt(clause.group(5));
            String connector = clause.group(3);
            boolean partialYear = clause.group(1) != null || clause.group(4) != null;
            String suffix = text.substring(clause.end()).stripLeading();
            if (high < low || clause.find() || suffix.matches("(?s)^(?:or later|or earlier|onwards|and beyond|,\\s*20\\d\\d|and 20\\d\\d|or 20\\d\\d).*"))
                return new Result("UNKNOWN", List.of("Multiple or open-ended graduation conditions require review."));
            String years = low == high ? "year " + low : "range " + low + "–" + high;
            if (graduationYear == null) {
                reasons.add("The role specifies graduation " + years + ". Add a graduation year to assess this criterion.");
                return new Result("UNKNOWN", List.copyOf(reasons));
            }
            boolean alternatives = "or".equals(connector) || "/".equals(connector);
            if (graduationYear < low || graduationYear > high || (alternatives && graduationYear != low && graduationYear != high))
                return new Result("NOT_ELIGIBLE", List.of("Graduation year " + graduationYear + " does not match the stated " + years + "."));
            reasons.add("Graduation year " + graduationYear + " is within the stated " + years + ".");
            if (partialYear) reasons.add("The posting specifies a month or season. Confirm the exact graduation date.");
            if (experience) reasons.add("The experience requirement needs candidate confirmation.");
            if (OTHER_ATTESTATIONS.matcher(text).find()) reasons.add("Other eligibility conditions require candidate confirmation.");
            return new Result(reasons.size() > 1 ? "UNKNOWN" : "ELIGIBLE", List.copyOf(reasons));
        }

        if (experience) return new Result("UNKNOWN", List.of("The experience requirement needs candidate confirmation."));
        boolean explicit = OTHER_ATTESTATIONS.matcher(text).find() || text.contains("graduat");
        if (explicit) {
            reasons.add("The posting includes eligibility conditions that this profile does not fully verify; confirm them with the employer.");
            return new Result("UNKNOWN", List.copyOf(reasons));
        }
        reasons.add("No explicit eligibility criteria were detected. Eligibility is unknown and requires candidate review.");
        return new Result("UNKNOWN", List.copyOf(reasons));
    }
}
