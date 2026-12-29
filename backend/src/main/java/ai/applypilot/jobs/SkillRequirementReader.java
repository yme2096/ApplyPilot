package ai.applypilot.jobs;

import java.util.*;
import java.util.regex.Pattern;

/** Classifies explicit requirements conservatively. Mentions and alternatives are not mandatory skills. */
final class SkillRequirementReader {
    private static final Pattern REQUIRED = Pattern.compile("\\b(?:required|requirements|must|mandatory|essential|minimum qualifications)\\b");
    private static final Pattern PREFERRED = Pattern.compile("\\b(?:preferred|optional|bonus|nice.to.have|plus|desirable|desired|advantageous)\\b");
    private static final Pattern ALTERNATIVE = Pattern.compile("\\b(?:or|either|one of)\\b");
    record Skills(List<String> required, List<String> preferred, boolean alternatives) {}

    static Skills read(String description) {
        var required=new LinkedHashSet<String>();
        var preferred=new LinkedHashSet<String>();
        boolean alternatives=false;
        boolean requiredSection=false;
        // Public boards often flatten HTML headings into a single paragraph.
        String normalized=Objects.toString(description,"")
            .replaceAll("(?i)\\b(?:must[ -]have skills|required skills(?:\\s*&\\s*qualifications)?)\\b\\s*:?\\s*","\nRequirements\n")
            .replaceAll("(?i)\\b(?:good[ -]to[ -]have skills|nice[ -]to[ -]have skills)\\b\\s*:?\\s*","\nPreferred qualifications\n");
        for(String raw:normalized.split("[\\n;]|(?<=[.!?])\\s+")) {
            String part=raw.toLowerCase(Locale.ROOT).strip();
            if(part.isBlank()) continue;
            if(part.matches("(?:requirements|required qualifications|minimum qualifications|must have)\\s*:?[ ]*")) { requiredSection=true; continue; }
            if(part.matches("(?:preferred qualifications|nice to have|optional|bonus skills)\\s*:?[ ]*")) { requiredSection=false; continue; }
            if(part.matches("(?:responsibilities|about (?:us|the role|the team)|what (?:you(?:'ll| will) do|we offer)|benefits|the role)\\s*:?[ ]*")) { requiredSection=false; continue; }
            var found=JobIngestionService.extractSkills(part);
            var skills=new LinkedHashSet<String>(found.get("required"));
            skills.addAll(found.get("preferred"));
            boolean optional=PREFERRED.matcher(part).find();
            boolean mandatory=!optional && (requiredSection || REQUIRED.matcher(part).find());
            if(mandatory && skills.size()>1 && ALTERNATIVE.matcher(part).find()) {
                alternatives=true;
                preferred.addAll(skills);
            } else if(mandatory) required.addAll(skills);
            else preferred.addAll(skills);
            if(optional) requiredSection=false;
        }
        preferred.removeAll(required);
        return new Skills(List.copyOf(required),List.copyOf(preferred),alternatives);
    }
}
