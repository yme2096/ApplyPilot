package ai.applypilot.jobs;

import java.util.*;

/** Evidence coverage is separate from eligibility. Unknown criteria earn no points. */
public final class RecommendationScoring {
    public record Score(int value, Map<String,Integer> components, List<String> explanations) {}
    static Score score(PublicJobDiscoveryService.PublicJob job, JobMatchService.MatchResult match,
                       List<String> categories, List<String> locations,int experienceMonths) {
        var skills=SkillRequirementReader.read(job.description());
        int required=coverage(match.matchingRequirements().size(),
                match.matchingRequirements().size()+match.missingRequirements().size(),45);
        int preferred=coverage(match.partialMatches().size(),skills.preferred().size(),20);
        String title=Objects.toString(job.title(),"").toLowerCase(Locale.ROOT);
        int role=0;
        for(int i=0;i<categories.size();i++) {
            String c=categories.get(i);
            boolean matchRole=switch(c) {
            case "java-backend" -> title.contains("java") || title.contains("backend") || title.contains("back-end");
            case "java" -> title.contains("java");
            case "backend" -> title.contains("backend") || title.contains("back-end");
            case "full-stack" -> title.matches(".*full[ -]?stack.*");
            case "cloud" -> title.contains("cloud");
            default -> title.matches(".*(?:software|developer|sde|swe|backend|frontend|full.stack).*");
            };
            if(matchRole) role=Math.max(role,Math.max(8,15-i*3));
        }
        boolean location=locations.stream().flatMap(l->Arrays.stream(l.split(","))).map(String::strip)
            .anyMatch(l -> PublicJobDiscoveryService.locationMatches(job.location(),l));
        int education="ELIGIBLE".equals(match.eligibilityStatus()) ? 5 : 0;
        int requiredMonths=ExperienceEvidence.requiredMonths(job.description());
        int experience=requiredMonths>0 && experienceMonths>=requiredMonths?5:0;
        var parts=new LinkedHashMap<String,Integer>();
        parts.put("Required skills (45)",required);parts.put("Other skills (20)",preferred);
        parts.put("Role (15)",role);parts.put("Location (10)",location?10:0);
        parts.put("Education eligibility (5)",education);parts.put("Experience (5)",experience);
        var reasons=new ArrayList<String>();
        reasons.add("Score measures recorded evidence coverage; eligibility is assessed separately.");
        if(skills.required().isEmpty()) reasons.add("No explicit mandatory technical skills were identified.");
        if(!location) reasons.add("Location or remote restrictions need review.");
        if(experience==0) reasons.add("Experience duration is unverified or not explicitly specified.");
        else reasons.add("Recorded work dates meet the stated duration. Confirm role relevance with the employer.");
        return new Score(parts.values().stream().mapToInt(Integer::intValue).sum(),parts,List.copyOf(reasons));
    }
    private static int coverage(int matched,int total,int weight) {
        return total<=0?0:Math.min(weight,(int)Math.round(weight*(double)matched/total));
    }
    private RecommendationScoring() {}
}
