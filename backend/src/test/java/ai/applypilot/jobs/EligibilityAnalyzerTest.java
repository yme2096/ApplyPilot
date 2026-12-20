package ai.applypilot.jobs;

import org.junit.jupiter.api.Test;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class EligibilityAnalyzerTest {
    private final EligibilityAnalyzer analyzer = new EligibilityAnalyzer();

    @Test
    void marksMatchingExplicitGraduationWindowEligible() {
        var result = analyzer.analyze("Software Intern", "Must be graduating between 2026 and 2028.", 2027);
        assertThat(result.status()).isEqualTo("ELIGIBLE");
        assertThat(result.reasons()).anyMatch(reason -> reason.contains("within the stated range"));
    }

    @Test
    void marksExplicitGraduationWindowMismatchNotEligible() {
        var result = analyzer.analyze("Graduate Engineer", "Graduation year 2025 to 2026 required.", 2024);
        assertThat(result.status()).isEqualTo("NOT_ELIGIBLE");
    }

    @Test
    void keepsEnrollmentAndAuthorizationUnknownWithoutVerifiedProfileFacts() {
        assertThat(analyzer.analyze("Engineering Intern", "Must be currently enrolled in a degree program.", 2027).status()).isEqualTo("UNKNOWN");
        assertThat(analyzer.analyze("Backend Engineer", "Must have work authorization in the United States.", null).status()).isEqualTo("UNKNOWN");
    }

    @Test
    void matchingGraduationWindowDoesNotOverrideUnverifiedLegalRequirements() {
        var result=analyzer.analyze("Software Intern",
            "Graduation year 2027 to 2028. Work authorization is required.",2028);
        assertThat(result.status()).isEqualTo("UNKNOWN");
        assertThat(result.reasons()).anyMatch(reason->reason.contains("confirmation"));
    }

    @Test
    void missingCriteriaNeverDefaultsToEligible() {
        var result = analyzer.analyze("Software Engineer", "Build backend services with Java.", null);
        assertThat(result.status()).isEqualTo("UNKNOWN");
        assertThat(result.reasons().getFirst()).contains("No explicit eligibility criteria");
    }

    @Test void checksExactYearsAndDoesNotTreatTheStartDateAsASecondGraduationYear() {
        assertThat(analyzer.analyze("SDE Intern","Class of 2028.",2028).status()).isEqualTo("ELIGIBLE");
        assertThat(analyzer.analyze("SDE Intern","Graduating in 2027. Work starts in 2028.",2028).status()).isEqualTo("NOT_ELIGIBLE");
        assertThat(analyzer.analyze("SDE Intern","Class of 2027 or 2029.",2028).status()).isEqualTo("NOT_ELIGIBLE");
        assertThat(analyzer.analyze("SDE Intern","Graduation year 2027 or later.",2028).status()).isEqualTo("UNKNOWN");
        assertThat(analyzer.analyze("SDE Intern","Graduating between December 2027 and June 2028.",2028).status()).isEqualTo("UNKNOWN");
        assertThat(analyzer.analyze("SDE Intern","Graduating between December 2027 and June 2028.",2029).status()).isEqualTo("NOT_ELIGIBLE");
    }

    @Test void experienceAndDegreeCriteriaRequireIndependentConfirmation() {
        for (String condition : List.of("2+ years of professional experience required.",
                "1–2 years of backend experience.", "Prior internship required.", "Must be pursuing a B.Tech degree.")) {
            var result=analyzer.analyze("Intern","Graduation 2027 to 2028. " + condition,2028);
            assertThat(result.status()).as(condition).isEqualTo("UNKNOWN");
            assertThat(result.reasons()).anyMatch(s->s.contains("confirmation"));
        }
    }
}
