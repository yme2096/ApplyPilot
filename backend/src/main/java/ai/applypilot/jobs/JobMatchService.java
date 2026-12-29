package ai.applypilot.jobs;

import ai.applypilot.profile.ProfileRepository;
import ai.applypilot.profile.ProfileDto;
import ai.applypilot.resume.TailoringEngine;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

@Service
public class JobMatchService {

    private final ProfileRepository profileRepo;
    private final JdbcTemplate jdbc;

    public JobMatchService(ProfileRepository profileRepo,
                           JdbcTemplate jdbc) {
        this.profileRepo = profileRepo;
        this.jdbc = jdbc;
    }

    public record MatchResult(
        BigDecimal score,
        List<String> matchingRequirements,
        List<String> missingRequirements,
        List<String> partialMatches,
        String eligibilityStatus,
        List<String> eligibilityReasons,
        List<String> relevantProjects,
        String roleAlignment,
        String locationAlignment,
        String disclaimer
    ) {}

    public MatchResult calculateMatch(UUID userId, SavedJob job) {
        var result = calculateMatch(userId,job.getTitle(),job.getLocation(),job.getDescription());
        if (job.getDeadlineAt() == null || job.getDeadlineAt().isAfter(java.time.Instant.now())) return result;
        return new MatchResult(result.score(),result.matchingRequirements(),result.missingRequirements(),
            result.partialMatches(),"NOT_ELIGIBLE", List.of("The application deadline has passed."),
            result.relevantProjects(),result.roleAlignment(),result.locationAlignment(),result.disclaimer());
    }

    /** A preference may rule out an explicitly incompatible graduation year. It cannot establish eligibility. */
    public static boolean excludesGraduationYear(String title, String description, Integer targetYear) {
        return targetYear != null && "NOT_ELIGIBLE".equals(new EligibilityAnalyzer().analyze(title,description,targetYear).status());
    }

    public MatchResult calculateMatch(UUID userId, String jobTitle, String jobLocation, String jobDescription) {
        return calculateMatch(context(userId),jobTitle,jobLocation,jobDescription);
    }

    /** Reuse one owner-scoped evidence snapshot when ranking a batch of public postings. */
    public record MatchContext(ProfileDto profile,Set<String> candidateTokens,List<Map<String,Object>> projects) {}
    public MatchContext context(UUID userId) {
        var profile=profileRepo.findById(userId).map(p->p.dto()).orElse(null);
        var tokens=new HashSet<String>();
        for(var row:jdbc.queryForList("SELECT name FROM skill_records WHERE user_id=? AND verified = TRUE",userId)) {
            if(row.get("name") instanceof String name) tokens.addAll(tokenize(name));
        }
        return new MatchContext(profile,Set.copyOf(tokens),
            jdbc.queryForList("SELECT name,description,technologies FROM projects WHERE user_id=?",userId));
    }
    public MatchResult calculateMatch(MatchContext context,String jobTitle,String jobLocation,String jobDescription) {
        var profile=context.profile();
        String desc = jobDescription != null ? jobDescription : "";
        String title = jobTitle != null ? jobTitle : "";
        String loc = jobLocation != null ? jobLocation : "";

        // Separate required vs preferred skills from description
        var extractedSkills = SkillRequirementReader.read(desc);
        List<String> reqSkills = extractedSkills.required();
        List<String> prefSkills = extractedSkills.preferred();


        // Only explicitly verified skill records support a matched skill.
        Set<String> candidateTokens = context.candidateTokens();

        // Candidate projects can be relevant without establishing a verified skill.
        List<String> matchedProjects = new ArrayList<>();
            for (var row : context.projects()) {
                String pName = (String) row.get("name");
                String pDesc = (String) row.get("description");
                Object techsObj = row.get("technologies");
                String pTechs = techsObj != null ? techsObj.toString() : "";


                // Check if this project matches key skills in the job
                boolean relevant = false;
                for (String req : reqSkills) {
                    if ((pDesc != null && pDesc.toLowerCase(Locale.ROOT).contains(req.toLowerCase(Locale.ROOT))) ||
                        (pTechs.toLowerCase(Locale.ROOT).contains(req.toLowerCase(Locale.ROOT)))) {
                        relevant = true;
                        break;
                    }
                }
                if (relevant && pName != null) {
                    matchedProjects.add(pName + (pTechs.isBlank() ? "" : " (" + pTechs + ")"));
                }
            }

        // --- SCORING & EXPLANATIONS ---

        // A. Role Alignment (max 20 pts)
        double roleScore = 10.0;
        String roleAlign = "Unspecified alignment";
        if (!title.isBlank()) {
            String lowerTitle = title.toLowerCase(Locale.ROOT);
            if (profile != null && profile.preferredRoles() != null && !profile.preferredRoles().isEmpty()) {
                boolean direct = profile.preferredRoles().stream()
                    .anyMatch(r -> lowerTitle.contains(r.toLowerCase(Locale.ROOT)) || r.toLowerCase(Locale.ROOT).contains(lowerTitle));
                if (direct) {
                    roleScore = 20.0;
                    roleAlign = "Direct match with candidate's preferred roles";
                } else {
                    roleScore = 14.0;
                    roleAlign = "Adjacent or related engineering role";
                }
            }
        }

        // B. Location Alignment (max 15 pts)
        double locScore = 8.0;
        String locAlign = "Location requires review";
        String lowerLoc = loc.toLowerCase(Locale.ROOT);
        if (PublicJobDiscoveryService.locationMatches(lowerLoc,"remote")) {
            locScore = 15.0;
            locAlign = "Remote listing. Confirm geographic restrictions.";
        } else if (profile != null && profile.preferredLocations() != null) {
            boolean matchedLoc = profile.preferredLocations().stream()
                .anyMatch(l -> PublicJobDiscoveryService.locationMatches(lowerLoc,l));
            if (matchedLoc) {
                locScore = 15.0;
                locAlign = "Matches preferred candidate location: " + loc;
            }
        }

        // C. Required Skills (max 30 pts)
        List<String> matchingReqs = new ArrayList<>();
        List<String> missingReqs = new ArrayList<>();

        if (!reqSkills.isEmpty()) {
            for (String req : reqSkills) {
                if (containsRequirement(candidateTokens, req)) {
                    matchingReqs.add(req);
                } else {
                    missingReqs.add(req);
                }
            }
        }

        double reqRatio = (matchingReqs.size() + missingReqs.size()) > 0
            ? (double) matchingReqs.size() / (double) (matchingReqs.size() + missingReqs.size())
            : 0.5;
        double reqScore = reqRatio * 30.0;

        // D. Preferred / Bonus Skills (max 15 pts)
        List<String> partialMatches = new ArrayList<>();
        for (String pref : prefSkills) {
            if (containsRequirement(candidateTokens, pref)) {
                partialMatches.add(pref);
            }
        }
        double prefRatio = !prefSkills.isEmpty() ? (double) partialMatches.size() / (double) prefSkills.size() : 0.4;
        double prefScore = Math.min(15.0, prefRatio * 15.0);

        // E. Education, Graduation Year & Internship Eligibility (max 10 pts)
        double eduScore = 5.0; // Neutral contribution: missing education data must not imply eligibility.
        Integer gradYear = profile != null ? profile.graduationYear() : null;
        EligibilityAnalyzer.Result eligibility = new EligibilityAnalyzer().analyze(title, desc, gradYear);
        if ("ELIGIBLE".equals(eligibility.status()) && (!missingReqs.isEmpty() || extractedSkills.alternatives())) {
            var reasons = new ArrayList<>(eligibility.reasons());
            if (!missingReqs.isEmpty()) reasons.add("Explicit skill requirements need confirmation: " + String.join(", ",missingReqs) + ".");
            if (extractedSkills.alternatives()) reasons.add("Alternative skill requirements need review; the posting does not require every language listed.");
            eligibility = new EligibilityAnalyzer.Result("UNKNOWN",List.copyOf(reasons));
        }

        if("UNKNOWN".equals(eligibility.status())) {
            var reasons=new ArrayList<>(eligibility.reasons());
            if(!missingReqs.isEmpty()) reasons.add("Required skills not verified in your profile: "+String.join(", ",missingReqs)+".");
            if(extractedSkills.alternatives()) reasons.add("The posting lists alternative skills; review which option applies.");
            if(gradYear==null) reasons.add("Your graduation year is not saved.");
            eligibility=new EligibilityAnalyzer.Result("UNKNOWN",List.copyOf(reasons));
        }

        // F. Relevant Experience & Projects (max 10 pts)
        double projectScore = !matchedProjects.isEmpty() ? Math.min(10.0, matchedProjects.size() * 5.0) : 4.0;

        // Total sum
        double total = Math.min(100.0, roleScore + locScore + reqScore + prefScore + eduScore + projectScore);

        String disclaimer = "Estimated criteria alignment based on candidate-provided records. This is an objective alignment aid, not a guaranteed ATS score or prediction of employer selection.";

        return new MatchResult(
            BigDecimal.valueOf(total).setScale(2, RoundingMode.HALF_UP),
            matchingReqs.stream().limit(15).toList(),
            missingReqs.stream().limit(10).toList(),
            partialMatches.stream().limit(10).toList(),
            eligibility.status(),
            eligibility.reasons(),
            matchedProjects.stream().limit(5).toList(),
            roleAlign,
            locAlign,
            disclaimer
        );
    }

    private Set<String> tokenize(String text) {
        if (text == null) return Set.of();
        String[] parts = text.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9+#./ ]", " ").split("\\s+");
        Set<String> set = new HashSet<>();
        for (String p : parts) {
            if (p.length() >= 2) set.add(p);
        }
        return set;
    }

    private boolean containsRequirement(Set<String> candidateTokens, String requirement) {
        Set<String> requiredTokens = tokenize(requirement);
        return !requiredTokens.isEmpty() && candidateTokens.containsAll(requiredTokens);
    }
}
