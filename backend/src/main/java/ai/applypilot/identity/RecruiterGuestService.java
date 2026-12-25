package ai.applypilot.identity;

import ai.applypilot.config.CardlessPolicy;
import ai.applypilot.storage.PrivateDocumentStore;
import org.springframework.context.annotation.Profile;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import java.io.IOException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.UUID;

@Service
@Profile("realcloud")
public class RecruiterGuestService {
    private final JdbcTemplate jdbc;
    private final AuthService auth;
    private final UserRepository users;
    private final PrivateDocumentStore documents;
    private final CardlessPolicy limits;
    private final SecureRandom random = new SecureRandom();
    private static final String TEXT = """
        Avery Example
        Software Engineering Student | Class of 2028
        Skills: Java, Spring Boot, SQL, Git, React
        Education: BSc Computer Science, Example University, 2028
        Project: Library API
        Built a Spring Boot REST API with PostgreSQL for a fictional library.
        Project: Study Planner
        Created a React interface for planning study sessions.
        """;
    public RecruiterGuestService(JdbcTemplate jdbc, AuthService auth, UserRepository users,
                                PrivateDocumentStore documents, CardlessPolicy limits) {
        this.jdbc=jdbc; this.auth=auth; this.users=users; this.documents=documents; this.limits=limits;
    }
    // Called before the creation transaction so rejected attempts still consume the budget.
    public void checkBudget() {
        Long count=limits.increment("applypilot:guest:create:hour",3600);
        if(count==null || count>20) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"Demo capacity reached. Please try later.");
    }
    @Transactional
    public AuthService.AuthResponse create() {
        jdbc.queryForList("SELECT pg_advisory_xact_lock(81429205)");
        Integer active=jdbc.queryForObject("SELECT count(*) FROM recruiter_guest_sessions WHERE expires_at>now()",Integer.class);
        if(active==null || active>=20) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Demo capacity reached. Please try later.");
        byte[] secret=new byte[48]; random.nextBytes(secret);
        String email="demo-"+UUID.randomUUID()+"@guest.invalid";
        var response=auth.register(email,Base64.getUrlEncoder().withoutPadding().encodeToString(secret));
        UUID user=users.findByEmailIgnoreCase(email).orElseThrow().getId();
        jdbc.update("INSERT INTO recruiter_guest_sessions(user_id,expires_at) VALUES (?,now()+interval '60 minutes')",user);
        jdbc.update("INSERT INTO user_profiles(user_id,full_name,graduation_year,preferred_roles,preferred_locations) VALUES (?, 'Avery Example',2028,'[\"software engineer\"]'::jsonb,'[]'::jsonb)",user);
        jdbc.update("INSERT INTO education_records(user_id,institution,degree,field_of_study,graduation_year) VALUES (?,'Example University','BSc','Computer Science',2028)",user);
        jdbc.update("INSERT INTO projects(user_id,name,description,technologies) VALUES (?,'Library API','Built a REST API for a fictional library.','[\"Java\",\"Spring Boot\",\"SQL\"]'::jsonb)",user);
        jdbc.update("INSERT INTO projects(user_id,name,description,technologies) VALUES (?,'Study Planner','Created a study planning interface.','[\"React\"]'::jsonb)",user);
        for(String skill:new String[]{"Java","Spring Boot","SQL","Git","React"})
            jdbc.update("INSERT INTO skill_records(user_id,name,verified,evidence) VALUES (?,?,true,'Fictional demo resume')",user,skill);
        try {
            byte[] bytes=Base64.getDecoder().decode("JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgODQyXSAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GMSA0IDAgUiA+PiA+PiAvQ29udGVudHMgNSAwIFIgPj4KZW5kb2JqCjQgMCBvYmoKPDwgL1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNhID4+CmVuZG9iago1IDAgb2JqCjw8IC9MZW5ndGggNDIxID4+CnN0cmVhbQpCVCAvRjEgMTIgVGYgNTAgNzgwIFRkIDE4IFRMCihBdmVyeSBFeGFtcGxlKSBUagpUKiAoU29mdHdhcmUgRW5naW5lZXJpbmcgU3R1ZGVudCB8IENsYXNzIG9mIDIwMjgpIFRqClQqIChTa2lsbHM6IEphdmEsIFNwcmluZyBCb290LCBTUUwsIEdpdCwgUmVhY3QpIFRqClQqIChFZHVjYXRpb246IEJTYyBDb21wdXRlciBTY2llbmNlLCBFeGFtcGxlIFVuaXZlcnNpdHksIDIwMjgpIFRqClQqIChQcm9qZWN0OiBMaWJyYXJ5IEFQSSkgVGoKVCogKEJ1aWx0IGEgU3ByaW5nIEJvb3QgUkVTVCBBUEkgd2l0aCBQb3N0Z3JlU1FMIGZvciBhIGZpY3Rpb25hbCBsaWJyYXJ5LikgVGoKVCogKFByb2plY3Q6IFN0dWR5IFBsYW5uZXIpIFRqClQqIChDcmVhdGVkIGEgUmVhY3QgaW50ZXJmYWNlIGZvciBwbGFubmluZyBzdHVkeSBzZXNzaW9ucy4pIFRqCkVUCmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDA5IDAwMDAwIG4gCjAwMDAwMDAwNTggMDAwMDAgbiAKMDAwMDAwMDExNSAwMDAwMCBuIAowMDAwMDAwMjQxIDAwMDAwIG4gCjAwMDAwMDAzMTEgMDAwMDAgbiAKdHJhaWxlcgo8PCAvU2l6ZSA2IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo3ODMKJSVFT0YK");
            UUID resume=UUID.randomUUID();
            String key=user+"/"+resume+"/original.pdf";
            String hash=documents.create(user,key,bytes);
            jdbc.update("INSERT INTO resumes(id,user_id,original_filename,storage_key,sha256,content_type,size_bytes) VALUES (?,?, 'fictional-resume.pdf',?,?, 'application/pdf',?)",resume,user,key,hash,bytes.length);
            jdbc.update("INSERT INTO resume_versions(resume_id,version_number,storage_key,sha256,extracted_text) VALUES (?,1,?,?,?)",resume,key,hash,TEXT);
        } catch(IOException e) { throw new IllegalStateException("Demo document unavailable",e); }
        return response;
    }
    public boolean isGuest(UUID id) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM recruiter_guest_sessions WHERE user_id=?)",Boolean.class,id));
    }
    public boolean allowRequest(UUID id) {
        Long count=limits.increment("applypilot:guest:requests:"+id,3600);
        return count!=null && count<=120;
    }
    public boolean expired(UUID id) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM recruiter_guest_sessions WHERE user_id=? AND expires_at<=now())",Boolean.class,id));
    }
    @Scheduled(fixedDelay=300000)
    @Transactional
    public void cleanup() {
        // Only IDs explicitly recorded as expired guest sessions can be removed.
        for(UUID id:jdbc.queryForList("SELECT user_id FROM recruiter_guest_sessions WHERE expires_at<=now() FOR UPDATE SKIP LOCKED LIMIT 20",UUID.class)) {
            jdbc.update("DELETE FROM application_tracking WHERE user_id=?",id);
            jdbc.update("DELETE FROM agent_master_resume WHERE user_id=?",id);
            jdbc.update("DELETE FROM users WHERE id=? AND EXISTS(SELECT 1 FROM recruiter_guest_sessions WHERE user_id=? AND expires_at<=now())",id,id);
        }
    }
}
