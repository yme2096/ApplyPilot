package ai.applypilot.jobs;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

class PublicJobDiscoveryServiceTest {
    @Test void distinguishesExplicitClientFromTheLeverBoard() {
        assertEquals("Covlant (via weekdayworks)",PublicJobDiscoveryService.leverCompany(
            "This role is for one of our clients Company Name: Covlant Industry: Software Development", "weekdayworks"));
        assertEquals("acme",PublicJobDiscoveryService.leverCompany("Build Java services", "acme"));
        assertEquals("Example Labs (via board)",PublicJobDiscoveryService.leverCompany(
            "Company Name: Example Labs\nLocation: India", "board"));
    }
    @Test void deduplicatesTrackingLinksWithoutDroppingPostingIdentifiers() {
        assertEquals("https://jobs.example.org/apply?job=42",PublicJobDiscoveryService.canonicalJobUrl(
            "https://JOBS.example.org/apply/?job=42&utm_source=feed#section"));
        assertNotEquals(PublicJobDiscoveryService.canonicalJobUrl("https://jobs.example.org/apply?job=42"),
            PublicJobDiscoveryService.canonicalJobUrl("https://jobs.example.org/apply?job=43"));
    }
    @Test void acceptsDottedAshbyBoardAndRejectsPrivateApplicationHosts() throws Exception {
        var discovery=serviceWithoutServer();
        var source=discovery.resolveBoard("https://jobs.ashbyhq.com/Abnormal.ai");
        assertEquals("https://api.ashbyhq.com/posting-api/job-board/Abnormal.ai?includeCompensation=true",source.apiUrl().toString());
        var root=new ObjectMapper().readTree("""
          {"jobs":[{"title":"Software Engineer","isListed":true,"jobUrl":"https://jobs.ashbyhq.com/Abnormal.ai/abc","location":"Bengaluru"},
                    {"title":"Private","isListed":true,"jobUrl":"https://127.0.0.1/private"},
                    {"title":"Unlisted","isListed":false,"jobUrl":"https://jobs.ashbyhq.com/Abnormal.ai/hidden"}]}
          """);
        var jobs=discovery.parseAshby(root,source);
        assertEquals(1,jobs.size());
        assertEquals("Abnormal.ai",jobs.getFirst().company());
    }
    @Test void ashbyOnlyIncludesListedOfficialLinksAndExplicitCompensation() throws Exception {
        var mapper=new ObjectMapper();
        var service=serviceWithoutServer();
        var source=service.resolveBoard("https://jobs.ashbyhq.com/example");
        var root=mapper.readTree("""
          {"jobs":[
            {"title":"Backend Engineer","isListed":true,"jobUrl":"https://jobs.ashbyhq.com/example/123",
             "location":"India","descriptionPlain":"Required: Java","shouldDisplayCompensationOnJobPostings":true,
             "compensation":{"scrapeableCompensationSalarySummary":"INR 100"}},
            {"title":"Hidden","isListed":false,"jobUrl":"https://jobs.ashbyhq.com/example/456"},
            {"title":"Unsafe","isListed":true,"jobUrl":"https://attacker.example/job"}]}
          """);
        var jobs=service.parseAshby(root,source);
        assertEquals(1,jobs.size());
        assertEquals("INR 100",jobs.getFirst().salary());
    }
    @Test void excludesSchoolOnlyInternshipsWithoutExcludingUniversityRoles() {
        assertTrue(PublicJobDiscoveryService.schoolOnly("High School Internship, Software Engineering",""));
        assertTrue(PublicJobDiscoveryService.schoolOnly("Software Intern","Applicants must be high school students."));
        assertFalse(PublicJobDiscoveryService.schoolOnly("Software Engineering Intern","Currently enrolled at a university."));
    }
    private HttpServer server;

    @AfterEach void stopServer() { if (server != null) server.stop(0); }

    @Test void filtersPublicFeedLocallyAndReturnsAttribution() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        start("{\"data\":[{" +
                "\"title\":\"Java Engineer\",\"company_name\":\"Example GmbH\",\"location\":\"Remote\",\"description\":\"Build Java services\",\"created_at\":\"2026-12-01\",\"tags\":[\"Java\"],\"url\":\"https://www.arbeitnow.com/jobs/one\"},{" +
                "\"title\":\"Product Designer\",\"company_name\":\"Other Co\",\"location\":\"Berlin\",\"description\":\"Design products\",\"url\":\"https://www.arbeitnow.com/jobs/two\"}]}", calls);
        var result = service().search("Java remote");
        assertEquals(1, calls.get());
        assertEquals(1, result.jobs().size());
        assertEquals("Java Engineer", result.jobs().getFirst().title());
        assertEquals("Arbeitnow", result.source());
        assertEquals("https://www.arbeitnow.com/jobs/one", result.jobs().getFirst().applicationUrl());
        assertFalse(result.stale());
    }

    @Test void rejectsContactInformationWithoutCallingPublicSource() {
        AtomicInteger calls = new AtomicInteger();
        assertDoesNotThrow(() -> start("{\"data\":[]}", calls));
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> service().search("candidate@example.test Java"));
        assertEquals(0, calls.get());
    }

    @Test void malformedFeedReturnsControlledUnavailableError() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        start("{\"data\":{}}", calls);
        var error = assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> service().search("engineer"));
        assertEquals(503, error.getStatusCode().value());
    }

    @Test void acceptsCurrentLargeFeedButStillRejectsResponsesAboveHardLimit() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        String listing = "{\"data\":[{\"title\":\"Java Engineer\",\"url\":\"https://jobs.example.org/1\"}]}";
        start(listing + " ".repeat(2_000_001), calls);
        assertEquals(1, service().search("Java").jobs().size());

        stopServer();
        server = null;
        String oversized = listing + " ".repeat(12_000_001);
        start(oversized, calls);
        var error = assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> service().search("Java"));
        assertEquals(503, error.getStatusCode().value());
    }

    @Test void resolvesOnlyOfficialPublicGreenhouseAndLeverBoardUrls() {
        var service = serviceWithoutServer();
        var greenhouse = service.resolveBoard("https://boards.greenhouse.io/acme?source=private-token");
        assertEquals(PublicJobDiscoveryService.FeedKind.GREENHOUSE, greenhouse.kind());
        assertEquals("https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true", greenhouse.apiUrl().toString());
        assertEquals("https://boards.greenhouse.io/acme", greenhouse.sourceUrl());
        var lever = service.resolveBoard("https://jobs.eu.lever.co/acme");
        assertEquals(PublicJobDiscoveryService.FeedKind.LEVER, lever.kind());
        assertEquals("https://api.eu.lever.co/v0/postings/acme?mode=json", lever.apiUrl().toString());
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> service.resolveBoard("http://127.0.0.1:5432/private"));
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> service.resolveBoard("https://boards.greenhouse.io.attacker.invalid/acme"));
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> service.resolveBoard("https://boards.greenhouse.io/user@acme"));
    }

    @Test void mapsGreenhouseAndLeverOfficialResponsesToSourceAttributedListings() throws Exception {
        var service = serviceWithoutServer();
        var greenhouseSource = service.resolveBoard("https://boards.greenhouse.io/acme");
        var gh = new ObjectMapper().readTree("""
          {"jobs":[{"id":42,"title":"Java Intern","absolute_url":"https://boards.greenhouse.io/acme/jobs/42","updated_at":"2026-12-01T00:00:00Z","location":{"name":"India, Remote"},"content":"<p>Java backend internship</p>"}]}
          """);
        var ghJobs = service.parseGreenhouse(gh, greenhouseSource);
        assertEquals(1, ghJobs.size());
        assertEquals("Java backend internship", ghJobs.getFirst().description());
        assertEquals("acme", ghJobs.getFirst().company());
        assertEquals("https://boards.greenhouse.io/acme", ghJobs.getFirst().sourceUrl());

        var leverSource = service.resolveBoard("https://jobs.lever.co/acme");
        var lever = new ObjectMapper().readTree("""
          [{"text":"Backend Intern","hostedUrl":"https://jobs.lever.co/acme/123","applyUrl":"https://jobs.lever.co/acme/123/apply","createdAt":1796083200000,"categories":{"location":"India / Remote","team":"Engineering","commitment":"Internship"},"descriptionPlain":"Build backend services"}]
          """);
        var leverJobs = service.parseLever(lever, leverSource);
        assertEquals(1, leverJobs.size());
        assertEquals("Backend Intern", leverJobs.getFirst().title());
        assertEquals("acme", leverJobs.getFirst().company());
        assertTrue(leverJobs.getFirst().tags().contains("Internship"));
        assertEquals("https://jobs.lever.co/acme", leverJobs.getFirst().sourceUrl());
    }

    @Test void mapsOnlyPublicSmartRecruitersPostingsAndRejectsOtherHosts() throws Exception {
        var service = serviceWithoutServer();
        var source = service.resolveBoard("https://careers.smartrecruiters.com/Visa");
        assertEquals("https://api.smartrecruiters.com/v1/companies/Visa/postings?destination=PUBLIC&limit=100", source.apiUrl().toString());
        var data = new ObjectMapper().readTree("""
            {"content":[
              {"id":"123","visibility":"PUBLIC","name":"Java Intern","company":{"name":"Visa"},"location":{"fullLocation":"India"},"typeOfEmployment":{"label":"Internship"}},
              {"id":"456","visibility":"INTERNAL","name":"Private"},
              {"id":"../secret","visibility":"PUBLIC","name":"Invalid"}]}
            """);
        var jobs = service.parseSmartRecruiters(data, source);
        assertEquals(1, jobs.size());
        assertEquals("Visa", jobs.getFirst().company());
        assertEquals("https://jobs.smartrecruiters.com/Visa/123", jobs.getFirst().applicationUrl());
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
            () -> service.resolveBoard("https://careers.smartrecruiters.com.evil.invalid/Visa"));
    }

    @Test void curatedSearchRejectsUnsupportedRolesAndUnconfiguredSources() {
        var service=serviceWithoutServer();
        var invalid=assertThrows(org.springframework.web.server.ResponseStatusException.class,
            () -> service.searchCurated("private candidate email",""));
        assertEquals(400,invalid.getStatusCode().value());
        var unavailable=assertThrows(org.springframework.web.server.ResponseStatusException.class,
            () -> service.searchCurated("java","Bangalore"));
        assertEquals(503,unavailable.getStatusCode().value());
    }

    @Test void retainsLeverQualificationListsAndGreenhouseEscapedRequirements() throws Exception {
        var discovery=serviceWithoutServer();
        var mapper=new ObjectMapper();
        var gh=discovery.parseGreenhouse(mapper.readTree("""
            {"jobs":[{"title":"SDE Intern","absolute_url":"https://boards.greenhouse.io/company/jobs/1",
              "content":"&lt;p&gt;Java &amp;amp; C++&lt;/p&gt;","validThrough":"2020-01-01"}]}
            """),discovery.resolveBoard("https://boards.greenhouse.io/company")).getFirst();
        assertEquals("Java & C++",gh.description());
        assertTrue(gh.expired());
        assertTrue(JobIngestionService.extractSkills(gh.description()).get("required").contains("C++"));
        var lever=discovery.parseLever(mapper.readTree("""
            [{"text":"Developer","hostedUrl":"https://jobs.lever.co/company/1","categories":{"location":"Bengaluru","commitment":"Internship"},
             "workplaceType":"remote","descriptionPlain":"Build software",
             "lists":[{"text":"Requirements","content":"<li>Graduating in 2027.</li><li>Java</li>"}]}]
            """),discovery.resolveBoard("https://jobs.lever.co/company")).getFirst();
        assertTrue(PublicJobDiscoveryService.internship(lever));
        assertTrue(PublicJobDiscoveryService.locationMatches(lever.location(),"Remote"));
        assertTrue(PublicJobDiscoveryService.locationMatches(lever.location(),"Bangalore"));
        assertTrue(lever.description().replaceAll("\\s+"," ").contains("Requirements Graduating in 2027. Java"));
        assertTrue(JobMatchService.excludesGraduationYear(lever.title(),lever.description(),2028));
    }

    @Test void publicSearchMatchesJobTypeAndSkillBoundaries() throws Exception {
        start("""
          {"data":[{"title":"Java Intern","location":"Bengaluru","url":"https://example.org/first"},
                   {"title":"JavaScript Internship","location":"Bangalore","url":"https://example.org/second"},
                   {"title":"Internal Java Engineer","location":"Bengaluru","url":"https://example.org/third"}]}
          """,new AtomicInteger());
        var result=service().search("Java internship Bangalore");
        assertEquals(1,result.jobs().size());
        assertEquals("Java Intern",result.jobs().getFirst().title());
    }

    private void start(String body, AtomicInteger calls) throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/jobs", exchange -> {
            calls.incrementAndGet();
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
    }

    private PublicJobDiscoveryService service() {
        URI endpoint = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/jobs");
        return new PublicJobDiscoveryService(new ObjectMapper(), HttpClient.newHttpClient(), endpoint);
    }

    private PublicJobDiscoveryService serviceWithoutServer() {
        return new PublicJobDiscoveryService(new ObjectMapper(), HttpClient.newHttpClient(), URI.create("https://www.arbeitnow.com/api/job-board-api"));
    }
}
