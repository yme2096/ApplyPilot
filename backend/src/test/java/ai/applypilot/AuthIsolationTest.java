package ai.applypilot;

import ai.applypilot.identity.AuthService;
import ai.applypilot.jobs.JobIngestionService;
import ai.applypilot.jobs.PublicJobDiscoveryService;
import ai.applypilot.resume.ResumeEntity;
import ai.applypilot.resume.ResumeRepository;
import ai.applypilot.resume.ResumeVersionEntity;
import ai.applypilot.resume.ResumeVersionRepository;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.*;
import org.springframework.test.context.ActiveProfiles;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.mockito.Mockito.doReturn;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class AuthIsolationTest {

    @LocalServerPort int port;
    @Autowired TestRestTemplate rest;
    @Autowired JdbcTemplate jdbc;
    @Autowired ResumeRepository resumes;
    @Autowired ResumeVersionRepository resumeVersions;
    @Value("${spring.mvc.async.request-timeout}") java.time.Duration asyncRequestTimeout;
    @MockitoSpyBean JobIngestionService ingestion;
    @MockitoSpyBean PublicJobDiscoveryService publicDiscovery;

    private String base() { return "http://localhost:" + port; }

    private HttpHeaders bearer(String token) {
        var h = new HttpHeaders();
        h.setBearerAuth(token);
        return h;
    }

    private String register(String email) {
        var body = new java.util.HashMap<String, String>();
        body.put("email", email);
        body.put("password", "SecurePassword123!");
        var resp = rest.postForEntity(base() + "/api/auth/register", body, AuthService.AuthResponse.class);
        assertThat(resp.getStatusCode().value()).isEqualTo(201);
        return resp.getBody().accessToken();
    }

    @Test void authenticated_public_job_discovery_returns_source_attributed_results() {
        String token = register("jobsearch_" + System.nanoTime() + "@test.com");
        var result = new PublicJobDiscoveryService.SearchResult("synthetic java", "Arbeitnow", "https://www.arbeitnow.com/remote-jobs",
                java.time.Instant.parse("2026-12-03T00:00:00Z"), false,
                java.util.List.of(new PublicJobDiscoveryService.PublicJob("Synthetic Engineer", "Example Lab", "Remote", "Build software", "2026-12-01", java.util.List.of("Java"), "https://www.arbeitnow.com/jobs/synthetic", "https://www.arbeitnow.com/remote-jobs")));
        doReturn(result).when(publicDiscovery).search("synthetic java", null);
        var headers = bearer(token); headers.setContentType(MediaType.APPLICATION_JSON);
        var response = rest.exchange(base() + "/api/jobs/discover", HttpMethod.POST,
                new HttpEntity<>(java.util.Map.of("query", "synthetic java"), headers), PublicJobDiscoveryService.SearchResult.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody().source()).isEqualTo("Arbeitnow");
        assertThat(response.getBody().jobs()).hasSize(1);
        assertThat(response.getBody().jobs().getFirst().applicationUrl()).isEqualTo("https://www.arbeitnow.com/jobs/synthetic");
        verify(publicDiscovery).search("synthetic java", null);
    }

    @Test void liveness_is_anonymous_and_does_not_depend_on_backing_services() {
        var response = rest.getForEntity(base() + "/api/live", String.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).contains("UP");
    }

    @Test void unauthenticated_profile_returns_401_or_403() {
        var resp = rest.getForEntity(base() + "/api/profile", String.class);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(resp.getBody()).contains("UNAUTHORIZED");
    }

    @Test void unauthenticated_resumes_returns_401_or_403() {
        var resp = rest.getForEntity(base() + "/api/resumes", String.class);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(resp.getBody()).contains("UNAUTHORIZED");
    }

    @Test void unauthenticated_records_returns_401_or_403() {
        var resp = rest.getForEntity(base() + "/api/profile/records/education", String.class);
        assertThat(resp.getStatusCode().value()).isIn(401, 403);
    }

    @Test void authenticated_user_gets_own_empty_profile() {
        String token = register("alice_" + System.nanoTime() + "@test.com");
        var resp = rest.exchange(base() + "/api/profile", HttpMethod.GET,
            new HttpEntity<>(bearer(token)), String.class);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.OK);
    }

    @Test void persistent_conversations_execute_only_owned_read_tools_and_delete_history_only() throws Exception {
        String emailA = "chatusera_" + System.nanoTime() + "@test.com";
        String tokenA = register(emailA);
        String tokenB = register("chatuserB_" + System.nanoTime() + "@test.com");
        var created = rest.exchange(base() + "/api/conversations", HttpMethod.POST,
            new HttpEntity<>(java.util.Map.of(), bearer(tokenA)), String.class);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        var json = new com.fasterxml.jackson.databind.ObjectMapper().readTree(created.getBody());
        String id = json.path("id").asText();

        var send = rest.exchange(base() + "/api/conversations/" + id + "/messages", HttpMethod.POST,
            new HttpEntity<>(java.util.Map.of("content", "List my resumes"), bearer(tokenA)), String.class);
        assertThat(send.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(send.getBody()).contains("list_resumes").contains("no resumes");

        var ownThread = rest.exchange(base() + "/api/conversations/" + id, HttpMethod.GET,
            new HttpEntity<>(bearer(tokenA)), String.class);
        assertThat(ownThread.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(ownThread.getBody()).contains("USER").contains("ASSISTANT").contains("List my resumes");
        var otherThread = rest.exchange(base() + "/api/conversations/" + id, HttpMethod.GET,
            new HttpEntity<>(bearer(tokenB)), String.class);
        assertThat(otherThread.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);

        var deleted = rest.exchange(base() + "/api/conversations/" + id, HttpMethod.DELETE,
            new HttpEntity<>(bearer(tokenA)), String.class);
        assertThat(deleted.getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM conversation_messages WHERE conversation_id=?", Integer.class, java.util.UUID.fromString(id))).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM users WHERE email=?", Integer.class, emailA)).isEqualTo(1);
    }

    @Test void chat_can_retrieve_exact_owned_resume_version_history_without_cross_user_disclosure() throws Exception {
        String email = "resumehistory_" + System.nanoTime() + "@test.com";
        String token = register(email);
        String otherToken = register("resumehistoryother_" + System.nanoTime() + "@test.com");
        var headers = bearer(token); headers.setContentType(MediaType.APPLICATION_JSON);
        var created = rest.exchange(base() + "/api/conversations", HttpMethod.POST, new HttpEntity<>(java.util.Map.of(), headers), String.class);
        String conversationId = new com.fasterxml.jackson.databind.ObjectMapper().readTree(created.getBody()).path("id").asText();
        java.util.UUID userId = jdbc.queryForObject("SELECT id FROM users WHERE email=?", java.util.UUID.class, email);
        var resume = resumes.save(new ResumeEntity(userId, "fictional-resume.pdf", userId + "/fictional-resume.pdf", "b".repeat(64), "application/pdf", 64));
        var version = new ResumeVersionEntity(resume.getId(), 1, userId + "/fictional-resume.pdf", "b".repeat(64));
        version.applyParsed("Fictional synthetic candidate evidence.", java.util.Map.of("fixture", true), java.util.List.of(java.util.Map.of("source", "synthetic")));
        resumeVersions.save(version);

        var own = rest.exchange(base() + "/api/conversations/" + conversationId + "/messages", HttpMethod.POST,
                new HttpEntity<>(java.util.Map.of("content", "Show the resume version history for " + resume.getId()), headers), String.class);
        assertThat(own.getStatusCode()).isEqualTo(HttpStatus.OK);
        var ownJson = new com.fasterxml.jackson.databind.ObjectMapper().readTree(own.getBody());
        assertThat(ownJson.path("toolExecutions").get(0).path("toolName").asText()).isEqualTo("get_resume_versions");
        assertThat(ownJson.path("toolExecutions").get(0).path("result").toString()).contains(resume.getId().toString(), "version", "b".repeat(64));

        var foreignConversation = rest.exchange(base() + "/api/conversations", HttpMethod.POST,
                new HttpEntity<>(java.util.Map.of(), bearer(otherToken)), String.class);
        String foreignConversationId = new com.fasterxml.jackson.databind.ObjectMapper().readTree(foreignConversation.getBody()).path("id").asText();
        var foreign = rest.exchange(base() + "/api/conversations/" + foreignConversationId + "/messages", HttpMethod.POST,
                new HttpEntity<>(java.util.Map.of("content", "Show the resume version history for " + resume.getId()), bearer(otherToken)), String.class);
        assertThat(foreign.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(foreign.getBody()).doesNotContain("get_resume_versions", "b".repeat(64), "fictional-resume.pdf");
    }

    @Test void async_stream_timeout_exceeds_configured_local_ai_provider_timeout() {
        assertThat(asyncRequestTimeout).isGreaterThan(java.time.Duration.ofMillis(90_000));
    }

    @Test void chat_selects_the_expected_profile_job_dashboard_and_followup_read_tools() throws Exception {
        String email = "chatintent_" + System.nanoTime() + "@test.com";
        String token = register(email);
        var headers = bearer(token); headers.setContentType(MediaType.APPLICATION_JSON);
        var profile = rest.exchange(base() + "/api/profile", HttpMethod.PUT, new HttpEntity<>(java.util.Map.of(
                "fullName", "Fictional Intent Candidate", "location", "Synthetic City", "graduationYear", 2028,
                "preferredRoles", java.util.List.of("Java Intern"), "preferredLocations", java.util.List.of("Remote")), headers), String.class);
        assertThat(profile.getStatusCode()).isEqualTo(HttpStatus.OK);
        var job = rest.exchange(base() + "/api/jobs", HttpMethod.POST, new HttpEntity<>(java.util.Map.of(
                "title", "Fictional Java Intern", "company", "Synthetic Intent Lab", "description", "Java and SQL",
                "jobUrl", "https://example.test/intent-" + System.nanoTime()), headers), String.class);
        assertThat(job.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        var conversation = rest.exchange(base() + "/api/conversations", HttpMethod.POST,
                new HttpEntity<>(java.util.Map.of(), headers), String.class);
        String id = new com.fasterxml.jackson.databind.ObjectMapper().readTree(conversation.getBody()).path("id").asText();
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        var expected = java.util.Map.of(
                "What information have I saved about myself?", "get_candidate_profile",
                "Which jobs have I saved?", "list_saved_jobs",
                "Show my application dashboard", "get_application_dashboard",
                "How many tracked applications do I have?", "get_application_dashboard",
                "Do I have any unread alerts?", "list_notifications",
                "Retrieve the followups on my applications.", "list_followups");
        for (var entry : expected.entrySet()) {
            var result = rest.exchange(base() + "/api/conversations/" + id + "/messages", HttpMethod.POST,
                    new HttpEntity<>(java.util.Map.of("content", entry.getKey()), headers), String.class);
            assertThat(result.getStatusCode()).as(entry.getKey()).isEqualTo(HttpStatus.OK);
            var execution = mapper.readTree(result.getBody()).path("toolExecutions").get(0);
            assertThat(execution.path("toolName").asText()).as(entry.getKey()).isEqualTo(entry.getValue());
            if (entry.getValue().equals("get_candidate_profile")) assertThat(execution.path("result").path("full_name").asText()).isEqualTo("Fictional Intent Candidate");
            if (entry.getValue().equals("list_saved_jobs")) assertThat(execution.path("result").toString()).contains("Synthetic Intent Lab");
        }
    }

    @Test void confirmed_chat_actions_are_owner_scoped_persistent_and_idempotent() throws Exception {
        String tokenA = register("chatactiona_" + System.nanoTime() + "@test.com");
        String tokenB = register("chatactionb_" + System.nanoTime() + "@test.com");
        var headers = bearer(tokenA); headers.setContentType(MediaType.APPLICATION_JSON);
        var created = rest.exchange(base() + "/api/conversations", HttpMethod.POST, new HttpEntity<>(java.util.Map.of(), headers), String.class);
        String conversationId = new com.fasterxml.jackson.databind.ObjectMapper().readTree(created.getBody()).path("id").asText();
        String actionKey = java.util.UUID.randomUUID().toString();
        var payload = java.util.Map.of("type", "IMPORT_JOB_URL", "actionKey", actionKey, "url", "https://jobs.example.test/synthetic");
        doReturn(new JobIngestionService.IngestResult("Structured URL", "https://jobs.example.test/synthetic", 0, 0, java.util.List.of(), "FAILED", "Synthetic stub result."))
                .when(ingestion).importStructuredJobUrl(any(), anyString());
        var first = rest.exchange(base() + "/api/conversations/" + conversationId + "/actions", HttpMethod.POST, new HttpEntity<>(payload, headers), String.class);
        assertThat(first.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(first.getBody()).contains("COMPLETED").contains("Synthetic stub result").contains("false");
        var retry = rest.exchange(base() + "/api/conversations/" + conversationId + "/actions", HttpMethod.POST, new HttpEntity<>(payload, headers), String.class);
        assertThat(retry.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(retry.getBody()).contains("true");
        verify(ingestion, times(1)).importStructuredJobUrl(any(), eq("https://jobs.example.test/synthetic"));
        var changed = new java.util.HashMap<>(payload); changed.put("url", "https://jobs.example.test/other");
        var conflict = rest.exchange(base() + "/api/conversations/" + conversationId + "/actions", HttpMethod.POST, new HttpEntity<>(changed, headers), String.class);
        assertThat(conflict.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        var foreign = rest.exchange(base() + "/api/conversations/" + conversationId + "/actions", HttpMethod.POST,
                new HttpEntity<>(payload, bearer(tokenB)), String.class);
        assertThat(foreign.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        var profileAction = java.util.Map.of("type", "UPDATE_PROFILE", "actionKey", java.util.UUID.randomUUID().toString(), "profileField", "location", "profileValue", "Synthetic City");
        var profileUpdate = rest.exchange(base() + "/api/conversations/" + conversationId + "/actions", HttpMethod.POST, new HttpEntity<>(profileAction, headers), String.class);
        assertThat(profileUpdate.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(profileUpdate.getBody()).contains("UPDATE_PROFILE").contains("location");
        var profile = rest.exchange(base() + "/api/profile", HttpMethod.GET, new HttpEntity<>(headers), String.class);
        assertThat(profile.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(profile.getBody()).contains("Synthetic City");
        var detail = rest.exchange(base() + "/api/conversations/" + conversationId, HttpMethod.GET, new HttpEntity<>(headers), String.class);
        assertThat(detail.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(detail.getBody()).contains("confirmedActions").contains(actionKey).contains("UPDATE_PROFILE");
    }

    @Test void confirmed_chat_tailoring_creates_a_new_version_from_exact_owned_source() throws Exception {
        String email = "chattailor_" + System.nanoTime() + "@test.com";
        String token = register(email);
        var headers = bearer(token); headers.setContentType(MediaType.APPLICATION_JSON);
        String conversationId = new com.fasterxml.jackson.databind.ObjectMapper().readTree(rest.exchange(base() + "/api/conversations", HttpMethod.POST,
                new HttpEntity<>(java.util.Map.of(), headers), String.class).getBody()).path("id").asText();
        String jobId = new com.fasterxml.jackson.databind.ObjectMapper().readTree(rest.exchange(base() + "/api/jobs", HttpMethod.POST,
                new HttpEntity<>(java.util.Map.of("title", "Synthetic Java Engineer", "company", "Example Lab", "description", "Java Spring SQL and team collaboration", "jobUrl", "https://example.test/tailor"), headers), String.class).getBody()).path("id").asText();
        var userId = jdbc.queryForObject("SELECT id FROM users WHERE email=?", java.util.UUID.class, email);
        var resume = resumes.save(new ResumeEntity(userId, "synthetic-tailor.pdf", userId + "/synthetic-tailor.pdf", "a".repeat(64), "application/pdf", 18));
        var source = new ResumeVersionEntity(resume.getId(), 1, userId + "/synthetic-tailor.pdf", "a".repeat(64));
        source.applyParsed("Synthetic candidate built a sample Java service.\nUsed SQL in a fictional project.", java.util.Map.of("synthetic", true), java.util.List.of(java.util.Map.of("source", "synthetic-test")));
        resumeVersions.save(source);

        var action = java.util.Map.of("type", "TAILOR_RESUME", "actionKey", java.util.UUID.randomUUID().toString(), "jobId", jobId,
                "resumeId", resume.getId().toString(), "resumeVersionNumber", 1);
        var response = rest.exchange(base() + "/api/conversations/" + conversationId + "/actions", HttpMethod.POST, new HttpEntity<>(action, headers), String.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).contains("TAILOR_RESUME", "resumeVersionNumber\":2", "Synthetic Java Engineer");
        var sourceAfter = resumeVersions.findByResumeIdAndVersionNumber(resume.getId(), 1).orElseThrow();
        var tailored = resumeVersions.findByResumeIdAndVersionNumber(resume.getId(), 2).orElseThrow();
        assertThat(sourceAfter.getExtractedText()).contains("sample Java service");
        assertThat(tailored.getExtractedText()).contains("sample Java service")
            .doesNotContain("TAILORED FOR:", "review all details", "HIGHLIGHTED EXPERIENCE");
        assertThat(tailored.getEvidence()).containsExactly(java.util.Map.of("source", "synthetic-test"));
        var replay = rest.exchange(base() + "/api/conversations/" + conversationId + "/actions", HttpMethod.POST, new HttpEntity<>(action, headers), String.class);
        assertThat(replay.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(replay.getBody()).contains("replayed\":true");
        assertThat(resumeVersions.findAllByResumeIdOrderByVersionNumberDesc(resume.getId())).hasSize(2);

        var answers = java.util.List.of(java.util.Map.of("question", "Why this role?", "answer", "Synthetic answer based on the source evidence.", "evidence", java.util.List.of(java.util.Map.of("resumeId", resume.getId(), "version", 1))));
        var bundleBody = new java.util.HashMap<String, Object>();
        bundleBody.put("jobId", jobId); bundleBody.put("resumeId", resume.getId()); bundleBody.put("resumeVersionNumber", 1);
        bundleBody.put("applicationAnswers", answers); bundleBody.put("status", "READY"); bundleBody.put("resumeVersionApproved", true);
        var bundleResponse = rest.exchange(base() + "/api/bundles", HttpMethod.POST, new HttpEntity<>(bundleBody, headers), String.class);
        assertThat(bundleResponse.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        String bundleId = new com.fasterxml.jackson.databind.ObjectMapper().readTree(bundleResponse.getBody()).path("id").asText();
        var approveBundle = new java.util.HashMap<String, Object>();
        approveBundle.put("status", "READY"); approveBundle.put("resumeId", resume.getId()); approveBundle.put("resumeVersionNumber", 1);
        approveBundle.put("applicationAnswers", answers); approveBundle.put("resumeVersionApproved", true);
        var readyBundle = rest.exchange(base() + "/api/bundles/" + bundleId, HttpMethod.PATCH, new HttpEntity<>(approveBundle, headers), String.class);
        assertThat(readyBundle.getStatusCode()).isEqualTo(HttpStatus.OK);
        var createApplication = java.util.Map.of("type", "CREATE_APPLICATION", "actionKey", java.util.UUID.randomUUID().toString(), "jobId", jobId, "bundleId", bundleId);
        var tracked = rest.exchange(base() + "/api/conversations/" + conversationId + "/actions", HttpMethod.POST, new HttpEntity<>(createApplication, headers), String.class);
        assertThat(tracked.getStatusCode()).isEqualTo(HttpStatus.OK);
        var trackedJson = new com.fasterxml.jackson.databind.ObjectMapper().readTree(tracked.getBody()).path("result");
        assertThat(trackedJson.path("resume_id").asText()).isEqualTo(resume.getId().toString());
        assertThat(trackedJson.path("resume_version_number").asInt()).isEqualTo(1);
        assertThat(trackedJson.path("answer_snapshot").toString()).contains("Synthetic answer based on the source evidence.");
        String applicationId = trackedJson.path("id").asText();
        var submittedWithoutConfirmation = java.util.Map.of("type", "UPDATE_APPLICATION_STATUS", "actionKey", java.util.UUID.randomUUID().toString(), "applicationId", applicationId, "status", "APPLIED");
        var blockedApplied = rest.exchange(base() + "/api/conversations/" + conversationId + "/actions", HttpMethod.POST, new HttpEntity<>(submittedWithoutConfirmation, headers), String.class);
        assertThat(blockedApplied.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        var confirmSubmitted = java.util.Map.of("type", "UPDATE_APPLICATION_STATUS", "actionKey", java.util.UUID.randomUUID().toString(), "applicationId", applicationId, "status", "APPLIED", "candidateConfirmedApplied", true);
        var applied = rest.exchange(base() + "/api/conversations/" + conversationId + "/actions", HttpMethod.POST, new HttpEntity<>(confirmSubmitted, headers), String.class);
        assertThat(applied.getStatusCode()).as(applied.getBody()).isEqualTo(HttpStatus.OK);
        assertThat(applied.getBody()).contains("APPLIED");
    }

    @Test void streaming_chat_stays_available_when_gemini_is_disabled() throws Exception {
        String token = register("chatstream_" + System.nanoTime() + "@test.com");
        var headers = bearer(token); headers.setContentType(MediaType.APPLICATION_JSON);
        var created = rest.exchange(base() + "/api/conversations", HttpMethod.POST,
            new HttpEntity<>(java.util.Map.of(), headers), String.class);
        String id = new com.fasterxml.jackson.databind.ObjectMapper().readTree(created.getBody()).path("id").asText();
        var status = rest.exchange(base() + "/api/conversations/ai-status", HttpMethod.GET,
            new HttpEntity<>(headers), String.class);
        assertThat(status.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(status.getBody()).contains("\"geminiAvailable\":false");
        var streamHeaders = new HttpHeaders(); streamHeaders.putAll(headers); streamHeaders.setAccept(java.util.List.of(MediaType.TEXT_EVENT_STREAM));
        var streamed = rest.exchange(base() + "/api/conversations/" + id + "/stream", HttpMethod.POST,
            new HttpEntity<>(java.util.Map.of("content", "List my resumes"), streamHeaders), String.class);
        assertThat(streamed.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(streamed.getHeaders().getContentType().toString()).startsWith(MediaType.TEXT_EVENT_STREAM_VALUE);
        assertThat(streamed.getBody()).contains("event: start", "event: delta", "event: done", "no resumes");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM conversation_messages WHERE conversation_id=?", Integer.class, java.util.UUID.fromString(id))).isEqualTo(2);
    }

    @Test void disabled_ai_chat_reads_dashboard_followups_notifications_and_certifications_locally() throws Exception {
        String token = register("chatlocaltools_" + System.nanoTime() + "@test.com");
        var headers = bearer(token); headers.setContentType(MediaType.APPLICATION_JSON);
        var created = rest.exchange(base() + "/api/conversations", HttpMethod.POST,
                new HttpEntity<>(java.util.Map.of(), headers), String.class);
        String id = new com.fasterxml.jackson.databind.ObjectMapper().readTree(created.getBody()).path("id").asText();
        var streamHeaders = new HttpHeaders(); streamHeaders.putAll(headers); streamHeaders.setAccept(java.util.List.of(MediaType.TEXT_EVENT_STREAM));
        for (String prompt : java.util.List.of("Show my application dashboard", "List my follow-ups", "Show my notifications", "List my certifications")) {
            var response = rest.exchange(base() + "/api/conversations/" + id + "/stream", HttpMethod.POST,
                    new HttpEntity<>(java.util.Map.of("content", prompt), streamHeaders), String.class);
            assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
            assertThat(response.getBody()).contains("event: done");
        }
        var job = rest.exchange(base() + "/api/jobs", HttpMethod.POST,
                new HttpEntity<>(java.util.Map.of("title", "Synthetic Backend Engineer", "company", "Example Lab", "description", "Requires Java and SQL", "jobUrl", "https://example.test/jobs/1"), headers), String.class);
        assertThat(job.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        String jobId = new com.fasterxml.jackson.databind.ObjectMapper().readTree(job.getBody()).path("id").asText();
        var match = rest.exchange(base() + "/api/conversations/" + id + "/stream", HttpMethod.POST,
                new HttpEntity<>(java.util.Map.of("content", "Analyze eligibility for job " + jobId), streamHeaders), String.class);
        assertThat(match.getStatusCode()).isEqualTo(HttpStatus.OK);
        var detail = rest.exchange(base() + "/api/conversations/" + id, HttpMethod.GET, new HttpEntity<>(headers), String.class);
        assertThat(detail.getBody()).contains("analyze_saved_job", "eligibilityStatus", "matchingRequirements", "missingRequirements");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM conversation_tool_executions WHERE conversation_id=? AND status='SUCCEEDED'", Integer.class, java.util.UUID.fromString(id))).isEqualTo(5);
    }

    @Test void interview_prep_routes_are_retired_without_removing_application_records() {
        String token = register("retiredfeature_" + System.nanoTime() + "@test.com");
        String id = java.util.UUID.randomUUID().toString();
        var prep = rest.exchange(base() + "/api/applications/" + id + "/interview-prep", HttpMethod.GET,
            new HttpEntity<>(bearer(token)), String.class);
        assertThat(prep.getStatusCode()).isEqualTo(HttpStatus.GONE);
        assertThat(prep.getBody()).contains("outside the active ApplyPilot product scope");
        var questions = rest.exchange(base() + "/api/jobs/" + id + "/questions", HttpMethod.GET,
            new HttpEntity<>(bearer(token)), String.class);
        assertThat(questions.getStatusCode()).isEqualTo(HttpStatus.GONE);
    }

    @Test void authenticated_user_can_save_profile() {
        String token = register("bob_" + System.nanoTime() + "@test.com");
        var body = new java.util.HashMap<String, Object>();
        body.put("fullName", "Bob Test");
        body.put("phone", "1234567890");
        body.put("location", "Remote");
        body.put("preferredRoles", java.util.List.of("Engineer"));
        body.put("preferredLocations", java.util.List.of("Remote"));
        var resp = rest.exchange(base() + "/api/profile", HttpMethod.PUT,
            new HttpEntity<>(body, bearer(token)), String.class);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(resp.getBody()).contains("Bob Test");
    }

    @Test void two_users_each_see_only_own_profile() {
        String tokenA = register("userA_" + System.nanoTime() + "@test.com");
        String tokenB = register("userB_" + System.nanoTime() + "@test.com");

        // Save Alice's profile
        var bodyA = new java.util.HashMap<String, Object>();
        bodyA.put("fullName", "Alice Unique");
        bodyA.put("preferredRoles", java.util.List.of());
        bodyA.put("preferredLocations", java.util.List.of());
        rest.exchange(base() + "/api/profile", HttpMethod.PUT,
            new HttpEntity<>(bodyA, bearer(tokenA)), String.class);

        // Bob reads his own profile — must NOT contain Alice's name
        var respB = rest.exchange(base() + "/api/profile", HttpMethod.GET,
            new HttpEntity<>(bearer(tokenB)), String.class);
        assertThat(respB.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(respB.getBody()).doesNotContain("Alice Unique");
    }

    @Test void invalid_token_returns_401_or_403() {
        var h = new HttpHeaders();
        h.setBearerAuth("totally.invalid.token");
        var resp = rest.exchange(base() + "/api/profile", HttpMethod.GET,
            new HttpEntity<>(h), String.class);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(resp.getBody()).contains("UNAUTHORIZED");
    }

    @Test void unknown_record_kind_returns_404_with_valid_token() {
        String token = register("rectest_" + System.nanoTime() + "@test.com");
        var resp = rest.exchange(base() + "/api/profile/records/unknownkind", HttpMethod.GET,
            new HttpEntity<>(bearer(token)), String.class);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test void resume_upload_bad_content_type_returns_400_or_415() {
        String token = register("upload_" + System.nanoTime() + "@test.com");
        // Send non-multipart body to the multipart endpoint
        var h = bearer(token);
        h.setContentType(MediaType.APPLICATION_JSON);
        var resp = rest.exchange(base() + "/api/resumes", HttpMethod.POST,
            new HttpEntity<>("{}", h), String.class);
        assertThat(resp.getStatusCode().value()).isIn(400, 415);
    }

    @Test void password_reset_request_without_smtp_returns_503() {
        var body = new java.util.HashMap<String, String>();
        body.put("email", "any@test.com");
        var resp = rest.postForEntity(base() + "/api/auth/password-reset/request", body, String.class);
        // The service rejects unconfigured SMTP with a controlled 503. The /error dispatch
        // must retain that status instead of being replaced by an authentication 403.
        assertThat(resp.getStatusCode().value()).isEqualTo(503);
    }

    @Test void duplicate_registration_returns_409() {
        String email = "dup_" + System.nanoTime() + "@test.com";
        register(email);
        var body = new java.util.HashMap<String, String>();
        body.put("email", email);
        body.put("password", "SecurePassword123!");
        var resp = rest.postForEntity(base() + "/api/auth/register", body, String.class);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
    }

    @Test void job_saving_and_user_isolation() {
        String tokenA = register("jobuserA_" + System.nanoTime() + "@test.com");
        String tokenB = register("jobuserB_" + System.nanoTime() + "@test.com");

        // User A saves a job
        var saveBody = new java.util.HashMap<String, Object>();
        saveBody.put("title", "Senior Backend Engineer");
        saveBody.put("company", "TechCorp");
        saveBody.put("location", "Remote");
        saveBody.put("description", "Requires Java, Spring Boot, PostgreSQL, Docker, and REST APIs.");
        saveBody.put("source", "Direct Application");

        var postResp = rest.exchange(base() + "/api/jobs", HttpMethod.POST,
            new HttpEntity<>(saveBody, bearer(tokenA)), ai.applypilot.jobs.JobController.JobDto.class);
        assertThat(postResp.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(postResp.getBody().title()).isEqualTo("Senior Backend Engineer");
        assertThat(postResp.getBody().matchScore()).isNotNull();

        var questions = rest.exchange(base() + "/api/jobs/" + postResp.getBody().id() + "/questions", HttpMethod.GET,
            new HttpEntity<>(bearer(tokenA)), String.class);
        assertThat(questions.getStatusCode()).isEqualTo(HttpStatus.GONE);

        // User A lists jobs and sees it
        var listA = rest.exchange(base() + "/api/jobs", HttpMethod.GET,
            new HttpEntity<>(bearer(tokenA)), String.class);
        assertThat(listA.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(listA.getBody()).contains("Senior Backend Engineer");

        // User B lists jobs and sees an empty list (isolation verified!)
        var listB = rest.exchange(base() + "/api/jobs", HttpMethod.GET,
            new HttpEntity<>(bearer(tokenB)), String.class);
        assertThat(listB.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(listB.getBody()).doesNotContain("Senior Backend Engineer");
    }

    @Test void job_match_analysis_endpoint() {
        String token = register("analyzer_" + System.nanoTime() + "@test.com");
        var req = new java.util.HashMap<String, String>();
        req.put("title", "Java Engineer");
        req.put("location", "Remote");
        req.put("description", "Looking for Java and PostgreSQL experience.");

        var resp = rest.exchange(base() + "/api/jobs/analyze", HttpMethod.POST,
            new HttpEntity<>(req, bearer(token)), String.class);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(resp.getBody()).contains("score");
        assertThat(resp.getBody()).contains("roleAlignment");
    }

    @Test void answer_draft_returns_controlled_response_when_local_ai_is_disabled() {
        String email = "answerdraft_" + System.nanoTime() + "@test.com";
        String token = register(email);
        java.util.UUID userId = jdbc.queryForObject("SELECT id FROM users WHERE email=?", java.util.UUID.class, email);
        java.util.UUID resumeId = java.util.UUID.randomUUID();
        jdbc.update("INSERT INTO resumes(id,user_id,original_filename,storage_key,sha256,content_type,size_bytes) VALUES(?,?,?,?,?,?,?)",
            resumeId, userId, "evidence.pdf", "test/evidence.pdf", "0".repeat(64), "application/pdf", 10L);
        jdbc.update("INSERT INTO resume_versions(resume_id,version_number,storage_key,sha256,extracted_text,structured_data,evidence) VALUES(?,?,?,?,?,?,?)",
            resumeId, 1, "test/evidence.pdf", "0".repeat(64), "Built a parser using Java and Python", "{}", "[]");

        var evidence = java.util.Map.of("sourceType", "resume", "sourceId", resumeId.toString(),
            "version", 1, "excerpt", "Built a parser using Java and Python");
        var body = new java.util.HashMap<String, Object>();
        body.put("question", "Describe your parser experience");
        body.put("evidence", java.util.List.of(evidence));
        var resp = rest.exchange(base() + "/api/answer-library/draft", HttpMethod.POST,
            new HttpEntity<>(body, bearer(token)), String.class);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        assertThat(resp.getBody()).contains("Local AI is disabled");
    }

    @Test void ingestion_anti_ssrf_and_linkedin_protection() {
        String token = register("ingestsec_" + System.nanoTime() + "@test.com");

        // Reject private addresses even when encoded as noncanonical IP literals.
        for (String unsafeUrl : java.util.List.of(
            "http://127.0.0.1:8080/admin",
            "http://2130706433/admin",
            "http://10.2.3.4/jobs",
            "http://[::1]/admin",
            "https://user@127.0.0.1/jobs",
            "https://company.internal/jobs"
        )) {
            var badReq = new java.util.HashMap<String, String>();
            badReq.put("urlOrToken", unsafeUrl);
            var badResp = rest.exchange(base() + "/api/jobs/import/url", HttpMethod.POST,
                new HttpEntity<>(badReq, bearer(token)), String.class);
            assertThat(badResp.getStatusCode()).as(unsafeUrl).isEqualTo(HttpStatus.BAD_REQUEST);
        }

        // Attempt restricted LinkedIn scraping
        var liReq = new java.util.HashMap<String, String>();
        liReq.put("urlOrToken", "https://www.linkedin.com/jobs/view/123456");
        var liResp = rest.exchange(base() + "/api/jobs/import/url", HttpMethod.POST,
            new HttpEntity<>(liReq, bearer(token)), String.class);
        assertThat(liResp.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    }

    @Test void application_bundle_creation_and_isolation() {
        String tokenA = register("bundleuserA_" + System.nanoTime() + "@test.com");
        String tokenB = register("bundleuserB_" + System.nanoTime() + "@test.com");

        // User A saves a job first
        var jobReq = new java.util.HashMap<String, Object>();
        jobReq.put("title", "Frontend Architect");
        jobReq.put("company", "DesignSystem Inc");
        var jobResp = rest.exchange(base() + "/api/jobs", HttpMethod.POST,
            new HttpEntity<>(jobReq, bearer(tokenA)), ai.applypilot.jobs.JobController.JobDto.class);
        assertThat(jobResp.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        java.util.UUID jobId = jobResp.getBody().id();

        // User A creates an application bundle for the job
        var bundleReq = new java.util.HashMap<String, Object>();
        bundleReq.put("jobId", jobId);
        bundleReq.put("notes", "Prepared initial candidate profile answers");
        bundleReq.put("applicationAnswers", java.util.List.of(
            java.util.Map.of("question", "Years of React experience", "answer", "5+ years", "category", "Frontend")
        ));

        var bResp = rest.exchange(base() + "/api/bundles", HttpMethod.POST,
            new HttpEntity<>(bundleReq, bearer(tokenA)), String.class);
        assertThat(bResp.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(bResp.getBody()).contains("Frontend Architect");
        assertThat(bResp.getBody()).contains("DRAFT");
        assertThat(bResp.getBody()).contains("Years of React experience");

        // User A lists bundles
        var listA = rest.exchange(base() + "/api/bundles", HttpMethod.GET,
            new HttpEntity<>(bearer(tokenA)), String.class);
        assertThat(listA.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(listA.getBody()).contains("Frontend Architect");

        // User B lists bundles - must be isolated (empty list)
        var listB = rest.exchange(base() + "/api/bundles", HttpMethod.GET,
            new HttpEntity<>(bearer(tokenB)), String.class);
        assertThat(listB.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(listB.getBody()).doesNotContain("Frontend Architect");
    }

    @Test void bulk_bundle_endpoint_requires_authentication_and_valid_batch() {
        var anonymous = rest.postForEntity(base() + "/api/bundles/bulk", java.util.Map.of("items", java.util.List.of()), String.class);
        assertThat(anonymous.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);

        String token = register("bulkuser_" + System.nanoTime() + "@test.com");
        var emptyBatch = rest.exchange(base() + "/api/bundles/bulk", HttpMethod.POST,
            new HttpEntity<>(java.util.Map.of("items", java.util.List.of()), bearer(token)), String.class);
        assertThat(emptyBatch.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(emptyBatch.getBody()).contains("between 1 and 25 jobs");
    }
}
