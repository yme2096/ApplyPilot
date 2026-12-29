package ai.applypilot.agent;

import ai.applypilot.bundles.ApplicationBundleRepository;
import ai.applypilot.bundles.ApplicationBundle;
import ai.applypilot.bundles.BundleService;
import ai.applypilot.jobs.JobIngestionService;
import ai.applypilot.jobs.JobMatchService;
import ai.applypilot.jobs.PublicJobDiscoveryService;
import ai.applypilot.jobs.SavedJob;
import ai.applypilot.jobs.SavedJobRepository;
import ai.applypilot.resume.ResumeService;
import ai.applypilot.resume.TailorRequest;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

@Service
public class ApplicationAgentService {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final PublicJobDiscoveryService discovery;
    private final SavedJobRepository jobs;
    private final JobMatchService matching;
    private final ResumeService resumes;
    private final BundleService bundles;
    private final ApplicationBundleRepository bundleRepo;
    private final AgentResourceBudget resourceBudget;
    private final FixtureBrowserExecutorClient fixtureExecutor;
    private final boolean autopilotGate;
    private final boolean schedulerEnabled;
    private final boolean syntheticOnly;
    private final java.util.concurrent.atomic.AtomicBoolean workerBusy = new java.util.concurrent.atomic.AtomicBoolean();
    @Value("${app.discovery.boards:}")
    private String discoveryBoards = "";
    @org.springframework.beans.factory.annotation.Autowired
    private org.springframework.transaction.PlatformTransactionManager transactionManager;

    public ApplicationAgentService(JdbcTemplate jdbc, ObjectMapper mapper, PublicJobDiscoveryService discovery,
            SavedJobRepository jobs, JobMatchService matching, ResumeService resumes, BundleService bundles,
            ApplicationBundleRepository bundleRepo, AgentResourceBudget resourceBudget,
            FixtureBrowserExecutorClient fixtureExecutor,
            @Value("${app.agent.autopilot.enabled:false}") boolean autopilotGate,
            @Value("${app.agent.scheduler.enabled:true}") boolean schedulerEnabled,
            @Value("${app.agent.synthetic-only:false}") boolean syntheticOnly) {
        this.jdbc=jdbc; this.mapper=mapper; this.discovery=discovery; this.jobs=jobs; this.matching=matching;
        this.resumes=resumes; this.bundles=bundles; this.bundleRepo=bundleRepo; this.autopilotGate=autopilotGate;
        this.resourceBudget=resourceBudget;
        this.fixtureExecutor=fixtureExecutor;
        this.schedulerEnabled=schedulerEnabled;
        this.syntheticOnly=syntheticOnly;
    }

    public record Settings(UUID userId, String mode, boolean enabled, boolean discoveryEnabled,
            boolean autoSubmissionEnabled, int dailyApplicationLimit, String searchQuery,
            List<String> targetRoles, List<String> targetLocations, Integer graduationYear,
            boolean internshipsOnly, int discoveryIntervalMinutes, boolean globalAutopilotEnabled,
            boolean realSubmissionEnabled) {}
    public record SettingsRequest(String mode, Boolean enabled, Boolean discoveryEnabled,
            Boolean autoSubmissionEnabled, Integer dailyApplicationLimit, String searchQuery,
            List<String> targetRoles, List<String> targetLocations, Integer graduationYear,
            Boolean internshipsOnly, Integer discoveryIntervalMinutes) {}
    public record TaskRequest(String idempotencyKey, UUID jobId, UUID resumeId, Integer resumeVersion) {}
    public record MasterResume(UUID resumeId, Integer version) {}

    @Transactional
    public void selectMaster(UUID user, MasterResume master) {
        if (master == null || master.resumeId() == null || master.version() == null)
            throw bad("Choose a parsed master resume version.");
        var version = resumes.versions(user, master.resumeId()).stream()
            .filter(v -> v.version() == master.version()).findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (version.extractedText() == null || version.extractedText().isBlank() ||
            (version.structuredData() != null && Boolean.TRUE.equals(version.structuredData().get("tailored"))))
            throw bad("Choose an original parsed resume version.");
        jdbc.update("""
            INSERT INTO agent_master_resume(user_id,resume_id,resume_version) VALUES (?,?,?)
            ON CONFLICT(user_id) DO UPDATE SET resume_id=excluded.resume_id,
              resume_version=excluded.resume_version,updated_at=now()
            """,user,master.resumeId(),master.version());
    }

    @Transactional(readOnly=true)
    public Optional<MasterResume> master(UUID user) {
        return jdbc.query("SELECT resume_id,resume_version FROM agent_master_resume WHERE user_id=?",
            rs -> rs.next() ? Optional.of(new MasterResume(rs.getObject(1,UUID.class),rs.getInt(2))) : Optional.empty(),user);
    }
    public record FixtureExecutionRequest(String idempotencyKey, UUID bundleId, String fixtureKind, String scenario) {}

    public Settings getSettings(UUID user) {
        var rows=jdbc.query("""
            SELECT mode,enabled,discovery_enabled,auto_submission_enabled,daily_application_limit,search_query,
                   target_roles::text,target_locations::text,graduation_year,internships_only,discovery_interval_minutes
            FROM application_agent_settings WHERE user_id=?
            """,(rs,n)->new Settings(user,rs.getString(1),rs.getBoolean(2),rs.getBoolean(3),rs.getBoolean(4),
                rs.getInt(5),rs.getString(6),parseList(rs.getString(7)),parseList(rs.getString(8)),
                rs.getObject(9,Integer.class),rs.getBoolean(10),rs.getInt(11),autopilotGate,false),user);
        return rows.isEmpty()
            ? new Settings(user,"MANUAL",false,false,false,0,"java internship",
                List.of("java developer intern","software engineer","backend engineer","full-stack engineer"),List.of(),null,true,720,autopilotGate,false)
            : rows.getFirst();
    }

    @Transactional
    public Settings saveSettings(UUID user, SettingsRequest request) {
        if(request==null)throw bad("Settings are required.");
        Settings old=getSettings(user);
        String mode=request.mode()==null?old.mode():request.mode().trim().toUpperCase(Locale.ROOT);
        boolean enabled=request.enabled()==null?old.enabled():request.enabled();
        boolean discoveryEnabled=request.discoveryEnabled()==null?old.discoveryEnabled():request.discoveryEnabled();
        boolean submissions=request.autoSubmissionEnabled()==null?old.autoSubmissionEnabled():request.autoSubmissionEnabled();
        int limit=request.dailyApplicationLimit()==null?old.dailyApplicationLimit():request.dailyApplicationLimit();
        String query=request.searchQuery()==null?old.searchQuery():request.searchQuery().trim();
        List<String> roles=request.targetRoles()==null?old.targetRoles():cleanList(request.targetRoles());
        List<String> locations=request.targetLocations()==null?old.targetLocations():cleanList(request.targetLocations());
        Integer year=request.graduationYear()==null?old.graduationYear():request.graduationYear();
        boolean internship=request.internshipsOnly()==null?old.internshipsOnly():request.internshipsOnly();
        int interval=request.discoveryIntervalMinutes()==null?old.discoveryIntervalMinutes():request.discoveryIntervalMinutes();
        if(!ApplicationAgentPolicy.MODES.contains(mode))throw bad("Unknown application mode.");
        if(!ApplicationAgentPolicy.validDailyLimit(limit))throw bad("Daily application limit must be between 0 and 20.");
        if(query.length()<2||query.length()>200)throw bad("Search query must be 2 to 200 characters.");
        if(year!=null&&(year<1950||year>2100))throw bad("Graduation year is outside the supported range.");
        if(interval<60||interval>1440)throw bad("Discovery interval must be 60 to 1440 minutes.");
        if((enabled||discoveryEnabled||submissions)&&!mode.equals("AUTOPILOT"))throw bad("Automation settings require AUTOPILOT mode.");
        if(enabled&&!autopilotGate)throw new ResponseStatusException(HttpStatus.CONFLICT,"Autopilot is disabled until local safety and overnight tests pass.");
        if(submissions)throw new ResponseStatusException(HttpStatus.CONFLICT,"Automatic submission is unavailable; employer submission remains candidate-controlled.");
        try{
            jdbc.update("""
              INSERT INTO application_agent_settings(user_id,mode,enabled,discovery_enabled,auto_submission_enabled,
                daily_application_limit,search_query,target_roles,target_locations,graduation_year,internships_only,
                discovery_interval_minutes,updated_at)
              VALUES(?,?,?,?,?,?,?,?::jsonb,?::jsonb,?,?,?,CURRENT_TIMESTAMP)
              ON CONFLICT(user_id) DO UPDATE SET mode=EXCLUDED.mode,enabled=EXCLUDED.enabled,
                discovery_enabled=EXCLUDED.discovery_enabled,auto_submission_enabled=EXCLUDED.auto_submission_enabled,
                daily_application_limit=EXCLUDED.daily_application_limit,search_query=EXCLUDED.search_query,
                target_roles=EXCLUDED.target_roles,target_locations=EXCLUDED.target_locations,
                graduation_year=EXCLUDED.graduation_year,internships_only=EXCLUDED.internships_only,
                discovery_interval_minutes=EXCLUDED.discovery_interval_minutes,updated_at=CURRENT_TIMESTAMP
              """,user,mode,enabled,discoveryEnabled,submissions,limit,query,write(roles),write(locations),year,internship,interval);
        }catch(ResponseStatusException ex){throw ex;}catch(Exception ex){throw bad("Settings could not be saved.");}
        return getSettings(user);
    }

    @Transactional
    public UUID queueDiscovery(UUID user,String suppliedKey) {
        Settings s=getSettings(user);
        String key=validKey(suppliedKey,"discover:"+LocalDate.now()+":"+hash(s.searchQuery()));
        return enqueue(user,"DISCOVER",key,Map.of("query",s.searchQuery()));
    }

    @Transactional
    public UUID queuePreparation(UUID user,TaskRequest request) {
        if(request==null||request.jobId()==null||request.resumeId()==null||request.resumeVersion()==null)
            throw bad("Choose a job and exact resume version.");
        String key=validKey(request.idempotencyKey(),"prepare:"+request.jobId()+":"+request.resumeId()+":"+request.resumeVersion());
        return enqueue(user,"PREPARE",key,Map.of("jobId",request.jobId().toString(),"resumeId",request.resumeId().toString(),"resumeVersion",request.resumeVersion()));
    }

    @Transactional
    public UUID queueFixtureExecution(UUID user, FixtureExecutionRequest request) {
        if (!fixtureExecutor.enabled()) throw new ResponseStatusException(HttpStatus.CONFLICT,"Controlled fixture execution is disabled.");
        if (request==null||request.bundleId()==null) throw bad("Choose an approved preparation bundle.");
        String kind=Objects.toString(request.fixtureKind(),"").toLowerCase(Locale.ROOT);
        if (!Set.of("greenhouse","lever").contains(kind)) throw bad("Choose a supported local fixture.");
        String scenario=Objects.toString(request.scenario(),"STANDARD").trim().toUpperCase(Locale.ROOT);
        if (!Set.of("STANDARD","LEGAL_REVIEW","AMBIGUOUS_COMMIT","CRASH_BEFORE_SUBMIT").contains(scenario)) throw bad("Unknown local fixture scenario.");
        Map<String,Object> profile=syntheticProfile(user);
        ApplicationBundle bundle=bundleRepo.findByIdAndUserId(request.bundleId(),user)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Application bundle not found."));
        if (!"READY".equals(bundle.getStatus())||bundle.getResumeId()==null||bundle.getResumeVersionNumber()==null)
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Only a READY bundle with an exact approved resume version can enter the controlled fixture.");
        if (!bundle.isCertificationsApproved()) throw new ResponseStatusException(HttpStatus.CONFLICT,"Approve the certification snapshot before fixture execution.");
        String key=validKey(request.idempotencyKey(),"fixture:"+bundle.getId()+":"+kind+":"+scenario);
        return enqueueFixture(user,key,Map.of("bundleId",bundle.getId().toString(),"fixtureKind",kind,"scenario",scenario));
    }

    private UUID enqueueFixture(UUID user,String key,Map<String,Object> payload) {
        UUID id=UUID.randomUUID();
        var inserted=jdbc.query("""
            INSERT INTO application_agent_tasks(id,user_id,task_type,status,idempotency_key,payload,max_attempts)
            VALUES(?,?,'EXECUTE_FIXTURE','QUEUED',?,?::jsonb,3) ON CONFLICT DO NOTHING RETURNING id
            """,(rs,n)->rs.getObject(1,UUID.class),id,user,key,write(payload));
        if(!inserted.isEmpty()){
            activity(user,id,"TASK_QUEUED","EXECUTE_FIXTURE","A synthetic local fixture task was queued; employer websites cannot be used.");
            return inserted.getFirst();
        }
        var existing=jdbc.query("""
            SELECT id FROM application_agent_tasks WHERE user_id=? AND task_type='EXECUTE_FIXTURE'
              AND (idempotency_key=? OR payload->>'bundleId'=?) ORDER BY created_at LIMIT 1
            """,(rs,n)->rs.getObject(1,UUID.class),user,key,String.valueOf(payload.get("bundleId")));
        if(existing.isEmpty())throw new ResponseStatusException(HttpStatus.CONFLICT,"Fixture task conflicts with an existing task and could not be recovered.");
        return existing.getFirst();
    }

    private UUID enqueue(UUID user,String type,String key,Map<String,Object> payload) {
        UUID id=UUID.randomUUID();
        var inserted=jdbc.query("""
            INSERT INTO application_agent_tasks(id,user_id,task_type,status,idempotency_key,payload,max_attempts)
            VALUES(?,?,?,'QUEUED',?,?::jsonb,3)
            ON CONFLICT(user_id,task_type,idempotency_key) DO NOTHING
            RETURNING id
            """,(rs,n)->rs.getObject(1,UUID.class),id,user,type,key,write(payload));
        if(inserted.isEmpty())
            return jdbc.queryForObject("SELECT id FROM application_agent_tasks WHERE user_id=? AND task_type=? AND idempotency_key=?",UUID.class,user,type,key);
        activity(user,id,"TASK_QUEUED",type,"A local discovery or preparation task was queued.");
        return id;
    }

    /** Retry only failed preparation owned by this candidate. Never retry browser execution. */
    @Transactional
    public void retryPreparation(UUID user, UUID taskId) {
        int changed=jdbc.update("""
            UPDATE application_agent_tasks SET status='QUEUED',attempt_count=0,
              available_at=CURRENT_TIMESTAMP,lease_until=NULL,last_error_code=NULL,
              completed_at=NULL,updated_at=CURRENT_TIMESTAMP
            WHERE id=? AND user_id=? AND task_type='PREPARE' AND status='FAILED'
              AND NOT cancel_requested
            """,taskId,user);
        if(changed!=1) throw new ResponseStatusException(HttpStatus.CONFLICT,
            "Only your failed preparation tasks can be retried.");
        activity(user,taskId,"RETRY_REQUESTED","USER_RETRY","Preparation was queued for another attempt.");
    }

    @Transactional
    public void pause(UUID user) {
        jdbc.update("""
            INSERT INTO application_agent_settings(user_id,paused,updated_at) VALUES(?,TRUE,CURRENT_TIMESTAMP)
            ON CONFLICT(user_id) DO UPDATE SET enabled=FALSE,paused=TRUE,updated_at=CURRENT_TIMESTAMP
            """,user);
        activity(user,null,"PAUSED","USER_PAUSED","Background application work was paused.");
    }
    @Transactional
    public void startOrResume(UUID user) {
        Settings settings=getSettings(user);
        if(!"AUTOPILOT".equals(settings.mode()))throw bad("Select AUTOPILOT mode before starting background tasks.");
        if(!ApplicationAgentPolicy.mayRunAutopilot(settings.mode(),true,autopilotGate))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Autopilot is disabled until local safety and overnight tests pass.");
        jdbc.update("UPDATE application_agent_settings SET enabled=TRUE,paused=FALSE,updated_at=CURRENT_TIMESTAMP WHERE user_id=?",user);
        activity(user,null,"RESUMED","AUTOPILOT_ENABLED","Background discovery and preparation may run; employer submission remains disabled.");
    }
    @Transactional
    public void resume(UUID user) {
        jdbc.update("""
            INSERT INTO application_agent_settings(user_id,paused,updated_at) VALUES(?,FALSE,CURRENT_TIMESTAMP)
            ON CONFLICT(user_id) DO UPDATE SET paused=FALSE,updated_at=CURRENT_TIMESTAMP
            """,user);
        if("AUTOPILOT".equals(getSettings(user).mode())) { startOrResume(user); return; }
        activity(user,null,"RESUMED","MANUAL_QUEUE_RESUMED","Manually queued discovery and preparation work may continue.");
    }
    @Transactional
    public void stop(UUID user) {
        jdbc.update("""
            INSERT INTO application_agent_settings(user_id,enabled,discovery_enabled,paused,updated_at)
            VALUES(?,FALSE,FALSE,TRUE,CURRENT_TIMESTAMP)
            ON CONFLICT(user_id) DO UPDATE SET enabled=FALSE,discovery_enabled=FALSE,paused=TRUE,updated_at=CURRENT_TIMESTAMP
            """,user);
        jdbc.update("UPDATE application_agent_tasks SET status='CANCELLED',updated_at=CURRENT_TIMESTAMP,completed_at=CURRENT_TIMESTAMP WHERE user_id=? AND status='QUEUED'",user);
        jdbc.update("UPDATE application_agent_tasks SET status='NEEDS_ATTENTION',cancel_requested=TRUE,lease_until=NULL,last_error_code='STOP_REQUESTED_DURING_EXECUTION',updated_at=CURRENT_TIMESTAMP,completed_at=CURRENT_TIMESTAMP WHERE user_id=? AND task_type='EXECUTE_FIXTURE' AND status='RUNNING'",user);
        activity(user,null,"EMERGENCY_STOP","STOPPED","Queued work was cancelled; no employer submission is performed.");
    }
    @Transactional(readOnly=true)
    public Map<String,Object> runtimeStatus(UUID user) {
        var settings=getSettings(user);
        boolean paused=Boolean.TRUE.equals(jdbc.query("SELECT paused FROM application_agent_settings WHERE user_id=?",
            rs->rs.next() && rs.getBoolean(1),user));
        var counts=jdbc.queryForMap("""
            SELECT count(*) FILTER (WHERE status='RUNNING' AND lease_until>CURRENT_TIMESTAMP) AS active,
              count(*) FILTER (WHERE status='RUNNING' AND (lease_until IS NULL OR lease_until<=CURRENT_TIMESTAMP)) AS expired,
              count(*) FILTER (WHERE status='QUEUED') AS queued,
              count(*) FILTER (WHERE status='SUCCEEDED' AND completed_at>=date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AS completed_today,
              count(*) FILTER (WHERE status='FAILED' AND completed_at>=date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AS failed_today,
              count(*) FILTER (WHERE status='NEEDS_ATTENTION' AND completed_at>=date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AS attention_today
            FROM application_agent_tasks WHERE user_id=?
            """,user);
        var recent=jdbc.queryForList("""
            SELECT task_type,status,updated_at,completed_at,last_error_code
            FROM application_agent_tasks WHERE user_id=? ORDER BY updated_at DESC LIMIT 1
            """,user);
        String state=paused?"Paused":settings.enabled() && settings.globalAutopilotEnabled()?"Enabled":"Background automation off";
        return Map.of("state",state,"counts",counts,"lastTask",recent);
    }

    @Transactional(readOnly=true)
    public List<Map<String,Object>> listTasks(UUID user,int limit){
        return jdbc.queryForList("SELECT id,task_type,status,idempotency_key,result,attempt_count,max_attempts,last_error_code,created_at,updated_at,completed_at,lease_until FROM application_agent_tasks WHERE user_id=? ORDER BY created_at DESC LIMIT ?",user,Math.max(1,Math.min(limit,100)));
    }
    @Transactional(readOnly=true)
    public List<Map<String,Object>> listActivity(UUID user,int limit){
        return jdbc.queryForList("SELECT id,task_id,event_type,result_code,safe_summary,created_at FROM application_agent_activity WHERE user_id=? ORDER BY created_at DESC LIMIT ?",user,Math.max(1,Math.min(limit,100)));
    }

    @Scheduled(fixedDelayString="${app.agent.scheduler.discovery-poll-ms:30000}",initialDelayString="${app.agent.scheduler.initial-delay-ms:15000}")
    @Transactional
    public void enqueueScheduledDiscovery(){
        if(!schedulerEnabled||!autopilotGate||!resourceBudget.canScheduleDiscovery())return;
        var rows=jdbc.queryForList("""
          SELECT user_id,search_query,discovery_interval_minutes FROM application_agent_settings
          WHERE mode='AUTOPILOT' AND enabled=TRUE AND paused=FALSE AND discovery_enabled=TRUE
            AND (?=FALSE OR EXISTS(SELECT 1 FROM users u WHERE u.id=application_agent_settings.user_id AND lower(u.email) LIKE '%@example.test'))
            AND (next_discovery_at IS NULL OR next_discovery_at<=CURRENT_TIMESTAMP)
          ORDER BY next_discovery_at NULLS FIRST LIMIT 10 FOR UPDATE SKIP LOCKED
          """,syntheticOnly);
        for(var row:rows){
            UUID user=(UUID)row.get("user_id");String query=Objects.toString(row.get("search_query"),"java internship");
            int interval=((Number)row.get("discovery_interval_minutes")).intValue();
            long bucket=Instant.now().getEpochSecond()/(Math.max(60,interval)*60L);
            enqueue(user,"DISCOVER","scheduled:"+bucket+":"+hash(query),Map.of("query",query));
            jdbc.update("UPDATE application_agent_settings SET next_discovery_at=CURRENT_TIMESTAMP + (? * INTERVAL '1 minute'),updated_at=CURRENT_TIMESTAMP WHERE user_id=?",interval,user);
        }
    }

    @Scheduled(fixedDelayString="${app.agent.scheduler.worker-poll-ms:5000}",initialDelayString="${app.agent.scheduler.initial-delay-ms:15000}")
    public void processOneQueuedTask(){
        processNext(false);
    }

    public boolean processScheduledPreparation(){
        return processNext(true);
    }

    /** A worker can be between claiming DISCOVER and inserting its PREPARE tasks. */
    public boolean scheduledWorkPending() {
        if (!schedulerEnabled) return false;
        return Boolean.TRUE.equals(jdbc.queryForObject("""
            SELECT EXISTS (
              SELECT 1 FROM application_agent_tasks t
              JOIN application_agent_settings s ON s.user_id=t.user_id
              WHERE s.enabled AND NOT s.paused AND s.mode='AUTOPILOT'
                AND t.task_type IN ('DISCOVER','PREPARE') AND NOT t.cancel_requested
                AND (t.status='RUNNING' OR
                  (t.status='QUEUED' AND available_at<=CURRENT_TIMESTAMP + INTERVAL '30 seconds'))
                AND (?=FALSE OR EXISTS(SELECT 1 FROM users u WHERE u.id=t.user_id AND lower(u.email) LIKE '%@example.test'))
            )
            """,Boolean.class,syntheticOnly));
    }

    /** A crashed final attempt must surface for review instead of remaining RUNNING forever. */
    public void recoverExpiredAttempts() {
        jdbc.update("""
            UPDATE application_agent_tasks t SET status='NEEDS_ATTENTION',lease_until=NULL,
              last_error_code='ATTEMPTS_EXHAUSTED',updated_at=CURRENT_TIMESTAMP,completed_at=CURRENT_TIMESTAMP
            WHERE status='RUNNING' AND lease_until<CURRENT_TIMESTAMP AND attempt_count>=max_attempts
              AND task_type IN ('DISCOVER','PREPARE') AND NOT cancel_requested
              AND (?=FALSE OR EXISTS(SELECT 1 FROM users u WHERE u.id=t.user_id AND lower(u.email) LIKE '%@example.test'))
            """,syntheticOnly);
    }

    private boolean processNext(boolean preparationOnly){
        return processNext(preparationOnly,null);
    }

    /** Process at most one preparation owned by the requesting candidate. */
    public boolean processOwnPreparation(UUID user) {
        return processNext(true,Objects.requireNonNull(user));
    }

    private boolean processNext(boolean preparationOnly,UUID owner){
        // The hosted tick, Spring poller and manual request share one small worker.
        if (!workerBusy.compareAndSet(false,true)) return false;
        try { return processClaimedWork(preparationOnly,owner); }
        finally { workerBusy.set(false); }
    }

    private boolean processClaimedWork(boolean preparationOnly,UUID owner){
        if(!schedulerEnabled||!resourceBudget.resourcesNormal()||!resourceBudget.canStartBackgroundTask())return false;
        Task task;
        if(preparationOnly) task=claim("PREPARATION_ONLY",owner);
        else try{task=claim(resourceBudget.mode());}catch(Exception ignored){return false;}
        if(task==null)return false;
        resourceBudget.markTaskStarted();
        try{if("DISCOVER".equals(task.type()))processDiscovery(task);else if("PREPARE".equals(task.type()))processPreparation(task);else if("EXECUTE_FIXTURE".equals(task.type()))processFixtureExecution(task);else fail(task,"UNSUPPORTED_TASK",false);}
        catch(FixtureBrowserExecutorClient.ExecutorException ex){
            if(task.attempts()<3)fail(task,ex.code(),true);
            else needsAttention(task,"AMBIGUOUS_FIXTURE_RESULT",Map.of("reason","The local fixture result could not be verified after bounded retries.","lastErrorCode",ex.code()));
        }
        catch(ResponseStatusException ex){
            boolean transientFailure=ex.getStatusCode().is5xxServerError();
            fail(task,transientFailure?"DEPENDENCY_UNAVAILABLE":"REQUEST_REJECTED",transientFailure&&task.attempts()<3);
        }
        catch(Exception ex){fail(task,"TASK_FAILED",task.attempts()<3);}
        return true;
    }

    private Task claim(String runtimeMode){ return claim(runtimeMode,null); }

    private Task claim(String runtimeMode,UUID owner){
        var rows=jdbc.query("""
          UPDATE application_agent_tasks SET status='RUNNING',attempt_count=attempt_count+1,
            lease_until=CURRENT_TIMESTAMP + INTERVAL '5 minutes',updated_at=CURRENT_TIMESTAMP
          WHERE id=(SELECT id FROM application_agent_tasks WHERE
            ((status='QUEUED' AND available_at<=CURRENT_TIMESTAMP) OR
            (status='RUNNING' AND lease_until<CURRENT_TIMESTAMP AND attempt_count<max_attempts))
            AND cancel_requested=FALSE
            AND (?::uuid IS NULL OR (user_id=?::uuid AND task_type='PREPARE'))
            AND NOT EXISTS(SELECT 1 FROM application_agent_settings s WHERE s.user_id=application_agent_tasks.user_id
                AND (s.paused OR (s.mode='AUTOPILOT' AND NOT s.enabled)))
            AND (task_type<>'EXECUTE_FIXTURE' OR ?='OVERNIGHT')
            AND (?=FALSE OR EXISTS(SELECT 1 FROM users u WHERE u.id=application_agent_tasks.user_id AND lower(u.email) LIKE '%@example.test'))
            ORDER BY available_at,created_at FOR UPDATE SKIP LOCKED LIMIT 1)
          RETURNING id,user_id,task_type,payload::text,attempt_count
          """,(rs,n)->new Task(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getString(3),rs.getString(4),rs.getInt(5)),owner,owner,runtimeMode,syntheticOnly);
        return rows.isEmpty()?null:rows.getFirst();
    }
    private record Task(UUID id,UUID userId,String type,String payload,int attempts){}

    private void processDiscovery(Task task)throws Exception{
        if(isStopped(task.userId())){cancel(task);return;}
        Map<String,Object> p=mapper.readValue(task.payload(),new TypeReference<>(){});
        Settings preferences=getSettings(task.userId());
        String query=Objects.toString(p.get("query"),"");
        List<PublicJobDiscoveryService.SearchResult> results=new ArrayList<>();
        if (discoveryBoards.isBlank()) results.add(discovery.search(query));
        else {
            // Broad public-board retrieval is filtered against the candidate's role,
            // location and internship preferences below. No candidate data leaves the app.
            String boardQuery=preferences.internshipsOnly()?"intern":query;
            for (String board : discoveryBoards.split(",")) {
                if (results.size() >= 8) break;
                try { results.add(discovery.search(boardQuery, board.trim(), job -> matchesPreferences(preferences,job))); }
                catch (ResponseStatusException unavailable) { /* Other public boards may still be available. */ }
            }
            if (results.isEmpty()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Public boards unavailable.");
        }
        int imported=0,duplicates=0,skipped=0;List<String> ids=new ArrayList<>();
        int retrieved=0;
        Set<String> activePostings=new HashSet<>();
        long autoSaved=jobs.countByUserIdAndStatusAndSourceStartingWith(task.userId(),"saved","Agent discovery: ");
        for (var result:results) for(var publicJob:result.jobs()){
            retrieved++;
            if(result.stale() || publicJob.expired()){skipped++;continue;}
            if(isStopped(task.userId())){cancel(task);return;}
            if(publicJob.applicationUrl()==null||!publicJob.applicationUrl().startsWith("https://")||publicJob.title()==null||publicJob.title().isBlank()){skipped++;continue;}
            if(!matchesPreferences(preferences,publicJob)){skipped++;continue;}
            activePostings.add(publicJob.applicationUrl());
            if(jobs.findByUserIdAndJobUrl(task.userId(),publicJob.applicationUrl()).isPresent()){duplicates++;continue;}
            if(imported>=25 || autoSaved+imported>=250){skipped++;continue;}
            var job=new SavedJob(task.userId(),publicJob.title(),publicJob.company(),publicJob.location(),publicJob.applicationUrl(),publicJob.description(),"Agent discovery: "+result.source());
            job.setDeadlineAt(publicJob.deadlineAt());
            job.setRawData(Map.of("sourceUrl",publicJob.sourceUrl(),"retrievedAt",result.retrievedAt().toString(),"stale",result.stale(),"tags",publicJob.tags()));
            var skills=JobIngestionService.extractSkills(publicJob.description());
            job.setRequiredSkills(skills.getOrDefault("required",List.of()));job.setPreferredSkills(skills.getOrDefault("preferred",List.of()));
            if(publicJob.postedAt()!=null&&!publicJob.postedAt().isBlank())try{job.setPostedAt(Instant.parse(publicJob.postedAt()));}catch(Exception ignored){}
            var match=matching.calculateMatch(task.userId(),job);
            if ("NOT_ELIGIBLE".equals(match.eligibilityStatus())) {skipped++;continue;}
            job.setMatchScore(match.score());
            try{
                SavedJob saved=jobs.save(job);ids.add(saved.getId().toString());imported++;
                if ("ELIGIBLE".equals(match.eligibilityStatus())) {
                    String body="Review " + saved.getTitle() + " · " + saved.getId();
                    jdbc.update("""
                        INSERT INTO in_app_notifications(user_id,kind,title,body)
                        SELECT ?,'NEW_JOB','Eligible opportunity found',?
                        WHERE COALESCE((SELECT status_changes FROM user_notification_preferences WHERE user_id=?),TRUE)
                          AND NOT EXISTS(SELECT 1 FROM in_app_notifications WHERE user_id=? AND kind='NEW_JOB' AND body=?)
                        """,task.userId(),body,task.userId(),task.userId(),body);
                }
            }catch(org.springframework.dao.DataIntegrityViolationException race){
                if(jobs.findByUserIdAndJobUrl(task.userId(),publicJob.applicationUrl()).isEmpty())throw race;
                duplicates++;
            }
        }
        enqueueEligiblePreparations(task.userId(),activePostings);
        complete(task,Map.of("retrieved",retrieved,"imported",imported,"duplicates",duplicates,"skipped",skipped,
            "jobIds",ids,"sources",results.stream().map(PublicJobDiscoveryService.SearchResult::sourceUrl).toList(),
            "stale",results.stream().anyMatch(PublicJobDiscoveryService.SearchResult::stale),
            "savedLimitReached",autoSaved+imported>=250));
    }

    /** Queue only confirmed eligible jobs for an opted-in account with an explicitly chosen master. */
    private void enqueueEligiblePreparations(UUID user, Set<String> activePostings) {
        new org.springframework.transaction.support.TransactionTemplate(transactionManager)
            .executeWithoutResult(status -> enqueueEligibleInTransaction(user,activePostings));
    }

    /** Candidate-confirmed bulk preparation uses the same limits and eligibility gates as scheduling. */
    @Transactional
    public int prepareEligibleForReview(UUID user) {
        Settings settings=getSettings(user);
        if (isStopped(user) || master(user).isEmpty())
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Select a master resume and resume the queue if it is stopped first.");
        return enqueueEligibleInTransaction(user,null,true);
    }

    private int enqueueEligibleInTransaction(UUID user, Set<String> activePostings) {
        return enqueueEligibleInTransaction(user, activePostings, false);
    }

    private int enqueueEligibleInTransaction(UUID user, Set<String> activePostings, boolean candidateConfirmed) {
        Settings settings = getSettings(user);
        if (isStopped(user) || (!candidateConfirmed && (!autopilotGate || !"AUTOPILOT".equals(settings.mode()) ||
                !settings.enabled() || settings.dailyApplicationLimit() <= 0))) return 0;
        int limit = candidateConfirmed ? Math.max(1, Math.min(20, settings.dailyApplicationLimit() > 0 ? settings.dailyApplicationLimit() : 5))
                : settings.dailyApplicationLimit();
        var selected = master(user);
        if (selected.isEmpty()) return 0;
        var source = selected.get();
        // Serialize automatic queue creation for this candidate across workers.
        jdbc.queryForList("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", user.toString());
        {
            int used = Optional.ofNullable(jdbc.queryForObject("""
                SELECT count(*) FROM application_agent_tasks WHERE user_id=? AND task_type='PREPARE'
                AND idempotency_key LIKE 'auto:%' AND created_at >= date_trunc('day',now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'
                """, Integer.class,user)).orElse(0);
            int queued=0;
            for (var job : jobs.findPreparationCandidates(user)) {
                if (used >= limit || isStopped(user)) break;
                if (activePostings!=null && Objects.toString(job.getSource(),"").startsWith("Agent discovery: ") &&
                        !activePostings.contains(job.getJobUrl())) continue;
                List<String> tags = job.getRawData().get("tags") instanceof List<?> values ?
                        values.stream().filter(String.class::isInstance).map(String.class::cast).toList() : List.of();
                if (!matchesPreferences(settings, new PublicJobDiscoveryService.PublicJob(
                        job.getTitle(), Objects.toString(job.getCompany(),""), job.getLocation(),
                        job.getDescription(), "", tags, job.getJobUrl(), "",job.getDeadlineAt()))) continue;
                if (bundleRepo.findFirstByUserIdAndJobIdOrderByCreatedAtDesc(user,job.getId()).isPresent()) continue;
                String key = "auto:" + job.getId();
                if (Boolean.TRUE.equals(jdbc.queryForObject("""
                    SELECT EXISTS(SELECT 1 FROM application_agent_tasks WHERE user_id=? AND task_type='PREPARE' AND idempotency_key=?)
                    """,Boolean.class,user,key))) continue;
                if (!"ELIGIBLE".equals(matching.calculateMatch(user,job).eligibilityStatus())) continue;
                enqueue(user,"PREPARE",key,Map.of("jobId",job.getId().toString(),"resumeId",source.resumeId().toString(),"resumeVersion",source.version()));
                used++; queued++;
            }
            return queued;
        }
    }

    static boolean matchesPreferences(Settings settings, PublicJobDiscoveryService.PublicJob job) {
        String title=Objects.toString(job.title(),"").toLowerCase(Locale.ROOT);
        String description=Objects.toString(job.description(),"").toLowerCase(Locale.ROOT);
        String location=Objects.toString(job.location(),"").toLowerCase(Locale.ROOT);
        if(job.expired() || JobMatchService.excludesGraduationYear(title,description,settings.graduationYear()))return false;
        String combined=title+" "+String.join(" ",job.tags())+" "+description;
        if(!settings.targetRoles().isEmpty()&&settings.targetRoles().stream()
                .noneMatch(role -> roleMatches(role,combined)))return false;
        if(!settings.targetLocations().isEmpty()&&settings.targetLocations().stream()
                .noneMatch(v->PublicJobDiscoveryService.locationMatches(location,v)))return false;
        return !settings.internshipsOnly()||PublicJobDiscoveryService.internship(job);
    }

    private static boolean roleMatches(String role,String text) {
        Set<String> requested=roleTokens(role);
        return !requested.isEmpty() && roleTokens(text).containsAll(requested);
    }

    private static Set<String> roleTokens(String text) {
        Set<String> tokens=new HashSet<>();
        for (String word:Objects.toString(text,"").toLowerCase(Locale.ROOT)
                .replaceAll("\\bback[ -]end\\b","backend").replaceAll("\\bfullstack\\b","full stack")
                .replaceAll("\\b(?:sde|swe)\\b","software engineer").split("[^a-z0-9]+")) {
            String normalized=switch(word) {
                case "engineering", "engineers" -> "engineer";
                case "development", "developers" -> "developer";
                case "internship", "internships", "interns" -> "intern";
                default -> word;
            };
            if (!normalized.isBlank()) tokens.add(normalized);
        }
        return tokens;
    }

    private void processPreparation(Task task)throws Exception{
        Map<String,Object> p=mapper.readValue(task.payload(),new TypeReference<>(){});
        UUID jobId=UUID.fromString(String.valueOf(p.get("jobId")));UUID resumeId=UUID.fromString(String.valueOf(p.get("resumeId")));
        int sourceVersion=((Number)p.get("resumeVersion")).intValue();
        var job=jobs.findByIdAndUserId(jobId,task.userId()).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Job not found."));
        var prior=bundleRepo.findFirstByUserIdAndJobIdOrderByCreatedAtDesc(task.userId(),jobId);
        if(prior.isPresent()){complete(task,Map.of("bundleId",prior.get().getId().toString(),"duplicatePrevented",true));return;}
        var eligibility=matching.calculateMatch(task.userId(),job);
        if(!"ELIGIBLE".equals(eligibility.eligibilityStatus())){
            needsAttention(task,"ELIGIBILITY_NOT_CONFIRMED",Map.of("eligibility",eligibility.eligibilityStatus(),"reasons",eligibility.eligibilityReasons()));return;
        }
        if(isStopped(task.userId())){cancel(task);return;}
        var tailored=resumes.tailor(task.userId(),resumeId,sourceVersion,new TailorRequest(job.getDescription(),job.getTitle()));
        if(isStopped(task.userId())){cancel(task);return;}
        var pdf=resumes.export(task.userId(),resumeId,tailored.version(),"pdf");
        var downloaded=resumes.downloadVersion(task.userId(),resumeId,pdf.version());
        String actualHash=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(downloaded.bytes()));
        if (!"pdf".equalsIgnoreCase(downloaded.extension()) || !actualHash.equalsIgnoreCase(pdf.sha256()))
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"Generated PDF failed integrity verification.");
        List<Map<String,Object>> answers=new ArrayList<>();
        for (var row : jdbc.queryForList("""
            SELECT question,answer,category,evidence::text AS evidence FROM candidate_answers
            WHERE user_id=? AND lower(category)='general' ORDER BY updated_at DESC LIMIT 20
            """,task.userId())) {
            String question=Objects.toString(row.get("question"),"");
            // Legal declarations and eligibility attestations always require individual review.
            if (question.toLowerCase(Locale.ROOT).matches("(?s).*(consent|authorize|authorise|legal|sponsor|visa|work authorization|work authorisation|certify|agree|disability|gender|veteran|salary|compensation).*")) continue;
            try {
                var evidence=mapper.readValue(Objects.toString(row.get("evidence"),"[]"),
                    new TypeReference<List<ai.applypilot.jobs.AnswerLibraryController.EvidenceRef>>(){});
                var excerpts=ai.applypilot.jobs.CandidateEvidence.validate(jdbc,task.userId(),evidence);
                String answer=Objects.toString(row.get("answer"),"");
                if (!ai.applypilot.jobs.CandidateEvidence.directlySupports(answer,excerpts)) continue;
                answers.add(Map.of("question",question,"answer",answer,"category","General","evidence",evidence));
            } catch (org.springframework.web.server.ResponseStatusException | com.fasterxml.jackson.core.JsonProcessingException invalidEvidence) {
                // Stale, malformed or unowned evidence must be reviewed manually.
            }
        }
        var req=new BundleService.CreateBundleRequest(jobId,resumeId,pdf.version(),job.getJobUrl(),null,
            "Candidate review required before READY.",answers,List.of());
        var bundle=bundles.createBundle(task.userId(),req);
        // Respect the candidate's notification preference; the task ID makes retries idempotent.
        jdbc.update("""
            INSERT INTO in_app_notifications(user_id,kind,title,body)
            SELECT ?,'PREPARATION','Resume and application draft ready',?
            WHERE COALESCE((SELECT preparation_reminders FROM user_notification_preferences WHERE user_id=?),TRUE)
              AND NOT EXISTS(SELECT 1 FROM in_app_notifications WHERE user_id=? AND kind='PREPARATION' AND body=?)
            """,task.userId(),"Review the prepared draft for " + job.getTitle() + " · " + bundle.id(),
            task.userId(),task.userId(),"Review the prepared draft for " + job.getTitle() + " · " + bundle.id());
        complete(task,Map.of("bundleId",bundle.id().toString(),"resumeId",resumeId.toString(),"resumeVersion",pdf.version(),
            "status",bundle.status(),"candidateReviewRequired",true));
    }

    private void processFixtureExecution(Task task) throws Exception {
        String initialState=fixtureTaskState(task.id());
        if ("PAUSED".equals(initialState)||"RESOURCE_PAUSED".equals(initialState)) { requeuePausedFixtureTask(task); return; }
        if (!"ACTIVE".equals(initialState)) { cancel(task); return; }
        Map<String,Object> request=mapper.readValue(task.payload(),new TypeReference<>(){});
        UUID bundleId=UUID.fromString(String.valueOf(request.get("bundleId")));
        ApplicationBundle bundle=bundleRepo.findByIdAndUserId(bundleId,task.userId())
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Application bundle not found."));
        if (!"READY".equals(bundle.getStatus())||bundle.getResumeId()==null||bundle.getResumeVersionNumber()==null) {
            needsAttention(task,"BUNDLE_NOT_APPROVED",Map.of("bundleId",bundleId.toString())); return;
        }
        Map<String,Object> profile=syntheticProfile(task.userId());
        var resume=resumeServiceDetails(task.userId(),bundle.getResumeId(),bundle.getResumeVersionNumber());
        String checkUrl="http://api:8080/api/agent/internal/fixture-tasks/"+task.id()+"/active";
        Map<String,Object> payload=Map.of(
                "taskId",task.id().toString(),"idempotencyKey",task.id().toString(),
                "fixtureKind",String.valueOf(request.get("fixtureKind")),"scenario",String.valueOf(request.get("scenario")),
                "candidate",profile,"answerSnapshot",bundle.getApplicationAnswers(),"resume",resume,
                "cancelCheckUrl",checkUrl);
        Map<String,Object> result=fixtureExecutor.execute(payload);
        String status=Objects.toString(result.get("status"),"");
        if ("PAUSED".equals(status)||"RESOURCE_PAUSED".equals(status)) { requeuePausedFixtureTask(task); return; }
        if ("CANCELLED".equals(status)) { cancel(task); return; }
        if ("NEEDS_ATTENTION".equals(status)) { needsAttention(task,Objects.toString(result.get("reason"),"FIXTURE_REVIEW_REQUIRED"),Map.of("bundleId",bundleId.toString(),"resumeId",bundle.getResumeId().toString(),"resumeVersion",bundle.getResumeVersionNumber(),"resumeSha256",resume.get("sha256"))); return; }
        String expectedHash=String.valueOf(resume.get("sha256"));
        if (!fixtureConfirmationMatches(task.id(),bundle.getResumeId(),bundle.getResumeVersionNumber(),expectedHash,
                bundle.getApplicationAnswers(),result,mapper)) {
            needsAttention(task,"FIXTURE_CONFIRMATION_UNVERIFIED",Map.of("bundleId",bundleId.toString(),"resumeId",bundle.getResumeId().toString(),"resumeVersion",bundle.getResumeVersionNumber(),"resumeSha256",expectedHash)); return;
        }
        complete(task,Map.of("fixtureOnly",true,"bundleId",bundleId.toString(),"resumeId",bundle.getResumeId().toString(),
                "resumeVersion",bundle.getResumeVersionNumber(),"resumeSha256",expectedHash,
                "answerSnapshot",bundle.getApplicationAnswers(),"confirmationId",result.get("confirmationId"),
                "confirmedAt",result.get("confirmedAt"),"recoveredExistingReceipt",Boolean.TRUE.equals(result.get("recoveredExistingReceipt")),
                "applicationStatus","NOT_SUBMITTED"));
    }

    static boolean fixtureConfirmationMatches(UUID taskId, UUID resumeId, int resumeVersion, String expectedHash,
                                               List<Map<String,Object>> expectedAnswers, Map<String,Object> result,
                                               ObjectMapper mapper) {
        return "CONFIRMED".equals(result.get("status"))
                && expectedHash.equals(result.get("resumeSha256"))
                && taskId.toString().equals(result.get("idempotencyKey"))
                && resumeId.toString().equals(result.get("resumeId"))
                && Integer.toString(resumeVersion).equals(Objects.toString(result.get("resumeVersion"),""))
                && mapper.valueToTree(expectedAnswers).equals(mapper.valueToTree(result.get("answerSnapshot")))
                && !Objects.toString(result.get("confirmationId"),"").isBlank();
    }

    private Map<String,Object> syntheticProfile(UUID user) {
        Map<String,Object> profile=jdbc.queryForMap("""
                SELECT u.email,p.full_name,p.phone FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id WHERE u.id=?
                """,user);
        String email=Objects.toString(profile.get("email"),"").toLowerCase(Locale.ROOT);
        if (!email.endsWith("@example.test")) throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Controlled browser execution is restricted to synthetic test accounts.");
        String name=Objects.toString(profile.get("full_name"),"").trim();
        String phone=Objects.toString(profile.get("phone"),"").trim();
        if (name.isBlank()||phone.isBlank()) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,"Complete the synthetic profile name and phone before fixture execution.");
        return Map.of("email",email,"name",name,"phone",phone);
    }

    private Map<String,Object> resumeServiceDetails(UUID user,UUID resumeId,int version) throws Exception {
        var versionInfo=resumes.versions(user,resumeId).stream().filter(v->v.version()==version).findFirst()
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Exact resume version not found."));
        var file=resumes.downloadVersion(user,resumeId,version);
        String hash=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(file.bytes()));
        if (!hash.equalsIgnoreCase(versionInfo.sha256())||!"pdf".equalsIgnoreCase(file.extension()))
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,"Approved PDF version hash or format did not match metadata.");
        return Map.of("id",resumeId.toString(),"version",version,"filename",safeFilename("resume-v"+version+".pdf"),
                "sha256",hash,"base64",Base64.getEncoder().encodeToString(file.bytes()));
    }
    private static String safeFilename(String value){return value.replaceAll("[^A-Za-z0-9_.-]","_");}
    public String fixtureTaskState(UUID taskId) {
        return jdbc.query("SELECT t.cancel_requested,t.status,s.paused,s.mode,s.enabled,u.email FROM application_agent_tasks t JOIN users u ON u.id=t.user_id LEFT JOIN application_agent_settings s ON s.user_id=t.user_id WHERE t.id=? AND t.task_type='EXECUTE_FIXTURE'",
                rs->{
                    if(!rs.next())return "MISSING";
                    if(!Objects.toString(rs.getString("email"),"").toLowerCase(Locale.ROOT).endsWith("@example.test"))return "FORBIDDEN";
                    if(rs.getBoolean("cancel_requested")||!"RUNNING".equals(rs.getString("status")))return "STOPPED";
                    if(rs.getBoolean("paused")||("AUTOPILOT".equals(rs.getString("mode"))&&!rs.getBoolean("enabled")))return "PAUSED";
                    if(!resourceBudget.resourcesNormal())return "RESOURCE_PAUSED";
                    return "ACTIVE";
                },taskId);
    }
    private void requeuePausedFixtureTask(Task task) {
        jdbc.update("UPDATE application_agent_tasks SET status='QUEUED',attempt_count=GREATEST(0,attempt_count-1),lease_until=NULL,available_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='RUNNING'",task.id(),task.userId());
        activity(task.userId(),task.id(),"TASK_PAUSED","PAUSED_BEFORE_FIXTURE_SUBMIT","The local fixture task is queued until resources and candidate controls allow it to continue.");
    }

    /** The local review bridge must honor the same candidate pause and emergency stop. */
    public boolean bridgeAllowed(UUID user) { return !isStopped(user); }

    private boolean isStopped(UUID user){
        return jdbc.query("SELECT mode,enabled,paused FROM application_agent_settings WHERE user_id=?",
            rs->rs.next()&&ApplicationAgentPolicy.shouldStopTask(rs.getString(1),rs.getBoolean(2),rs.getBoolean(3)),user);
    }
    private void complete(Task task,Map<String,Object> result){
        jdbc.update("UPDATE application_agent_tasks SET status='SUCCEEDED',result=?::jsonb,lease_until=NULL,updated_at=CURRENT_TIMESTAMP,completed_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?",write(result),task.id(),task.userId());
        activity(task.userId(),task.id(),"TASK_COMPLETED",task.type(),"Task completed; no employer submission was performed.");
    }
    private void needsAttention(Task task,String code,Map<String,Object> result){
        jdbc.update("UPDATE application_agent_tasks SET status='NEEDS_ATTENTION',result=?::jsonb,last_error_code=?,lease_until=NULL,updated_at=CURRENT_TIMESTAMP,completed_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?",write(result),code,task.id(),task.userId());
        activity(task.userId(),task.id(),"NEEDS_ATTENTION",code,"Candidate review is required before preparation can continue.");
    }
    private void fail(Task task,String code,boolean retry){
        jdbc.update("UPDATE application_agent_tasks SET status=?,last_error_code=?,available_at=CURRENT_TIMESTAMP + INTERVAL '30 seconds',lease_until=NULL,updated_at=CURRENT_TIMESTAMP,completed_at=CASE WHEN ? THEN NULL ELSE CURRENT_TIMESTAMP END WHERE id=? AND user_id=?",retry?"QUEUED":"FAILED",code,retry,task.id(),task.userId());
        activity(task.userId(),task.id(),"TASK_FAILED",code,"A local task failed; no employer submission was attempted.");
    }
    private void cancel(Task task){
        jdbc.update("UPDATE application_agent_tasks SET status='CANCELLED',lease_until=NULL,updated_at=CURRENT_TIMESTAMP,completed_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?",task.id(),task.userId());
        activity(task.userId(),task.id(),"TASK_CANCELLED","STOPPED","Task cancelled by pause or emergency stop.");
    }
    private void activity(UUID user,UUID task,String event,String code,String summary){
        jdbc.update("INSERT INTO application_agent_activity(user_id,task_id,event_type,result_code,safe_summary) VALUES(?,?,?,?,?)",user,task,event,code,summary);
    }
    private List<String> parseList(String json){try{return mapper.readValue(json,new TypeReference<>(){});}catch(Exception ex){return List.of();}}
    private List<String> cleanList(List<String> values){
        if(values.size()>20)throw bad("Too many target values.");
        var list=values.stream().filter(Objects::nonNull).map(String::trim).filter(v->!v.isBlank()).distinct().toList();
        if(list.stream().anyMatch(v->v.length()>100))throw bad("A target value is too long.");
        return list;
    }
    private String validKey(String value,String fallback){
        String key=value==null||value.isBlank()?fallback:value.trim();
        if(key.length()<3||key.length()>180)throw bad("Invalid idempotency key.");
        return key;
    }
    private String hash(String value){
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))).substring(0,16);}
        catch(Exception ex){throw new IllegalStateException("Could not derive a task key.");}
    }
    private String write(Object value){try{return mapper.writeValueAsString(value);}catch(Exception ex){throw new IllegalStateException("Could not encode a local task.");}}
    private ResponseStatusException bad(String message){return new ResponseStatusException(HttpStatus.BAD_REQUEST,message);}
}

