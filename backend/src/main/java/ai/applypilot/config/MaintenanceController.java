package ai.applypilot.config;

import ai.applypilot.agent.AgentResourceBudget;
import ai.applypilot.agent.ApplicationAgentService;
import ai.applypilot.ai.LanguageModelProvider;
import ai.applypilot.ai.OllamaLanguageModelProvider;
import ai.applypilot.jobs.PublicJobDiscoveryService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;

/** Owner-scoped operational information. Reports deliberately omit payloads, URLs and errors. */
@RestController
@RequestMapping("/api/system")
public class MaintenanceController {
    private final JdbcTemplate jdbc;
    private final ApplicationAgentService agent;
    private final PublicJobDiscoveryService discovery;
    private final AgentResourceBudget budget;
    private final ObjectProvider<LanguageModelProvider> models;
    private final boolean cloud, postgresDocuments;

    public MaintenanceController(JdbcTemplate jdbc, ApplicationAgentService agent,
            PublicJobDiscoveryService discovery, AgentResourceBudget budget,
            ObjectProvider<LanguageModelProvider> models, @Value("${app.realcloud:false}") boolean realCloud,
            @Value("${app.cardless:false}") boolean cardless, @Value("${app.documents.mode:file}") String documents) {
        this.jdbc=jdbc; this.agent=agent; this.discovery=discovery; this.budget=budget; this.models=models;
        this.cloud=realCloud||cardless; this.postgresDocuments="postgres".equals(documents);
    }
    private UUID owner(Authentication auth) { return (UUID)auth.getPrincipal(); }

    @GetMapping
    @Transactional(readOnly=true)
    public Map<String,Object> status(Authentication auth) {
        UUID user=owner(auth);
        Map<String,Object> result=new LinkedHashMap<>();
        jdbc.queryForObject("SELECT 1",Integer.class);
        result.put("backend","UP"); result.put("database","UP");
        result.put("mode",budget.mode()); result.put("resourcesNormal",budget.resourcesNormal());
        result.put("settings",agent.getSettings(user));
        result.put("tasks",jdbc.queryForList("""
            SELECT task_type AS type,status,count(*) AS count FROM application_agent_tasks
            WHERE user_id=? GROUP BY task_type,status ORDER BY task_type,status
            """,user));
        result.put("lastPrepared",jdbc.queryForObject("""
            SELECT max(completed_at) FROM application_agent_tasks WHERE user_id=? AND task_type='PREPARE' AND status='SUCCEEDED'
            """,java.sql.Timestamp.class,user));
        result.put("lastDiscovery",jdbc.queryForObject("""
            SELECT max(completed_at) FROM application_agent_tasks WHERE user_id=? AND task_type='DISCOVER' AND status='SUCCEEDED'
            """,java.sql.Timestamp.class,user));
        result.put("imports",jdbc.queryForList("""
            SELECT source,status,created_at FROM job_ingestion_logs WHERE user_id=? ORDER BY created_at DESC LIMIT 10
            """,user));
        result.put("lastTick",cloud?jdbc.queryForObject("SELECT max(finished_at) FROM cardless_ticks",java.sql.Timestamp.class):null);
        result.put("publicFeed",cloud?jdbc.queryForList("SELECT source,fetched_at,entry_count FROM cardless_public_feed"):List.of());
        result.put("contacts",jdbc.queryForList("SELECT component,last_seen_at FROM user_component_contacts WHERE user_id=?",user));
        result.put("documentBytes",postgresDocuments?jdbc.queryForObject(
            "SELECT coalesce(sum(octet_length(ciphertext)),0) FROM private_documents WHERE user_id=?",Long.class,user):null);
        result.put("documentLimitBytes",postgresDocuments&&cloud?32L<<20:null);
        var model=models.getIfAvailable();
        String ai=model==null||!model.isConfigured()?"DISABLED":
            model instanceof OllamaLanguageModelProvider ollama?(ollama.isAvailable()?"AVAILABLE":"UNAVAILABLE"):"UNKNOWN";
        result.put("ai",ai);
        result.put("failedTasks",jdbc.queryForList("""
            SELECT id,task_type,status,last_error_code,updated_at FROM application_agent_tasks
            WHERE user_id=? AND status IN ('FAILED','NEEDS_ATTENTION') ORDER BY updated_at DESC LIMIT 20
            """,user));
        return result;
    }

    @PostMapping("/contacts/{component}")
    public Map<String,String> contact(Authentication auth,@PathVariable String component) {
        if (!Set.of("WINDOWS_BRIDGE","CHROME_EXTENSION").contains(component))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Unknown component.");
        jdbc.update("""
            INSERT INTO user_component_contacts(user_id,component) VALUES (?,?)
            ON CONFLICT(user_id,component) DO UPDATE SET last_seen_at=CURRENT_TIMESTAMP
            """,owner(auth),component);
        return Map.of("status","RECORDED");
    }

    @PostMapping("/retry/{id}")
    public Map<String,String> retry(Authentication auth,@PathVariable UUID id) {
        agent.retryPreparation(owner(auth),id);
        return Map.of("status","QUEUED");
    }
    @PostMapping("/refresh-sources")
    public Map<String,Object> refresh(Authentication auth) {
        return Map.of("taskId",agent.queueDiscovery(owner(auth),"maintenance:discover:" + (java.time.Instant.now().getEpochSecond()/900)),"status","QUEUED");
    }
    @PostMapping("/clear-expired-cache")
    public Map<String,Integer> clear(Authentication auth) {
        return Map.of("removed",discovery.clearExpiredCache());
    }

    /** Same sanitized fields as the dashboard, without account identifiers or task payloads. */
    @GetMapping("/diagnostics")
    public Map<String,Object> diagnostics(Authentication auth) {
        var s=status(auth);
        Map<String,Object> report=new LinkedHashMap<>();
        for (String key:List.of("backend","database","mode","resourcesNormal","tasks","lastPrepared",
                "lastDiscovery","lastTick","documentBytes","documentLimitBytes","ai")) report.put(key,s.get(key));
        report.put("componentsReported",((List<?>)s.get("contacts")).size());
        return report;
    }
}
