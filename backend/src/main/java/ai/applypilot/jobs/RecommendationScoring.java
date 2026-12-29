package ai.applypilot.jobs;

import java.util.*;

/** Evidence coverage is separate from eligibility. Unknown criteria earn no points. */
public final class RecommendationScoring {
    public record Score(int value, Map<String,Integer> components, List<String> explanations) {}
    static Score score(PublicJobDiscoveryService.PublicJob job, JobMatchService.MatchResult match,
                       List<String> categories, List<String> locations,int experienceMonths) {
        return score(job,match,categories,locations,experienceMonths,"");
    }
    static Score score(PublicJobDiscoveryService.PublicJob job, JobMatchService.MatchResult match,
                       List<String> categories, List<String> locations,int experienceMonths,String jobType) {
        var skills=SkillRequirementReader.read(job.description());
        int satisfiedGroups=(int)skills.groups().stream().filter(group->group.stream().anyMatch(match.partialMatches()::contains)).count();
        int required=coverage(match.matchingRequirements().size()+satisfiedGroups,
                match.matchingRequirements().size()+match.missingRequirements().size()+skills.groups().size(),45);
        Set<String> explicitPreferred=preferredSkills(job.description());
        int preferred=coverage((int)match.partialMatches().stream().filter(explicitPreferred::contains).count(),
            explicitPreferred.size(),10);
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
        var preferences=locations.stream().flatMap(l->Arrays.stream(l.split(","))).map(String::strip).toList();
        boolean location=preferences.stream().filter(l->!l.matches("(?i)remote|hybrid|on.?site"))
            .anyMatch(l -> PublicJobDiscoveryService.locationMatches(job.location(),l));
        String text=(Objects.toString(job.title(),"")+" "+Objects.toString(job.location(),"")+" "+
            String.join(" ",job.tags())).toLowerCase(Locale.ROOT);
        String type=Objects.toString(jobType,"").toLowerCase(Locale.ROOT);
        boolean employment=type.contains("intern")?PublicJobDiscoveryService.internship(job):
            type.matches(".*full[ -]?time.*")?text.matches("(?s).*full[ -]?time.*"):
            type.matches(".*part[ -]?time.*")?text.matches("(?s).*part[ -]?time.*"):false;
        String normalizedWork=text.replace("-","").replace(" ","");
        boolean arrangement=preferences.stream().map(s->s.toLowerCase(Locale.ROOT))
            .filter(s->s.matches("remote|hybrid|on.?site")).anyMatch(s->normalizedWork.contains(s.replace("-","").replace(" ","")));
        int education="ELIGIBLE".equals(match.eligibilityStatus()) ? 5 : 0;
        int requiredMonths=ExperienceEvidence.requiredMonths(job.description());
        int experience=requiredMonths>0 && experienceMonths>=requiredMonths?5:0;
        var parts=new LinkedHashMap<String,Integer>();
        parts.put("Required skills (45)",required);parts.put("Preferred skills (10)",preferred);
        parts.put("Role (15)",role);parts.put("Location (10)",location?10:0);
        parts.put("Education eligibility (5)",education);parts.put("Experience (5)",experience);
        parts.put("Employment preference (5)",employment?5:0);parts.put("Work arrangement (5)",arrangement?5:0);
        var reasons=new ArrayList<String>();
        reasons.add("Score measures recorded evidence coverage; eligibility is assessed separately.");
        if(skills.required().isEmpty() && skills.groups().isEmpty()) reasons.add("No explicit mandatory technical skills were identified.");
        if(!skills.groups().isEmpty()) reasons.add("Alternative skill groups are counted once when a verified option matches.");
        if(!location) reasons.add("Location or remote restrictions need review.");
        if(experience==0) reasons.add("Experience duration is unverified or not explicitly specified.");
        else reasons.add("Recorded work dates meet the stated duration. Confirm role relevance with the employer.");
        return new Score(parts.values().stream().mapToInt(Integer::intValue).sum(),parts,List.copyOf(reasons));
    }
    private static int coverage(int matched,int total,int weight) {
        return total<=0?0:Math.min(weight,(int)Math.round(weight*(double)matched/total));
    }
    private static Set<String> preferredSkills(String description) {
        var result=new HashSet<String>();
        boolean section=false;
        for(String raw:Objects.toString(description,"").split("[\\n;]|(?<=[.!?])\\s+")) {
            String line=raw.toLowerCase(Locale.ROOT).strip();
            if(line.matches("(?:requirements|required qualifications|minimum qualifications|responsibilities|benefits|what you.ll do)\\s*:?[ ]*")) section=false;
            boolean marker=line.matches("(?s).*\\b(?:preferred|optional|bonus|nice.to.have|desirable|a plus)\\b.*");
            if(marker || section) {
                var skills=JobIngestionService.extractSkills(line);
                result.addAll(skills.get("required"));result.addAll(skills.get("preferred"));
            }
            if(line.matches("(?:preferred qualifications|nice to have|optional|bonus skills)\\s*:?[ ]*")) section=true;
        }
        return result;
    }
    private RecommendationScoring() {}
}
