package ai.applypilot.jobs;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.*;
import static org.assertj.core.api.Assertions.*;

class RecommendationIntelligenceTest {
    @Test void categoriesUseVerifiedSkillsAndPreferencesWithoutInventingSkills() {
        assertThat(RecommendationCategories.infer(List.of("Java","Spring Boot","PostgreSQL"),List.of()))
            .contains("java-backend","backend","software");
        assertThat(RecommendationCategories.infer(List.of(),List.of())).containsExactly("software");
        assertThat(RecommendationCategories.infer(List.of(),List.of("Java developer"))).contains("java","software");
    }
    @Test void durationDoesNotDoubleCountOrIncludeInternshipsOrIncompleteDates() {
        var rows=List.<Map<String,Object>>of(
            Map.of("start_date","2022-01","end_date","2023-01","internship",false),
            Map.of("start_date","2022-01","end_date","2023-01","internship",false),
            Map.of("start_date","2021-01","end_date","2024-01","internship",true),
            Map.of("start_date","2023","end_date","present","internship",false));
        assertThat(ExperienceEvidence.months(rows,YearMonth.of(2025,1))).isEqualTo(11);
        assertThat(ExperienceEvidence.requiredMonths("2+ years of professional experience")).isEqualTo(24);
        assertThat(ExperienceEvidence.requiredMonths("3 years of experience preferred")).isZero();
        assertThat(ExperienceEvidence.requiredMonths("Candidate Persona 3-4 years in SaaS integrations")).isEqualTo(36);
        assertThat(ExperienceEvidence.requiredMonths("Experience: 6–9 Years Relevant Experience: 2+ Years")) .isEqualTo(72);
        assertThat(ExperienceEvidence.requiredMonths("6–9 years of overall software development experience. 2+ years of relevant experience.")) .isEqualTo(72);
        assertThat(PersonalRecommendations.tooSenior("Dialogflow CX Developer","Experience: 6–9 Years",0,null)).isTrue();
        assertThat(PersonalRecommendations.tooSenior("SDE II","Candidate Persona 3-4 years in SaaS",0,2028)).isTrue();
        assertThat(PersonalRecommendations.tooSenior("Software Development Engineer 3, AI & Application Security","",0,2028)).isTrue();
        assertThat(PersonalRecommendations.tooSenior("Software Development Engineer 3","",60,null)).isFalse();
        assertThat(PersonalRecommendations.tooSenior("Software Engineer Intern","Requirements: Java",0,2028)).isFalse();
    }
    @Test void scoreSeparatesEvidenceFromEligibilityAndDoesNotAwardUnknownCriteria() {
        var job=new PublicJobDiscoveryService.PublicJob("Java Backend Engineer","Example","Bengaluru",
            "Requirements:\nJava and Spring Boot\nPreferred qualifications:\nDocker","",
            List.of(),"https://example.org/job","https://example.org");
        var match=new JobMatchService.MatchResult(BigDecimal.TEN,List.of("Java"),List.of("Spring Boot"),
            List.of(), "UNKNOWN",List.of("Review"),List.of(),"","","");
        var score=RecommendationScoring.score(job,match,List.of("java-backend","software"),List.of("Bangalore"),0);
        assertThat(score.components()).containsEntry("Required skills (45)",23).containsEntry("Location (10)",10)
            .containsEntry("Education eligibility (5)",0).containsEntry("Experience (5)",0)
            .containsEntry("Preferred skills (10)",0);
        assertThat(score.value()).isBetween(40,70);
    }
    @Test void snapshotsRoundTripIncludingOlderJobsWithoutSalary() throws Exception {
        var mapper=new ObjectMapper().findAndRegisterModules();
        var job=mapper.readValue("""
            {"title":"Engineer","company":"Example","location":"India","description":"Java",
             "postedAt":"","tags":[],"applicationUrl":"https://example.org","sourceUrl":"https://example.org"}
            """,PublicJobDiscoveryService.PublicJob.class);
        assertThat(job.salary()).isNull();
        assertThat(mapper.readValue(mapper.writeValueAsString(job),PublicJobDiscoveryService.PublicJob.class)).isEqualTo(job);
    }
    @Test void skillAliasesAreNormalizedWithoutSubstringMatches() {
        assertThat(JobIngestionService.extractSkills("Required: Postgres, SpringBoot, K8s and JavaScript").get("required"))
            .contains("PostgreSQL","Spring Boot","Kubernetes","JavaScript").doesNotContain("Java");
    }
    @Test void flattenedMustHaveAndGoodToHaveHeadingsRemainDistinct() {
        var skills=SkillRequirementReader.read("Some overview. Must-Have Skills Dialogflow CX, JavaScript, TypeScript Good-to-Have Skills Git, SQL");
        assertThat(skills.required()).contains("Dialogflow CX","JavaScript","TypeScript").doesNotContain("Git","SQL");
        assertThat(skills.preferred()).contains("Git","SQL");
    }
    @Test void alternativeLanguageCountsAsOneRequirementInsteadOfFour() {
        String description="Requirements Currently pursuing a degree. Proficiency in at least one programming language (e.g., Python, JavaScript, Java, C++). Nice to Have Docker";
        var skills=SkillRequirementReader.read(description);
        assertThat(skills.required()).isEmpty();
        assertThat(skills.groups()).hasSize(1);
        assertThat(skills.groups().getFirst()).contains("Java","JavaScript","Python","C++");
        var job=new PublicJobDiscoveryService.PublicJob("Software Engineer Intern","Example","India",description,"",List.of(),"https://example.org/job","https://example.org");
        var match=new JobMatchService.MatchResult(BigDecimal.TEN,List.of(),List.of(),List.of("Java"),"UNKNOWN",List.of(),List.of(),"","","");
        assertThat(RecommendationScoring.score(job,match,List.of("software"),List.of("India"),0).components())
            .containsEntry("Required skills (45)",45);
    }
    @Test void differentVerifiedProfilesRankDifferentRoles() {
        var matching=new JobMatchService(null,null);
        var javaProfile=new JobMatchService.MatchContext(null,Set.of("java","spring","boot"),List.of());
        var pythonProfile=new JobMatchService.MatchContext(null,Set.of("python","django"),List.of());
        var javaJob=new PublicJobDiscoveryService.PublicJob("Java Backend Engineer","Example","India",
            "Requirements: Java and Spring Boot.","",List.of(),"https://example.org/java","https://example.org");
        var pythonJob=new PublicJobDiscoveryService.PublicJob("Python Developer","Example","India",
            "Requirements: Python and Django.","",List.of(),"https://example.org/python","https://example.org");
        java.util.function.BiFunction<JobMatchService.MatchContext,PublicJobDiscoveryService.PublicJob,Integer> score=(profile,job)->
            RecommendationScoring.score(job,matching.calculateMatch(profile,job.title(),job.location(),job.description()),
                List.of("software"),List.of("India"),0).value();
        assertThat(score.apply(javaProfile,javaJob)).isGreaterThan(score.apply(javaProfile,pythonJob));
        assertThat(score.apply(pythonProfile,pythonJob)).isGreaterThan(score.apply(pythonProfile,javaJob));
    }
}
