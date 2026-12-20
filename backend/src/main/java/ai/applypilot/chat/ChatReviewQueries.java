package ai.applypilot.chat;

import org.springframework.jdbc.core.JdbcTemplate;
import java.util.*;
import java.util.regex.Pattern;

/** Deterministic account reads never need a candidate profile or an AI call. */
final class ChatReviewQueries {
    private static final Pattern DAILY = Pattern.compile("(?i)\\b(?:daily|today(?:'s)?|last 24 hours?)\\s+(?:autopilot\\s+)?(?:results?|activity|summar(?:y|ies)|report)\\b|\\b(?:results?|activity|summary) (?:for )?today\\b");
    private static final Pattern PENDING = Pattern.compile("(?i)\\b(?:pending|unsubmitted|outstanding) (?:application|bundle|draft)s?\\b|\\bapplications? (?:are )?(?:pending|awaiting (?:my )?review)\\b");
    private static final Pattern HISTORY = Pattern.compile("(?i)\\b(?:historical|submitted|recorded|previous) (?:resumes?|pdfs?)\\b|\\bresumes? (?:I )?(?:used|submitted|sent)\\b");
    private static final Pattern COMPANY = Pattern.compile("(?i)\\b(?:resumes?|pdfs?|cv)\\b.{0,55}?\\b(?:for|to|at)\\s+(?:the )?(.{1,120}?)\\s*[?.!]*$");
    private static final Pattern COMPANY_FIRST = Pattern.compile("(?i)^(?:show|download|view|retrieve|find|get|list)\\s+(?:me )?(?:my )?(?:submitted |historical )?(.{1,120}?) (?:resumes?|pdfs?|cv)[?.!]*$");
    private ChatReviewQueries() {}

    static String company(String command) {
        var match = COMPANY.matcher(command);
        if (!match.find()) {
            match = COMPANY_FIRST.matcher(command);
            if (!match.matches()) return "";
        }
        var candidate = match.group(1).trim().replaceFirst("(?i)\\s+application$", "");
        if (candidate.matches("(?i)(?:an? |my |the )?(?:application(?: history)?|my|me|the|all|saved|submitted|recorded|previous|historical|exact|older|company[- ]specific|tailored|latest|all saved|original|uploaded|stored|private|full|exact historical|job)")) return "";
        return candidate;
    }

    static boolean daily(String text) { return DAILY.matcher(text).find(); }
    static boolean pending(String text) { return PENDING.matcher(text).find(); }
    static boolean historical(String text) { return HISTORY.matcher(text).find(); }

    static String activity(JdbcTemplate jdbc, UUID user) {
        var row = jdbc.queryForMap("""
            SELECT count(*) FILTER (WHERE task_type='DISCOVER' AND status='SUCCEEDED') AS discovered,
              count(*) FILTER (WHERE task_type='PREPARE' AND status='SUCCEEDED') AS prepared,
              count(*) FILTER (WHERE status IN ('NEEDS_ATTENTION','FAILED')) AS attention,
              count(*) FILTER (WHERE status IN ('QUEUED','RUNNING')) AS pending
            FROM application_agent_tasks WHERE user_id=? AND updated_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours'
            """,user);
        return "Last 24 hours • Discovery runs completed " + row.get("discovered") +
            " · Drafts prepared " + row.get("prepared") + " · Pending tasks updated " + row.get("pending") +
            " · Tasks needing attention " + row.get("attention") + ".";
    }

    /** Use frozen tracking snapshots first. A later edited draft must never replace history. */
    static List<Map<String,Object>> materials(JdbcTemplate jdbc, UUID user, String company, boolean pending, boolean historical) {
        return jdbc.queryForList("""
            WITH materials AS (
              SELECT a.id,a.job_id,a.user_id,a.status,a.resume_id,a.resume_version_number,a.applied_at,a.updated_at
                FROM application_tracking a WHERE a.user_id=?
              UNION ALL
              SELECT b.id,b.job_id,b.user_id,b.status,b.resume_id,b.resume_version_number,NULL,b.updated_at
                FROM application_bundles b WHERE b.user_id=? AND b.status IN ('DRAFT','IN_REVIEW','READY')
                  AND NOT EXISTS (SELECT 1 FROM application_tracking a WHERE a.user_id=b.user_id AND a.job_id=b.job_id)
            )
            SELECT m.id,j.title AS job_title,j.company,m.status,m.resume_id,m.resume_version_number,m.applied_at
              FROM materials m JOIN saved_jobs j ON j.id=m.job_id AND j.user_id=m.user_id
              WHERE (?='' OR lower(trim(j.company))=lower(?))
                AND (NOT ? OR (m.applied_at IS NULL AND m.status IN ('DRAFT','IN_REVIEW','READY','SAVED','PREPARING','READY_FOR_REVIEW')))
                AND (NOT ? OR m.applied_at IS NOT NULL)
              ORDER BY m.updated_at DESC LIMIT 50
            """, user, user, company, company, pending, historical);
    }
}
