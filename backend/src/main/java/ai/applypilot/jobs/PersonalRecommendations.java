package ai.applypilot.jobs;

import ai.applypilot.profile.ProfileRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;

/** Durable, owner-scoped recommendations. External sources receive no candidate information. */
@Service
public class PersonalRecommendations {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final ProfileRepository profiles;
    private final PublicJobDiscoveryService discovery;
    private final JobMatchService matching;
    private final ExecutorService worker=new ThreadPoolExecutor(1,1,0,TimeUnit.SECONDS,new ArrayBlockingQueue<>(20),r -> {
        Thread t=new Thread(r,"personal-recommendations");t.setDaemon(true);return t;
    });
    private final Set<UUID> submitted=ConcurrentHashMap.newKeySet();
    public PersonalRecommendations(JdbcTemplate jdbc,ObjectMapper mapper,ProfileRepository profiles,
            PublicJobDiscoveryService discovery,JobMatchService matching) {
        this.jdbc=jdbc;this.mapper=mapper;this.profiles=profiles;this.discovery=discovery;this.matching=matching;
    }
    public record Item(PublicJobDiscoveryService.PublicJob job,JobMatchService.MatchResult match,
                       RecommendationScoring.Score score,String eligibility,Instant verifiedAt) {}
    public record View(String status,List<String> categories,List<Item> items,Instant requestedAt,
                       Instant completedAt,Instant nextRunAt,String error,List<PublicJobDiscoveryService.SourceStatus> sources) {}
    private record Inputs(List<String> skills,List<String> roles,List<String> locations,Integer year,String type,String resume,int experienceMonths) {}

    private Inputs inputs(UUID user) {
        var p=profiles.findById(user).map(x->x.dto()).orElse(null);
        var skills=jdbc.queryForList("SELECT name FROM skill_records WHERE user_id=? AND verified=true ORDER BY lower(name)",String.class,user);
        String resume=jdbc.query("""
                SELECT r.id::text || ':' || coalesce((SELECT max(version_number) FROM resume_versions v WHERE v.resume_id=r.id),1)
                FROM resumes r WHERE r.user_id=? AND r.archived_at IS NULL ORDER BY r.created_at DESC LIMIT 1
                """,
                rs->rs.next()?rs.getString(1):"",user);
        return new Inputs(skills,p==null||p.preferredRoles()==null?List.of():p.preferredRoles(),
            p==null||p.preferredLocations()==null?List.of():p.preferredLocations(),
            p==null?null:p.graduationYear(),p==null?"":Objects.toString(p.jobType(),""),resume,
            ExperienceEvidence.months(jdbc.queryForList("SELECT start_date,end_date,internship FROM work_experiences WHERE user_id=?",user),
                java.time.YearMonth.now(java.time.ZoneOffset.UTC)));
    }
    private String fingerprint(Inputs in) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(
                ("ranking-v6:"+mapper.writeValueAsString(in)).getBytes(StandardCharsets.UTF_8)));
        } catch(Exception ex) { throw new IllegalStateException("Cannot calculate recommendation fingerprint"); }
    }
    public View view(UUID user) {
        request(user,false);
        return jdbc.query("SELECT * FROM personal_job_recommendations WHERE user_id=?",rs->{
            if(!rs.next()) return new View("QUEUED",List.of(),List.of(),null,null,null,null,List.of());
            return new View(rs.getString("status"),read(rs.getString("categories"),new TypeReference<List<String>>(){}),
                read(rs.getString("payload"),new TypeReference<List<Item>>(){}),instant(rs.getTimestamp("requested_at")),
                instant(rs.getTimestamp("completed_at")),instant(rs.getTimestamp("next_run_at")),rs.getString("error_code"),
                read(rs.getString("source_diagnostics"),new TypeReference<List<PublicJobDiscoveryService.SourceStatus>>(){}));
        },user);
    }
    public void request(UUID user,boolean force) {
        Inputs in=inputs(user);String fp=fingerprint(in);
        // A changed profile invalidates an in-flight run; a manual refresh is paced.
        int changed=jdbc.update("""
            INSERT INTO personal_job_recommendations(user_id,fingerprint) VALUES (?,?)
            ON CONFLICT(user_id) DO UPDATE SET fingerprint=excluded.fingerprint,status='QUEUED',
              requested_at=now(),next_run_at=now(),lease_until=NULL,error_code=NULL
            WHERE personal_job_recommendations.fingerprint<>excluded.fingerprint
               OR (? AND personal_job_recommendations.status<>'RUNNING'
                   AND personal_job_recommendations.requested_at<now()-interval '10 minutes')
            """,user,fp,force);
        if(changed>0) submit(user);
        else {
            Boolean pending=jdbc.queryForObject("""
                SELECT status='QUEUED' OR (status='RUNNING' AND lease_until<now())
                FROM personal_job_recommendations WHERE user_id=?
                """,Boolean.class,user);
            if(Boolean.TRUE.equals(pending)) submit(user);
        }
    }
    /** A recommendation refresh must never turn a successful document write into a failed upload. */
    public void afterResumeChange(UUID user) {
        try { request(user,false); }
        catch (RuntimeException unavailable) {
            // The next dashboard request retries from the persisted resume.
        }
    }
    private void submit(UUID user) {
        // A bounded executor queue prevents repeated page refreshes from consuming memory.
        if(!submitted.add(user)) return;
        try { worker.submit(()->{try {run(user);} finally {submitted.remove(user);}}); }
        catch(RejectedExecutionException stopping) { submitted.remove(user); /* durable queue remains */ }
    }
    /** Called by the existing scheduler. Guests never receive background refreshes. */
    public void tick() {
        // Include existing accounts with resumes when this feature is first deployed.
        var uninitialized=jdbc.queryForList("""
            SELECT DISTINCT r.user_id FROM resumes r
            WHERE r.archived_at IS NULL AND NOT EXISTS(SELECT 1 FROM personal_job_recommendations p WHERE p.user_id=r.user_id)
              AND NOT EXISTS(SELECT 1 FROM recruiter_guest_sessions g WHERE g.user_id=r.user_id)
            ORDER BY r.user_id LIMIT 5
            """,UUID.class);
        uninitialized.forEach(user->request(user,false));
        jdbc.update("""
            UPDATE personal_job_recommendations r SET status='QUEUED',requested_at=now(),lease_until=NULL,error_code=NULL
            WHERE (r.status IN ('READY','FAILED') AND r.next_run_at<=now()
              OR r.status='RUNNING' AND r.lease_until<now())
              AND NOT EXISTS(SELECT 1 FROM recruiter_guest_sessions g WHERE g.user_id=r.user_id)
            """);
        var due=jdbc.queryForList("""
            SELECT r.user_id FROM personal_job_recommendations r WHERE r.status='QUEUED'
              AND NOT EXISTS(SELECT 1 FROM recruiter_guest_sessions g WHERE g.user_id=r.user_id)
            ORDER BY r.requested_at LIMIT 5
            """,UUID.class);
        due.forEach(this::submit);
    }
    private void run(UUID user) {
        var claims=jdbc.queryForList("""
            UPDATE personal_job_recommendations SET status='RUNNING',started_at=now(),lease_until=now()+interval '5 minutes'
            WHERE user_id=? AND (status='QUEUED' OR (status='RUNNING' AND lease_until<now()))
            RETURNING fingerprint
            """,String.class,user);
        if(claims.isEmpty()) return;
        String fp=claims.getFirst();
        try {
            Inputs in=inputs(user);
            List<String> categories=RecommendationCategories.infer(in.skills(),in.roles());
            String place=String.join(",",in.locations()).strip();
            if(place.length()>80 || !place.matches("[a-zA-Z ,.-]*")) place="";
            var result=discovery.searchCurated("software",place,false,60);
            if(result.stale()) {
                jdbc.update("UPDATE personal_job_recommendations SET source_diagnostics=?::jsonb WHERE user_id=? AND fingerprint=?",
                    write(result.sources()),user,fp);
                throw new IllegalStateException("stale sources");
            }
            var candidates=new LinkedHashMap<String,PublicJobDiscoveryService.PublicJob>();
            for(String category:categories) {
                if(category.equals("software")) continue;
                var focused=discovery.searchCurated(category,place,false,60);
                if(!focused.stale()) for(var job:focused.jobs()) candidates.putIfAbsent(job.applicationUrl(),job);
            }
            for(var job:result.jobs()) candidates.putIfAbsent(job.applicationUrl(),job);
            var unique=new LinkedHashMap<String,Item>();
            var context=matching.context(user);
            for(var job:candidates.values()) {
                if(job.expired() || PublicJobDiscoveryService.schoolOnly(job.title(),job.description())) continue;
                String title=Objects.toString(job.title(),"").toLowerCase(Locale.ROOT);
                boolean intern=PublicJobDiscoveryService.internship(job);
                if(in.type().toLowerCase(Locale.ROOT).contains("intern") && !intern) continue;
                if(in.type().toLowerCase(Locale.ROOT).matches(".*full[ -]?time.*") && intern) continue;
                if(tooSenior(title,job.description(),in.experienceMonths(),in.year())) continue;
                var match=matching.calculateMatch(context,job.title(),job.location(),job.description());
                if("NOT_ELIGIBLE".equals(match.eligibilityStatus())) continue;
                String eligibility="ELIGIBLE".equals(match.eligibilityStatus())?"CONFIRMED_ELIGIBLE":
                    match.missingRequirements().isEmpty() && !match.matchingRequirements().isEmpty()
                        ?"POTENTIALLY_ELIGIBLE":"UNKNOWN";
                var score=RecommendationScoring.score(job,match,categories,in.locations(),in.experienceMonths(),in.type());
                unique.putIfAbsent(job.applicationUrl(),new Item(job,match,score,eligibility,result.retrievedAt()));
            }
            var items=unique.values().stream().sorted(Comparator.comparingInt((Item i)->i.score().value()).reversed()
                .thenComparing(i->Objects.toString(i.job().postedAt(),""),Comparator.reverseOrder())).limit(20).toList();
            var previous=jdbc.queryForObject("SELECT payload FROM personal_job_recommendations WHERE user_id=?",String.class,user);
            Set<String> previousUrls=new HashSet<>();
            for(var item:read(previous,new TypeReference<List<Item>>(){})) previousUrls.add(item.job().applicationUrl());
            long newCount=items.stream().filter(i->!previousUrls.contains(i.job().applicationUrl())).count();
            int updated=jdbc.update("""
                UPDATE personal_job_recommendations SET status='READY',payload=?::jsonb,categories=?::jsonb,source_diagnostics=?::jsonb,
                  completed_at=now(),next_run_at=now()+interval '24 hours',lease_until=NULL,error_code=NULL
                WHERE user_id=? AND fingerprint=? AND status='RUNNING'
                """,write(items),write(categories),write(result.sources()),user,fp);
            if(updated>0) {
                // At most one summary per UTC day, respecting notification preferences.
                jdbc.update("""
                    INSERT INTO in_app_notifications(user_id,kind,title,body)
                    SELECT ?,'JOB_RECOMMENDATIONS','Daily job recommendations',?
                    WHERE COALESCE((SELECT preparation_reminders FROM user_notification_preferences WHERE user_id=?),TRUE)
                      AND NOT EXISTS(SELECT 1 FROM in_app_notifications WHERE user_id=? AND kind='JOB_RECOMMENDATIONS'
                        AND created_at >= date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
                    """,user,"Your recommendation check found "+items.size()+" opportunities, including "+newCount+" newly listed in your recommendations.",user,user);
            }
        } catch(RuntimeException failure) {
            jdbc.update("""
                UPDATE personal_job_recommendations SET status='FAILED',error_code='SOURCE_UNAVAILABLE',
                  next_run_at=now()+interval '1 hour',lease_until=NULL
                WHERE user_id=? AND fingerprint=? AND status='RUNNING'
                """,user,fp);
        }
    }
    static boolean tooSenior(String title,String description,int months,Integer graduationYear) {
        String t=Objects.toString(title,"").toLowerCase(Locale.ROOT);
        if(months<36 && t.matches(".*\\b(?:senior|staff|principal|director|manager|lead)\\b.*")) return true;
        if(months<24 && t.matches(".*\\b(?:sde|swe|(?:software(?: development)?|backend|frontend|full[- ]?stack) engineer|developer)\\s+(?:ii|iii|iv|2|3|4)\\b.*")) return true;
        // Future graduates without sufficient recorded experience can still explore these roles.
        int required=ExperienceEvidence.requiredMonths(description);
        boolean earlyCareer=graduationYear!=null && graduationYear>=java.time.Year.now(java.time.ZoneOffset.UTC).getValue();
        return required>months && (earlyCareer || required>=36);
    }
    private String write(Object value) {
        try{return mapper.writeValueAsString(value);}catch(Exception e){throw new IllegalStateException("Cannot encode recommendations");}
    }
    private <T>T read(String json,TypeReference<T> type) {
        try{return mapper.readValue(json,type);}catch(Exception e){throw new IllegalStateException("Invalid recommendation snapshot");}
    }
    private static Instant instant(java.sql.Timestamp t){return t==null?null:t.toInstant();}
    @PreDestroy public void stop(){worker.shutdownNow();}
}
