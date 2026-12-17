package ai.applypilot.jobs;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;

/** Validates evidence against the current owner's records. */
public final class CandidateEvidence {
    private CandidateEvidence() {}
    public static boolean directlySupports(String answer, List<String> excerpts) {
        if (answer == null || answer.isBlank() || excerpts == null) return false;
        String claim=answer.trim().replaceAll("\\s+"," ").toLowerCase(Locale.ROOT);
        var literal=java.util.regex.Pattern.compile("(?<![\\p{L}\\p{N}])"+java.util.regex.Pattern.quote(claim)+"(?![\\p{L}\\p{N}])");
        return excerpts.stream().filter(Objects::nonNull)
            .map(s->s.trim().replaceAll("\\s+"," ").toLowerCase(Locale.ROOT))
            .anyMatch(s->literal.matcher(s).find());
    }
    public static List<String> validate(JdbcTemplate jdbc, UUID userId, List<AnswerLibraryController.EvidenceRef> evidence) {
        if (evidence == null || evidence.isEmpty())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "At least one candidate evidence excerpt is required.");
        List<String> verifiedExcerpts = new ArrayList<>();
        for (AnswerLibraryController.EvidenceRef ref : evidence) {
            if (ref == null || ref.sourceId() == null)
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Evidence source is required.");
            if (ref.excerpt() == null || ref.excerpt().isBlank())
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Evidence excerpt is required.");
            UUID sourceId;
            try { sourceId = UUID.fromString(ref.sourceId()); }
            catch (IllegalArgumentException ex) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Evidence source id is invalid."); }
            String sourceText;
            if ("resume".equals(ref.sourceType())) {
                if (ref.version() == null || ref.version() < 1)
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Resume evidence requires a version number.");
                var values = jdbc.query("SELECT rv.extracted_text FROM resume_versions rv JOIN resumes r ON r.id=rv.resume_id " +
                    "WHERE r.user_id=? AND r.id=? AND rv.version_number=?", (rs, row) -> rs.getString(1), userId, sourceId, ref.version());
                if (values.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Resume evidence source was not found.");
                sourceText = values.get(0);
            } else if ("profile".equals(ref.sourceType())) {
                String table = profileTable(ref.recordKind());
                var values = jdbc.query("SELECT to_jsonb(t)::text FROM " + table + " t WHERE id=? AND user_id=?" + ("skills".equals(ref.recordKind()) ? " AND verified=true" : ""),
                    (rs, row) -> rs.getString(1), sourceId, userId);
                if (values.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Profile evidence source was not found.");
                sourceText = values.get(0);
            } else {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Evidence source must be resume or profile.");
            }
            if (sourceText == null || !sourceText.toLowerCase(Locale.ROOT).contains(ref.excerpt().trim().toLowerCase(Locale.ROOT)))
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Evidence excerpt does not appear in the selected candidate record.");
            verifiedExcerpts.add(ref.excerpt().trim());
        }
        return verifiedExcerpts;
    }

    private static String profileTable(String kind) {
        return switch (Objects.requireNonNullElse(kind, "")) {
            case "education" -> "education_records";
            case "skills" -> "skill_records";
            case "projects" -> "projects";
            case "experience" -> "work_experiences";
            case "certifications" -> "certifications";
            case "achievements" -> "achievements";
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Profile evidence type is not supported.");
        };
    }
}

