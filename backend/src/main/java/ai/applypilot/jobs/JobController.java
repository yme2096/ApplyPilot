package ai.applypilot.jobs;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

@RestController
@RequestMapping("/api/jobs")
public class JobController {

    private final SavedJobRepository repo;
    private final JobMatchService matchService;
    private final JobIngestionService ingestionService;
    private final JobIngestionLogRepository logRepo;
    private final PublicJobDiscoveryService publicDiscovery;

    public JobController(SavedJobRepository repo, JobMatchService matchService,
                         JobIngestionService ingestionService, JobIngestionLogRepository logRepo,
                         PublicJobDiscoveryService publicDiscovery) {
        this.repo = repo;
        this.matchService = matchService;
        this.ingestionService = ingestionService;
        this.logRepo = logRepo;
        this.publicDiscovery = publicDiscovery;
    }

    private UUID owner(Authentication a) {
        return (UUID) a.getPrincipal();
    }

    public record JobDto(
        UUID id,
        String title,
        String company,
        String location,
        String jobUrl,
        String description,
        String source,
        String externalJobId,
        String jobType,
        List<String> requiredSkills,
        List<String> preferredSkills,
        Instant postedAt,
        Instant deadlineAt,
        BigDecimal matchScore,
        String notes,
        String status,
        Instant savedAt,
        Instant updatedAt
    ) {
        public static JobDto from(SavedJob j) {
            return new JobDto(
                j.getId(),
                j.getTitle(),
                j.getCompany(),
                j.getLocation(),
                j.getJobUrl(),
                j.getDescription(),
                j.getSource(),
                j.getExternalJobId(),
                j.getJobType(),
                j.getRequiredSkills(),
                j.getPreferredSkills(),
                j.getPostedAt(),
                j.getDeadlineAt(),
                j.getMatchScore(),
                j.getNotes(),
                j.getStatus(),
                j.getSavedAt(),
                j.getUpdatedAt()
            );
        }
    }

    public record SaveRequest(
        @NotBlank @Size(max = 255) String title,
        @Size(max = 255) String company,
        @Size(max = 255) String location,
        @Size(max = 2000) String jobUrl,
        @Size(max = 30000) String description,
        @Size(max = 80) String source,
        @Size(max = 5000) String notes,
        String jobType,
        List<String> requiredSkills,
        List<String> preferredSkills,
        Instant deadlineAt
    ) {}

    public record UpdateRequest(
        @Size(max = 255) String title,
        @Size(max = 255) String company,
        @Size(max = 255) String location,
        @Size(max = 5000) String notes,
        @Pattern(regexp = "saved|applied|interviewing|offered|rejected|withdrawn") String status,
        Instant deadlineAt
    ) {}

    public record AnalyzeRequest(
        @NotBlank @Size(max = 255) String title,
        @Size(max = 255) String location,
        @Size(max = 30000) String description
    ) {}

    public record ImportRequest(@NotBlank String urlOrToken) {}
    public record CompanyResearchRequest(@NotBlank @Size(max = 2000) String companyPageUrl) {}

    @GetMapping
    public List<JobDto> list(Authentication a, @RequestParam(required = false) String status) {
        if (status != null && !status.isBlank()) {
            return repo.findAllByUserIdAndStatusOrderBySavedAtDesc(owner(a), status).stream().map(JobDto::from).toList();
        }
        return repo.findAllByUserIdOrderBySavedAtDesc(owner(a)).stream().map(JobDto::from).toList();
    }

    public record DiscoverRequest(@NotBlank @Size(min=2,max=100) String query, @Size(max=2000) String boardUrl) {}

    @PostMapping("/discover")
    public PublicJobDiscoveryService.SearchResult discover(@Valid @RequestBody DiscoverRequest request) {
        return publicDiscovery.search(request.query(), request.boardUrl());
    }

    public record CuratedDiscoverRequest(@NotBlank @Size(max=20) String role, @Size(max=80) String location, Boolean internshipsOnly, Integer graduationYear) {}
    public record CuratedDiscoveryResult(PublicJobDiscoveryService.SearchResult search,
                                         java.util.Map<String,JobMatchService.MatchResult> matches) {}

    @PostMapping("/discover/curated")
    public CuratedDiscoveryResult discoverCurated(Authentication auth,@Valid @RequestBody CuratedDiscoverRequest request) {
        var result=publicDiscovery.searchCurated(request.role(),request.location(), !Boolean.FALSE.equals(request.internshipsOnly()));
        if(request.graduationYear()!=null && (request.graduationYear()<1950 || request.graduationYear()>2100))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Invalid graduation year.");
        if(request.graduationYear()!=null) {
            var filtered=result.jobs().stream().filter(j->!JobMatchService.excludesGraduationYear(j.title(),j.description(),request.graduationYear())).toList();
              result=new PublicJobDiscoveryService.SearchResult(result.query(),result.source(),result.sourceUrl(),result.retrievedAt(),result.stale(),filtered,result.sources());
        }
        var matches=new LinkedHashMap<String,JobMatchService.MatchResult>();
        var context=matchService.context(owner(auth));
        for (var job:result.jobs().stream().limit(20).toList()) {
            matches.put(job.applicationUrl(),matchService.calculateMatch(context,job.title(),job.location(),job.description()));
        }
        return new CuratedDiscoveryResult(result,matches);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public JobDto save(Authentication a, @Valid @RequestBody SaveRequest req) {
        String url=req.jobUrl()==null || req.jobUrl().isBlank() ? null : req.jobUrl().trim();
        if (url != null) {
            try {
                var parsed=java.net.URI.create(url);
                if (parsed.getHost()==null || parsed.getUserInfo()!=null ||
                    !("https".equalsIgnoreCase(parsed.getScheme()) || "http".equalsIgnoreCase(parsed.getScheme())))
                    throw new IllegalArgumentException();
            } catch (IllegalArgumentException invalid) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Use an HTTP or HTTPS job posting link.");
            }
            if (repo.findByUserIdAndJobUrl(owner(a),url).isPresent())
                throw new ResponseStatusException(HttpStatus.CONFLICT,"This job link is already saved.");
        }
        var job = new SavedJob(
            owner(a),
            req.title(),
            req.company(),
            req.location(),
            url,
            req.description(),
            req.source()
        );
        if (req.notes() != null) job.update(null, null, null, req.notes(), null);
        if (req.jobType() != null) job.setJobType(req.jobType());
        job.setDeadlineAt(req.deadlineAt());
        if (req.requiredSkills() != null) job.setRequiredSkills(req.requiredSkills());
        if (req.preferredSkills() != null) job.setPreferredSkills(req.preferredSkills());

        // Extract skills automatically if none supplied
        if (job.getRequiredSkills().isEmpty() && job.getDescription() != null) {
            var extracted = JobIngestionService.extractSkills(job.getDescription());
            job.setRequiredSkills(extracted.get("required"));
            job.setPreferredSkills(extracted.get("preferred"));
        }

        // Calculate match score automatically
        var match = matchService.calculateMatch(owner(a), req.title(), req.location(), req.description());
        job.setMatchScore(match.score());

        try { return JobDto.from(repo.save(job)); }
        catch (org.springframework.dao.DataIntegrityViolationException race) {
            if (url != null && repo.findByUserIdAndJobUrl(owner(a),url).isPresent())
                throw new ResponseStatusException(HttpStatus.CONFLICT,"This job link is already saved.");
            throw race;
        }
    }

    @GetMapping("/{id}")
    public JobDto get(Authentication a, @PathVariable UUID id) {
        var job = repo.findByIdAndUserId(id, owner(a))
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Job not found"));
        return JobDto.from(job);
    }

    @GetMapping("/{id}/match")
    public JobMatchService.MatchResult getMatch(Authentication a, @PathVariable UUID id) {
        var job = repo.findByIdAndUserId(id, owner(a))
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Job not found"));
        return matchService.calculateMatch(owner(a), job);
    }

    @GetMapping("/{id}/questions") public List<?> retiredQuestions(){throw new ResponseStatusException(HttpStatus.GONE,"Interview preparation is outside the active ApplyPilot product scope. Historical records are retained.");}

    @PostMapping("/analyze")
    public JobMatchService.MatchResult analyze(Authentication a, @Valid @RequestBody AnalyzeRequest req) {
        return matchService.calculateMatch(owner(a), req.title(), req.location(), req.description());
    }

    @PatchMapping("/{id}")
    public JobDto update(Authentication a, @PathVariable UUID id, @Valid @RequestBody UpdateRequest req) {
        var job = repo.findByIdAndUserId(id, owner(a))
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Job not found"));
        job.update(req.title(), req.company(), req.location(), req.notes(), req.status());
        if (req.deadlineAt() != null) job.setDeadlineAt(req.deadlineAt());
        return JobDto.from(repo.save(job));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(Authentication a, @PathVariable UUID id) {
        var job = repo.findByIdAndUserId(id, owner(a))
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Job not found"));
        repo.delete(job);
    }

    // --- INGESTION ENDPOINTS ---

    @PostMapping("/import/greenhouse")
    public JobIngestionService.IngestResult importGreenhouse(Authentication a, @Valid @RequestBody ImportRequest req) {
        return ingestionService.ingestGreenhouse(owner(a), req.urlOrToken());
    }

    @PostMapping("/import/lever")
    public JobIngestionService.IngestResult importLever(Authentication a, @Valid @RequestBody ImportRequest req) {
        return ingestionService.ingestLever(owner(a), req.urlOrToken());
    }

    @PostMapping("/import/rss")
    public JobIngestionService.IngestResult importRss(Authentication a, @Valid @RequestBody ImportRequest req) {
        return ingestionService.ingestRssFeed(owner(a), req.urlOrToken());
    }

    @PostMapping("/import/url")
    public JobIngestionService.IngestResult importUrl(Authentication a, @Valid @RequestBody ImportRequest req) {
        return ingestionService.importStructuredJobUrl(owner(a), req.urlOrToken());
    }

    @PostMapping("/company-research")
    public CompanyResearchParser.Research researchCompany(Authentication a, @Valid @RequestBody CompanyResearchRequest req) {
        owner(a); // Company research is public-source-only but remains behind normal account authentication.
        return ingestionService.researchCompany(req.companyPageUrl());
    }

    @GetMapping("/import/logs")
    public List<JobIngestionLog> getIngestionLogs(Authentication a) {
        return logRepo.findAllByUserIdOrderByCreatedAtDesc(owner(a));
    }
}
