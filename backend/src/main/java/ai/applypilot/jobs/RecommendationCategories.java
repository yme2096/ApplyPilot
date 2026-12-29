package ai.applypilot.jobs;

import java.util.*;

/** Categories are suggestions, never additional candidate qualifications. */
final class RecommendationCategories {
    static List<String> infer(Collection<String> skills, Collection<String> preferences) {
        var normalized=new HashSet<String>();
        for (String skill:skills) if(skill!=null) normalized.add(skill.strip().toLowerCase(Locale.ROOT));
        String roles=String.join(" ",preferences).toLowerCase(Locale.ROOT);
        var result=new LinkedHashSet<String>();
        if(normalized.contains("java") && (normalized.contains("spring boot") || roles.contains("backend"))) result.add("java-backend");
        else if(normalized.contains("java") || roles.contains("java")) result.add("java");
        if(normalized.stream().anyMatch(Set.of("react","typescript","javascript")::contains) && roles.contains("full")) result.add("full-stack");
        if(normalized.stream().anyMatch(Set.of("aws","azure","google cloud","gcp","docker","kubernetes")::contains) && roles.contains("cloud")) result.add("cloud");
        if(normalized.stream().anyMatch(Set.of("spring boot","postgresql","sql","node.js","django")::contains)) result.add("backend");
        result.add("software");
        return result.stream().limit(3).toList();
    }
    private RecommendationCategories() {}
}
