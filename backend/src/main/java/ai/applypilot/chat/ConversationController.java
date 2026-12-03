package ai.applypilot.chat;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.regex.Pattern;

/** Persistent, owner-scoped chat history with a small deterministic read-only tool registry. */
@RestController
@RequestMapping("/api/conversations")
public class ConversationController {
    private static final Pattern PROFILE = Pattern.compile("\\b(profile|my details|my information)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern RESUMES = Pattern.compile("\\b(resumes?|resume versions?)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern APPLICATIONS = Pattern.compile("\\b(applications?|application history)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern JOBS = Pattern.compile("\\b(saved jobs|my jobs|opportunities)\\b", Pattern.CASE_INSENSITIVE);

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public ConversationController(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.mapper = mapper;
    }

    public record CreateConversation(@Size(max = 160) String title) {}
    public record RenameConversation(@NotBlank @Size(max = 160) String title) {}
    public record SendMessage(@NotBlank @Size(max = 4000) String content) {}
    public record Message(UUID id, String role, String content, OffsetDateTime createdAt) {}
    public record ToolExecution(UUID id, UUID messageId, String toolName, String status, Object result, OffsetDateTime createdAt) {}
    public record Conversation(UUID id, String title, OffsetDateTime createdAt, OffsetDateTime updatedAt) {}
    public record ThreadView(Conversation conversation, List<Message> messages, List<ToolExecution> toolExecutions) {}
    public record SendResult(Message userMessage, Message assistantMessage, List<ToolExecution> toolExecutions) {}

    private UUID owner(Authentication authentication) { return (UUID) authentication.getPrincipal(); }

    @GetMapping
    public List<Conversation> list(Authentication auth) {
        return jdbc.query("SELECT id,title,created_at,updated_at FROM conversations WHERE user_id=? ORDER BY updated_at DESC LIMIT 100",
                (rs, row) -> conversation(rs), owner(auth));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Conversation create(Authentication auth, @Valid @RequestBody(required = false) CreateConversation request) {
        UUID user = owner(auth), id = UUID.randomUUID();
        String title = request == null || request.title() == null || request.title().isBlank() ? "New chat" : request.title().trim();
        jdbc.update("INSERT INTO conversations(id,user_id,title) VALUES(?,?,?)", id, user, title);
        return getConversation(id, user);
    }

    @GetMapping("/{id}")
    public ThreadView get(Authentication auth, @PathVariable UUID id) {
        UUID user = owner(auth);
        Conversation conversation = getConversation(id, user);
        List<Message> messages = jdbc.query("SELECT m.id,m.role,m.content,m.created_at FROM conversation_messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.id=? AND c.user_id=? ORDER BY m.message_index",
                (rs, row) -> message(rs), id, user);
        List<ToolExecution> executions = jdbc.query("SELECT t.id,t.message_id,t.tool_name,t.status,t.result_json,t.created_at FROM conversation_tool_executions t JOIN conversations c ON c.id=t.conversation_id AND c.user_id=t.user_id WHERE t.conversation_id=? AND t.user_id=? ORDER BY t.created_at,t.id",
                (rs, row) -> toolExecution(rs), id, user);
        return new ThreadView(conversation, messages, executions);
    }

    @PatchMapping("/{id}")
    public Conversation rename(Authentication auth, @PathVariable UUID id, @Valid @RequestBody RenameConversation request) {
        UUID user = owner(auth);
        int updated = jdbc.update("UPDATE conversations SET title=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?", request.title().trim(), id, user);
        if (updated == 0) throw notFound();
        return getConversation(id, user);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(Authentication auth, @PathVariable UUID id) {
        if (jdbc.update("DELETE FROM conversations WHERE id=? AND user_id=?", id, owner(auth)) == 0) throw notFound();
    }

    @PostMapping("/{id}/messages")
    @Transactional
    public SendResult send(Authentication auth, @PathVariable UUID id, @Valid @RequestBody SendMessage request) {
        UUID user = owner(auth);
        Conversation conversation = getConversation(id, user);
        UUID userMessageId = UUID.randomUUID();
        jdbc.update("INSERT INTO conversation_messages(id,conversation_id,role,content) VALUES(?,?,'USER',?)", userMessageId, id, request.content().trim());
        if ("New chat".equals(conversation.title())) {
            String title = request.content().trim().replaceAll("\\s+", " ");
            if (title.length() > 80) title = title.substring(0, 77) + "...";
            jdbc.update("UPDATE conversations SET title=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?", title, id, user);
        } else {
            jdbc.update("UPDATE conversations SET updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?", id, user);
        }
        ToolResult result = executeReadTool(user, request.content());
        UUID assistantId = UUID.randomUUID();
        jdbc.update("INSERT INTO conversation_messages(id,conversation_id,role,content) VALUES(?,?,'ASSISTANT',?)", assistantId, id, result.text());
        List<ToolExecution> executions = List.of();
        if (result.toolName() != null) {
            UUID executionId = UUID.randomUUID();
            String json = writeJson(result.data());
            jdbc.update("INSERT INTO conversation_tool_executions(id,conversation_id,user_id,message_id,tool_name,status,result_json) VALUES(?,?,?,?,?,'SUCCEEDED',?)",
                    executionId, id, user, assistantId, result.toolName(), json);
            executions = List.of(new ToolExecution(executionId, assistantId, result.toolName(), "SUCCEEDED", result.data(), OffsetDateTime.now()));
        }
        jdbc.update("UPDATE conversations SET updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?", id, user);
        return new SendResult(getMessage(userMessageId), getMessage(assistantId), executions);
    }

    private ToolResult executeReadTool(UUID user, String content) {
        try {
            if (PROFILE.matcher(content).find()) {
                List<Map<String,Object>> rows = jdbc.queryForList("SELECT full_name,location,graduation_year,preferred_roles,preferred_locations,job_type FROM user_profiles WHERE user_id=?", user);
                Object data = rows.isEmpty() ? Map.of("profile", "No profile details saved yet.") : rows.getFirst();
                return new ToolResult("get_candidate_profile", data, rows.isEmpty() ? "I found no saved profile details yet." : "Here are the profile details saved in your account.");
            }
            if (RESUMES.matcher(content).find()) {
                List<Map<String,Object>> rows = jdbc.queryForList("SELECT id,original_filename AS filename,content_type,size_bytes AS size,created_at FROM resumes WHERE user_id=? ORDER BY created_at DESC LIMIT 50", user);
                return new ToolResult("list_resumes", rows, rows.isEmpty() ? "There are no resumes in your Resume Vault yet." : "I found these resumes in your Resume Vault.");
            }
            if (APPLICATIONS.matcher(content).find()) {
                List<Map<String,Object>> rows = jdbc.queryForList("SELECT a.id,a.status,a.created_at,a.applied_at,j.title AS job_title,j.company,a.resume_id,a.resume_version_number FROM application_tracking a JOIN saved_jobs j ON j.id=a.job_id WHERE a.user_id=? ORDER BY a.updated_at DESC LIMIT 50", user);
                return new ToolResult("list_applications", rows, rows.isEmpty() ? "There are no tracked applications in your account yet." : "Here is your application history.");
            }
            if (JOBS.matcher(content).find()) {
                List<Map<String,Object>> rows = jdbc.queryForList("SELECT id,title,company,location,job_url,status,saved_at FROM saved_jobs WHERE user_id=? ORDER BY saved_at DESC LIMIT 50", user);
                return new ToolResult("list_saved_jobs", rows, rows.isEmpty() ? "There are no saved opportunities in your account yet." : "Here are the opportunities saved in your account.");
            }
            return new ToolResult(null, List.of(), "I can retrieve your saved profile, Resume Vault, saved opportunities, or application history through chat. For job discovery, resume editing, uploads, and application preparation, use the corresponding workspace controls for now. No changes were made.");
        } catch (RuntimeException ex) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "The requested account data is temporarily unavailable.");
        }
    }

    private Conversation getConversation(UUID id, UUID user) {
        Conversation found = jdbc.query("SELECT id,title,created_at,updated_at FROM conversations WHERE id=? AND user_id=?", rs -> rs.next() ? conversation(rs) : null, id, user);
        if (found == null) throw notFound();
        return found;
    }
    private Message getMessage(UUID id) {
        return jdbc.query("SELECT id,role,content,created_at FROM conversation_messages WHERE id=?", rs -> rs.next() ? message(rs) : null, id);
    }
    private Conversation conversation(ResultSet rs) throws SQLException { return new Conversation(rs.getObject("id", UUID.class), rs.getString("title"), rs.getObject("created_at", OffsetDateTime.class), rs.getObject("updated_at", OffsetDateTime.class)); }
    private Message message(ResultSet rs) throws SQLException { return new Message(rs.getObject("id", UUID.class), rs.getString("role"), rs.getString("content"), rs.getObject("created_at", OffsetDateTime.class)); }
    private ToolExecution toolExecution(ResultSet rs) throws SQLException { return new ToolExecution(rs.getObject("id", UUID.class), rs.getObject("message_id", UUID.class), rs.getString("tool_name"), rs.getString("status"), readJson(rs.getString("result_json")), rs.getObject("created_at", OffsetDateTime.class)); }
    private String writeJson(Object data) { try { return mapper.writeValueAsString(data); } catch (Exception ex) { throw new IllegalStateException("Unable to store tool result"); } }
    private Object readJson(String json) { try { return mapper.readValue(json, new TypeReference<Object>() {}); } catch (Exception ex) { return Map.of(); } }
    private ResponseStatusException notFound() { return new ResponseStatusException(HttpStatus.NOT_FOUND, "Conversation not found."); }
    private record ToolResult(String toolName, Object data, String text) {}
}
