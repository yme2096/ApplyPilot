package ai.applypilot.identity;

import ai.applypilot.storage.PrivateDocumentStore;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.*;

/** Export a consistent owner-only snapshot, one document at a time on the free instance. */
@Profile("realcloud")
@RestController
@RequestMapping("/api")
public class PrivateExportController {
    private final JdbcTemplate jdbc;
    private final PrivateDocumentStore store;
    public PrivateExportController(JdbcTemplate jdbc, PrivateDocumentStore store) {
        this.jdbc=jdbc; this.store=store;
    }

    // Never serialize password hashes, session tokens, invites, scheduler credentials or ciphertext.
    private static final List<String> TABLES=List.of("user_profiles","education_records","skill_records",
        "projects","work_experiences","achievements","certifications","resumes","saved_jobs",
        "candidate_answers","application_bundles","application_tracking","application_followups",
        "in_app_notifications","user_notification_preferences","skill_gap_progress","conversations",
        "conversation_confirmed_actions","conversation_tool_executions","application_agent_settings",
        "application_agent_activity","application_agent_tasks","agent_master_resume","job_ingestion_logs","user_component_contacts",
        "personal_job_recommendations");

    private static ZipOutputStream archive(HttpServletResponse response, String name) throws IOException {
        response.setContentType("application/zip");
        response.setHeader("Cache-Control","private, no-store");
        response.setHeader("Content-Disposition","attachment; filename=\""+name+".zip\"");
        return new ZipOutputStream(response.getOutputStream());
    }

    private void records(ZipOutputStream zip, String name, String select, UUID user) throws IOException {
        zip.putNextEntry(new ZipEntry(name+".jsonl"));
        jdbc.query(c -> {
            var ps=c.prepareStatement("SELECT row_to_json(t)::text FROM ("+select+") t");
            ps.setObject(1,user);
            ps.setFetchSize(10);
            return ps;
        }, (RowCallbackHandler) rs -> {
            try { zip.write((rs.getString(1)+"\n").getBytes(StandardCharsets.UTF_8)); }
            catch(IOException failure) { throw new UncheckedIOException(failure); }
        });
        zip.closeEntry();
    }

    @GetMapping("/account/export")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public void account(Authentication auth,HttpServletResponse response) throws IOException {
        UUID user=(UUID)auth.getPrincipal();
        try(var zip=archive(response,"applypilot-account")) {
            records(zip,"account","SELECT id,email,created_at,updated_at FROM users WHERE id=?",user);
            for(String table:TABLES) records(zip,table,"SELECT * FROM "+table+" WHERE user_id=?",user);
            records(zip,"resume_versions","SELECT v.* FROM resume_versions v JOIN resumes r ON r.id=v.resume_id WHERE r.user_id=?",user);
            records(zip,"conversation_messages","SELECT m.* FROM conversation_messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.user_id=?",user);
            var docs=jdbc.queryForList("""
                SELECT storage_key,sha256 FROM resumes WHERE user_id=?
                UNION SELECT v.storage_key,v.sha256 FROM resume_versions v JOIN resumes r ON r.id=v.resume_id WHERE r.user_id=?
                UNION SELECT certificate_storage_key,certificate_sha256 FROM certifications
                  WHERE user_id=? AND certificate_storage_key IS NOT NULL
                """,user,user,user);
            for(var row:docs) {
                String key=(String)row.get("storage_key");
                byte[] bytes=store.read(user,key,(String)row.get("sha256"));
                zip.putNextEntry(new ZipEntry("documents/"+key));
                zip.write(bytes);
                zip.closeEntry();
            }
            // This entry is absent if a document failed its authenticated integrity check.
            zip.putNextEntry(new ZipEntry("COMPLETE.txt"));
            zip.write("The JSON Lines files reference original files under documents/ by storage key.".getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
        }
    }

    public record Selection(UUID bundleId,UUID resumeId,int version) {}
    private record FileRef(String name,String key,String hash) {}
    static String filename(String title) {
        String clean=Objects.toString(title,"").replaceAll("[^\\p{L}\\p{N} _-]","").strip();
        return clean.substring(0,Math.min(65,clean.length()));
    }

    @PostMapping("/bundles/download")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public void download(Authentication auth,@RequestBody List<Selection> selection,HttpServletResponse response) throws IOException {
        UUID user=(UUID)auth.getPrincipal();
        if(selection==null || selection.isEmpty() || selection.size()>25) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var seen=new HashSet<UUID>();
        var files=new ArrayList<FileRef>();
        for(var item:selection) {
            if(item==null || item.bundleId()==null || !seen.add(item.bundleId())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            var file=jdbc.query("""
                SELECT v.storage_key,v.sha256,j.company,j.title FROM application_bundles b
                JOIN saved_jobs j ON j.id=b.job_id AND j.user_id=b.user_id
                JOIN resumes r ON r.id=b.resume_id AND r.user_id=b.user_id
                JOIN resume_versions v ON v.resume_id=r.id AND v.version_number=b.resume_version_number
                WHERE b.id=? AND b.user_id=? AND b.resume_id=? AND b.resume_version_number=?
                """,(rs,n)->new FileRef(filename(rs.getString(3))+"-"+filename(rs.getString(4))+"-v"+item.version()+".pdf",
                    rs.getString(1),rs.getString(2)),item.bundleId(),user,item.resumeId(),item.version());
            if(file.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            var ref=file.getFirst();
            if(!ref.key().endsWith(item.version()==1?"/original.pdf":"/export-v"+item.version()+".pdf"))
                throw new ResponseStatusException(HttpStatus.CONFLICT,"Export each selected version as PDF first.");
            files.add(ref);
        }
        try(var zip=archive(response,"applypilot-resumes")) {
            int index=0;
            for(var ref:files) {
                byte[] bytes=store.read(user,ref.key(),ref.hash());
                zip.putNextEntry(new ZipEntry(++index+"-"+ref.name()));
                zip.write(bytes);
                zip.closeEntry();
            }
            zip.putNextEntry(new ZipEntry("COMPLETE.txt"));
            zip.write((index+" exact PDF files").getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
        }
    }
}
