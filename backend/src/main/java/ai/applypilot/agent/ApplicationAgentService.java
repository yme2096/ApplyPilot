package ai.applypilot.agent;

import ai.applypilot.bundles.ApplicationBundleRepository;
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
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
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
    private final boolean autopilotGate;
    private final boolean schedulerEnabled;

    public ApplicationAgentService(JdbcTemplate jdbc, ObjectMapper mapper, PublicJobDiscoveryService discovery,
            SavedJobRepository jobs, JobMatchService matching, ResumeService resumes, BundleService bundles,
            ApplicationBundleRepository bundleRepo, AgentResourceBudget resourceBudget,
            @Value("${app.agent.autopilot.enabled:false}") boolean autopilotGate,
            @Value("${app.agent.scheduler.enabled:true}") boolean schedulerEnabled) {
        this.jdbc=jdbc; this.mapper=mapper; this.discovery=discovery; this.jobs=jobs; this.matching=matching;
        this.resumes=resumes; this.bundles=bundles; this.bundleRepo=bundleRepo; this.autopilotGate=autopilotGate;
        this.resourceBudget=resourceBudget;
        this.schedulerEnabled=schedulerEnabled;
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
        activity(user,null,"EMERGENCY_STOP","STOPPED","Queued work was cancelled; no employer submission is performed.");
    }
    @Transactional(readOnly=true)
    public List<Map<String,Object>> listTasks(UUID user,int limit){
        return jdbc.queryForList("SELECT id,task_type,status,idempotency_key,result,attempt_count,max_attempts,last_error_code,created_at,updated_at,completed_at FROM application_agent_tasks WHERE user_id=? ORDER BY created_at DESC LIMIT ?",user,Math.max(1,Math.min(limit,100)));
    }
    @Transactional(readOnly=true)
    public List<Map<String,Object>> listActivity(UUID user,int limit){
        return jdbc.queryForList("SELECT id,task_id,event_type,result_code,safe_summary,created_at FROM application_agent_activity WHERE user_id=? ORDER BY created_at DESC LIMIT ?",user,Math.max(1,Math.min(limit,100)));
    }

    @Scheduled(fixedDelayString="${app.agent.scheduler.discovery-poll-ms:30000}",initialDelayString="${app.agent.scheduler.initial-delay-ms:15000}")
    @Transactional
    public void enqueueScheduledDiscovery(){
        if(!schedulerEnabled||!resourceBudget.canScheduleDiscovery())return;
        var rows=jdbc.queryForList("""
          SELECT user_id,search_query,discovery_interval_minutes FROM application_agent_settings
          WHERE mode='AUTOPILOT' AND enabled=TRUE AND paused=FALSE AND discovery_enabled=TRUE
            AND (next_discovery_at IS NULL OR next_discovery_at<=CURRENT_TIMESTAMP)
          ORDER BY next_discovery_at NULLS FIRST LIMIT 10
          """);
        for(var row:rows){
            UUID user=(UUID)row.get("user_id");String query=Objects.toString(row.get("search_query"),"java internship");
            enqueue(user,"DISCOVER","scheduled:"+LocalDate.now()+":"+hash(query),Map.of("query",query));
            jdbc.update("UPDATE application_agent_settings SET next_discovery_at=CURRENT_TIMESTAMP + (? * INTERVAL '1 minute'),updated_at=CURRENT_TIMESTAMP WHERE user_id=?",((Number)row.get("discovery_interval_minutes")).intValue(),user);
        }
    }

    @Scheduled(fixedDelayString="${app.agent.scheduler.worker-poll-ms:5000}",initialDelayString="${app.agent.scheduler.initial-delay-ms:15000}")
    public void processOneQueuedTask(){
        if(!schedulerEnabled||!resourceBudget.resourcesNormal()||!resourceBudget.canStartBackgroundTask())return;
        Task task;
        try{task=claim();}catch(Exception ignored){return;}
        if(task==null)return;
        resourceBudget.markTaskStarted();
        try{if("DISCOVER".equals(task.type()))processDiscovery(task);else if("PREPARE".equals(task.type()))processPreparation(task);else fail(task,"UNSUPPORTED_TASK",false);}
        catch(ResponseStatusException ex){
            boolean transientFailure=ex.getStatusCode().is5xxServerError();
            fail(task,transientFailure?"DEPENDENCY_UNAVAILABLE":"REQUEST_REJECTED",transientFailure&&task.attempts()<3);
        }
        catch(Exception ex){fail(task,"TASK_FAILED",task.attempts()<3);}
    }

    private Task claim(){
        var rows=jdbc.query("""
          UPDATE application_agent_tasks SET status='RUNNING',attempt_count=attempt_count+1,
            lease_until=CURRENT_TIMESTAMP + INTERVAL '5 minutes',updated_at=CURRENT_TIMESTAMP
          WHERE id=(SELECT id FROM application_agent_tasks WHERE
            (status='QUEUED' AND available_at<=CURRENT_TIMESTAMP) OR
            (status='RUNNING' AND lease_until<CURRENT_TIMESTAMP AND attempt_count<max_attempts)
            ORDER BY available_at,created_at FOR UPDATE SKIP LOCKED LIMIT 1)
          RETURNING id,user_id,task_type,payload::text,attempt_count
          """,(rs,n)->new Task(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getString(3),rs.getString(4),rs.getInt(5)));
        return rows.isEmpty()?null:rows.getFirst();
    }
    private record Task(UUID id,UUID userId,String type,String payload,int attempts){}

    private void processDiscovery(Task task)throws Exception{
        if(isStopped(task.userId())){cancel(task);return;}
        Map<String,Object> p=mapper.readValue(task.payload(),new TypeReference<>(){});
        var result=discovery.search(Objects.toString(p.get("query"),""));
        Settings preferences=getSettings(task.userId());
        int imported=0,duplicates=0,skipped=0;List<String> ids=new ArrayList<>();
        for(var publicJob:result.jobs()){
            if(isStopped(task.userId())){cancel(task);return;}
            if(publicJob.applicationUrl()==null||!publicJob.applicationUrl().startsWith("https://")||publicJob.title()==null||publicJob.title().isBlank()){skipped++;continue;}
            if(!matchesPreferences(preferences,publicJob)){skipped++;continue;}
            if(jobs.findByUserIdAndJobUrl(task.userId(),publicJob.applicationUrl()).isPresent()){duplicates++;continue;}
            var job=new SavedJob(task.userId(),publicJob.title(),publicJob.company(),publicJob.location(),publicJob.applicationUrl(),publicJob.description(),"Agent discovery: "+result.source());
            job.setRawData(Map.of("sourceUrl",result.sourceUrl(),"retrievedAt",result.retrievedAt().toString(),"stale",result.stale()));
            var skills=JobIngestionService.extractSkills(publicJob.description());
            job.setRequiredSkills(skills.getOrDefault("required",List.of()));job.setPreferredSkills(skills.getOrDefault("preferred",List.of()));
            if(publicJob.postedAt()!=null&&!publicJob.postedAt().isBlank())try{job.setPostedAt(Instant.parse(publicJob.postedAt()));}catch(Exception ignored){}
            job.setMatchScore(matching.calculateMatch(task.userId(),job.getTitle(),job.getLocation(),job.getDescription()).score());
            try{SavedJob saved=jobs.save(job);ids.add(saved.getId().toString());imported++;}catch(DuplicateKeyException race){duplicates++;}
        }
        complete(task,Map.of("retrieved",result.jobs().size(),"imported",imported,"duplicates",duplicates,"skipped",skipped,
            "jobIds",ids,"source",result.source(),"sourceUrl",result.sourceUrl(),"retrievedAt",result.retrievedAt().toString(),"stale",result.stale()));
    }

    static boolean matchesPreferences(Settings settings, PublicJobDiscoveryService.PublicJob job) {
        String title=Objects.toString(job.title(),"").toLowerCase(Locale.ROOT);
        String description=Objects.toString(job.description(),"").toLowerCase(Locale.ROOT);
        String location=Objects.toString(job.location(),"").toLowerCase(Locale.ROOT);
        String combined=title+" "+description;
        if(!settings.targetRoles().isEmpty()&&settings.targetRoles().stream()
                .map(v->v.toLowerCase(Locale.ROOT)).noneMatch(combined::contains))return false;
        if(!settings.targetLocations().isEmpty()&&settings.targetLocations().stream()
                .map(v->v.toLowerCase(Locale.ROOT)).noneMatch(location::contains))return false;
        return !settings.internshipsOnly()||combined.matches("(?s).*(?<![a-z])intern(?:ship)?(?![a-z]).*")
                ||combined.contains("co-op")||combined.contains("co op");
    }

    private void processPreparation(Task task)throws Exception{
        Map<String,Object> p=mapper.readValue(task.payload(),new TypeReference<>(){});
        UUID jobId=UUID.fromString(String.valueOf(p.get("jobId")));UUID resumeId=UUID.fromString(String.valueOf(p.get("resumeId")));
        int sourceVersion=((Number)p.get("resumeVersion")).intValue();
        var job=jobs.findByIdAndUserId(jobId,task.userId()).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Job not found."));
        var prior=bundleRepo.findFirstByUserIdAndJobIdOrderByCreatedAtDesc(task.userId(),jobId);
        if(prior.isPresent()){complete(task,Map.of("bundleId",prior.get().getId().toString(),"duplicatePrevented",true));return;}
        var eligibility=matching.calculateMatch(task.userId(),job.getTitle(),job.getLocation(),job.getDescription());
        if(!"ELIGIBLE".equals(eligibility.eligibilityStatus())){
            needsAttention(task,"ELIGIBILITY_NOT_CONFIRMED",Map.of("eligibility",eligibility.eligibilityStatus(),"reasons",eligibility.eligibilityReasons()));return;
        }
        if(isStopped(task.userId())){cancel(task);return;}
        var tailored=resumes.tailor(task.userId(),resumeId,sourceVersion,new TailorRequest(job.getDescription(),job.getTitle()));
        if(isStopped(task.userId())){cancel(task);return;}
        var pdf=resumes.export(task.userId(),resumeId,tailored.version(),"pdf");
        var req=new BundleService.CreateBundleRequest(jobId,resumeId,pdf.version(),job.getJobUrl(),null,
            "Deterministic local tailoring. Candidate review required before READY.",List.of(),List.of());
        var bundle=bundles.createBundle(task.userId(),req);
        complete(task,Map.of("bundleId",bundle.id().toString(),"resumeId",resumeId.toString(),"resumeVersion",pdf.version(),
            "status",bundle.status(),"candidateReviewRequired",true));
    }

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

