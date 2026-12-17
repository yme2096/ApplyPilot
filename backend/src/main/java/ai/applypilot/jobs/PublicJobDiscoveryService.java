package ai.applypilot.jobs;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/** Searches attributed public job feeds. Search phrases are filtered locally and never sent to sources. */
@Service
public class PublicJobDiscoveryService {
    private static final URI SOURCE = URI.create("https://www.arbeitnow.com/api/job-board-api");
    // Current official public feeds are larger than 2 MB (Arbeitnow ~5 MB and
    // some Greenhouse boards ~10 MB). Keep a strict ceiling while allowing
    // these bounded JSON responses to be searched locally.
    private static final int MAX_BYTES = 12_000_000;
    private static final Pattern EMAIL = Pattern.compile("(?i)\\b[^\\s@]+@[^\\s@]+\\.[^\\s@]+\\b");
    private static final Pattern PHONE = Pattern.compile("(?<!\\w)(?:\\+?\\d[\\d(). -]{7,}\\d)(?!\\w)");
    private static final Pattern BOARD_SLUG = Pattern.compile("[A-Za-z0-9_-]{1,100}");
    private final ObjectMapper mapper;
    private final HttpClient http;
    private final URI source;
    private final Map<String, Cache> cache = new ConcurrentHashMap<>();
    @Autowired(required=false) private ScheduledPublicFeed scheduled;
    @org.springframework.beans.factory.annotation.Value("${app.realcloud:false}") private boolean realCloud;
    @org.springframework.beans.factory.annotation.Value("${app.discovery.boards:}") private String curatedBoards = "";

    /** Search the configured public boards using a bounded, locally filtered internship query. */
    public SearchResult searchCurated(String role, String location) {
        String focus = Objects.toString(role,"").trim().toLowerCase(Locale.ROOT);
        String place = Objects.toString(location,"").trim().toLowerCase(Locale.ROOT);
        if (!Set.of("java","backend","full-stack","software","cloud","systems").contains(focus) ||
                !place.matches("[a-z ,.-]{0,80}"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Choose a supported role and optional city.");
        if (curatedBoards.isBlank()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Curated boards are not configured.");
        List<List<PublicJob>> batches = new ArrayList<>();
        boolean stale = false;
        int successful = 0;
        Instant retrievedAt = null;
        for (String board : curatedBoards.split(",")) {
            if (successful >= 8) break;
            try {
                var result = search("intern",board.trim(), job -> {
                    String title=Objects.toString(job.title(),"").toLowerCase(Locale.ROOT);
                    String details=title + " " + Objects.toString(job.description(),"").toLowerCase(Locale.ROOT);
                    String city=Objects.toString(job.location(),"").toLowerCase(Locale.ROOT);
                    boolean internship=title.matches("(?s).*(?<![a-z])intern(?:ship)?(?![a-z]).*");
                    boolean matches=switch(focus) {
                        case "java" -> details.matches("(?s).*(?<![a-z0-9])java(?![a-z0-9]).*");
                        case "backend" -> title.contains("backend") || title.contains("back-end");
                        case "full-stack" -> title.contains("full stack") || title.contains("full-stack");
                        case "cloud" -> title.contains("cloud");
                        case "systems" -> title.contains("systems") || title.contains("system software");
                        default -> title.contains("software") || title.contains("developer");
                    };
                    boolean cityMatch=place.isBlank() || Arrays.stream(place.split(",")).map(String::trim)
                        .filter(p -> !p.isBlank()).anyMatch(p -> city.contains(p) ||
                            (Set.of("bangalore","bengaluru").contains(p) && (city.contains("bangalore") || city.contains("bengaluru"))));
                    return internship && matches && cityMatch;
                });
                successful++; stale |= result.stale(); batches.add(result.jobs());
                if (retrievedAt == null || result.retrievedAt().isBefore(retrievedAt)) retrievedAt=result.retrievedAt();
            } catch (ResponseStatusException unavailable) { /* Other public boards can still respond. */ }
        }
        if (successful == 0) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Public boards are temporarily unavailable.");
        var unique=new LinkedHashMap<String,PublicJob>();
        for (int i=0; i<25 && unique.size()<20; i++)
            for (var batch:batches) if (i<batch.size() && unique.size()<20) {
                var job=batch.get(i); unique.putIfAbsent(job.applicationUrl(),job);
            }
        return new SearchResult(focus,"Curated public boards","",retrievedAt,stale,List.copyOf(unique.values()));
    }

    @Autowired
    public PublicJobDiscoveryService(ObjectMapper mapper) {
        this(mapper, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build(), SOURCE);
    }

    PublicJobDiscoveryService(ObjectMapper mapper, HttpClient http, URI source) {
        this.mapper = mapper;
        this.http = http;
        this.source = source;
    }

    public SearchResult search(String rawQuery) { return search(rawQuery, null); }

    public SearchResult search(String rawQuery, String rawBoardUrl) {
        return search(rawQuery, rawBoardUrl, job -> true);
    }

    public SearchResult search(String rawQuery, String rawBoardUrl, java.util.function.Predicate<PublicJob> filter) {
        if (scheduled != null && !realCloud && rawBoardUrl != null && !rawBoardUrl.isBlank())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Board imports are disabled in this pilot.");
        String query = rawQuery == null ? "" : rawQuery.trim();
        if (query.length() < 2 || query.length() > 100) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter 2 to 100 characters for a job search.");
        if (EMAIL.matcher(query).find() || PHONE.matcher(query).find()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Search terms must not contain personal contact information.");
        FeedSource resolved = rawBoardUrl == null || rawBoardUrl.isBlank()
                ? new FeedSource(source, "Arbeitnow", "https://www.arbeitnow.com/remote-jobs", FeedKind.ARBEITNOW)
                : resolveBoard(rawBoardUrl);
        FeedSource feedSource = resolved.kind == FeedKind.SMARTRECRUITERS
                ? new FeedSource(URI.create(resolved.apiUrl + "&q=" + java.net.URLEncoder.encode(query, java.nio.charset.StandardCharsets.UTF_8)),
                    resolved.name, resolved.sourceUrl, resolved.kind) : resolved;
        Cache feed = loadFeed(feedSource);
        Set<String> terms = new LinkedHashSet<>(Arrays.stream(query.toLowerCase(Locale.ROOT).split("\\s+")).filter(x -> !x.isBlank()).toList());
        var matches = feed.jobs.stream().filter(job -> {
            String haystack = String.join(" ", job.title(), job.company(), job.location(), job.description(), String.join(" ", job.tags())).toLowerCase(Locale.ROOT);
            return terms.stream().allMatch(haystack::contains) && filter.test(job);
        }).limit(25).toList();
        if (feedSource.kind == FeedKind.SMARTRECRUITERS) {
            matches = matches.stream().limit(5).map(job -> enrichSmartRecruiters(job, feedSource))
                    .flatMap(Optional::stream).toList();
        }
        return new SearchResult(query, feedSource.name, feedSource.sourceUrl, feed.retrievedAt, feed.stale, matches);
    }

    FeedSource resolveBoard(String rawUrl) {
        try {
            URI input = URI.create(rawUrl.trim());
            if (!"https".equalsIgnoreCase(input.getScheme()) || input.getHost() == null || input.getUserInfo() != null || input.getPort() != -1)
                throw new IllegalArgumentException();
            String host = input.getHost().toLowerCase(Locale.ROOT);
            List<String> parts = Arrays.stream(input.getPath().split("/")).filter(s -> !s.isBlank()).toList();
            if ((host.equals("boards.greenhouse.io") || host.equals("job-boards.greenhouse.io")) && (parts.size() == 1 || (parts.size() == 2 && parts.get(1).equals("jobs")))) {
                String slug = parts.getFirst();
                if (!BOARD_SLUG.matcher(slug).matches()) throw new IllegalArgumentException();
                String sourceUrl = "https://" + host + "/" + slug;
                return new FeedSource(URI.create("https://boards-api.greenhouse.io/v1/boards/" + slug + "/jobs?content=true"), "Greenhouse public board", sourceUrl, FeedKind.GREENHOUSE);
            }
            if (host.equals("careers.smartrecruiters.com") && parts.size() == 1) {
                String slug = parts.getFirst();
                if (!BOARD_SLUG.matcher(slug).matches()) throw new IllegalArgumentException();
                return new FeedSource(URI.create("https://api.smartrecruiters.com/v1/companies/" + slug +
                        "/postings?destination=PUBLIC&limit=100"), "SmartRecruiters public postings",
                        "https://careers.smartrecruiters.com/" + slug, FeedKind.SMARTRECRUITERS);
            }
            if ((host.equals("jobs.lever.co") || host.equals("jobs.eu.lever.co")) && parts.size() == 1) {
                String slug = parts.getFirst();
                if (!BOARD_SLUG.matcher(slug).matches()) throw new IllegalArgumentException();
                String region = host.equals("jobs.eu.lever.co") ? "eu." : "";
                return new FeedSource(URI.create("https://api." + region + "lever.co/v0/postings/" + slug + "?mode=json"), "Lever public postings", "https://" + host + "/" + slug, FeedKind.LEVER);
            }
        } catch (RuntimeException ignored) { }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use a public HTTPS Greenhouse, Lever or SmartRecruiters company careers-board URL. Private pages and unsupported sources are not fetched.");
    }

    private Cache loadFeed(FeedSource source) {
        String cacheKey = source.apiUrl.toString();
        Cache current = cache.get(cacheKey);
        if (current != null && current.retrievedAt.plus(Duration.ofMinutes(15)).isAfter(Instant.now())) return current;
        synchronized (this) {
            current = cache.get(cacheKey);
            if (current != null && current.retrievedAt.plus(Duration.ofMinutes(15)).isAfter(Instant.now())) return current;
            if (scheduled != null && source.kind == FeedKind.ARBEITNOW) {
                try {
                    var snapshot = scheduled.latest();
                    if (snapshot != null && (current == null || snapshot.at().isAfter(current.retrievedAt))) {
                        var jobs = parseArbeitnow(mapper.readTree(snapshot.json()), source);
                        if (!jobs.isEmpty()) {
                            var loaded = new Cache(snapshot.at(), List.copyOf(jobs),
                                    snapshot.at().plus(Duration.ofMinutes(15)).isBefore(Instant.now()));
                            cache.put(cacheKey, loaded);
                            return loaded;
                        }
                    } else if (snapshot != null && current != null) return staleOrUnavailable(current);
                } catch (Exception unavailable) { /* Direct, bounded public-source fallback below. */ }
            }
            try {
                HttpRequest request = HttpRequest.newBuilder(source.apiUrl).timeout(Duration.ofSeconds(10)).header("Accept", "application/json").GET().build();
                HttpResponse<java.io.InputStream> response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
                byte[] body;
                try (var input = response.body()) { body = input.readNBytes(MAX_BYTES + 1); }
                if (response.statusCode() != 200 || body.length == 0 || body.length > MAX_BYTES) throw new IOException("Public job source returned an invalid response");
                JsonNode root = mapper.readTree(body);
                List<PublicJob> jobs = switch (source.kind) {
                    case ARBEITNOW -> parseArbeitnow(root, source);
                    case GREENHOUSE -> parseGreenhouse(root, source);
                    case LEVER -> parseLever(root, source);
                    case SMARTRECRUITERS -> parseSmartRecruiters(root, source);
                };
                if (jobs.isEmpty() && source.kind != FeedKind.SMARTRECRUITERS)
                    throw new IOException("Public job source contained no usable listings");
                Cache loaded = new Cache(Instant.now(), List.copyOf(jobs), false);
                if (cache.size() >= (scheduled == null ? 50 : realCloud ? 8 : 3) && !cache.containsKey(cacheKey)) {
                    cache.entrySet().stream().min(Comparator.comparing(entry -> entry.getValue().retrievedAt))
                            .ifPresent(oldest -> cache.remove(oldest.getKey()));
                }
                cache.put(cacheKey, loaded);
                return loaded;
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                return staleOrUnavailable(current);
            } catch (Exception ex) { return staleOrUnavailable(current); }
        }
    }

    private List<PublicJob> parseArbeitnow(JsonNode root, FeedSource source) throws IOException {
        JsonNode data = root.path("data");
        if (!data.isArray()) throw new IOException("Public job source response is malformed");
        List<PublicJob> jobs = new ArrayList<>();
        for (JsonNode item : data) {
            String url = text(item, "url");
            if (!isHttps(url)) continue;
            jobs.add(new PublicJob(bounded(text(item,"title"),255), bounded(text(item,"company_name"),255), bounded(text(item,"location"),255),
                    plainText(text(item,"description")), bounded(text(item,"created_at"),80), stringList(item.path("tags")), url, source.sourceUrl));
            if (jobs.size() >= 500) break;
        }
        return jobs;
    }

    List<PublicJob> parseGreenhouse(JsonNode root, FeedSource source) throws IOException {
        JsonNode data = root.path("jobs");
        if (!data.isArray()) throw new IOException("Greenhouse board response is malformed");
        List<PublicJob> jobs = new ArrayList<>();
        for (JsonNode item : data) {
            String url = text(item, "absolute_url");
            if (!isHttps(url)) continue;
            JsonNode location = item.path("location");
            jobs.add(new PublicJob(bounded(text(item,"title"),255), boardIdentifier(source), bounded(text(location,"name"),255),
                    plainText(text(item,"content")), bounded(text(item,"updated_at"),80), List.of("Greenhouse"), url, source.sourceUrl));
            if (jobs.size() >= 1500) break;
        }
        return jobs;
    }

    List<PublicJob> parseLever(JsonNode root, FeedSource source) throws IOException {
        if (!root.isArray()) throw new IOException("Lever postings response is malformed");
        List<PublicJob> jobs = new ArrayList<>();
        for (JsonNode item : root) {
            String url = firstNonBlank(text(item,"hostedUrl"), text(item,"applyUrl"));
            if (!isHttps(url)) continue;
            JsonNode categories = item.path("categories");
            List<String> tags = new ArrayList<>();
            for (String field : List.of("team", "department", "commitment", "workplaceType")) {
                String value = text(categories, field); if (!value.isBlank()) tags.add(bounded(value, 100));
            }
            long createdAt = item.path("createdAt").asLong(0);
            String posted = createdAt > 0 ? Instant.ofEpochMilli(createdAt).toString() : "";
            jobs.add(new PublicJob(bounded(text(item,"text"),255), boardIdentifier(source), bounded(text(categories,"location"),255),
                    plainText(firstNonBlank(text(item,"descriptionPlain"), text(item,"description"))), posted, List.copyOf(tags), url, source.sourceUrl));
            if (jobs.size() >= 500) break;
        }
        return jobs;
    }

    List<PublicJob> parseSmartRecruiters(JsonNode root, FeedSource source) throws IOException {
        JsonNode data = root.path("content");
        if (!data.isArray()) throw new IOException("SmartRecruiters response is malformed");
        List<PublicJob> jobs = new ArrayList<>();
        String slug = boardIdentifier(source);
        if (!BOARD_SLUG.matcher(slug).matches()) throw new IOException("Invalid company identifier");
        for (JsonNode item : data) {
            String id = text(item, "id");
            if (!id.matches("[0-9]{1,24}|[a-fA-F0-9-]{36}") ||
                    !"PUBLIC".equals(text(item, "visibility"))) continue;
            List<String> tags = new ArrayList<>();
            for (String key : List.of("department", "typeOfEmployment", "experienceLevel")) {
                String label = text(item.path(key), "label");
                if (!label.isBlank()) tags.add(bounded(label, 100));
            }
            jobs.add(new PublicJob(bounded(text(item,"name"),255),
                    bounded(text(item.path("company"),"name"),255),
                    bounded(text(item.path("location"),"fullLocation"),255), "",
                    bounded(text(item,"releasedDate"),80), List.copyOf(tags),
                    "https://jobs.smartrecruiters.com/" + slug + "/" + id, source.sourceUrl));
        }
        return jobs;
    }

    private Optional<PublicJob> enrichSmartRecruiters(PublicJob job, FeedSource source) {
        try {
            String id = URI.create(job.applicationUrl()).getPath();
            id = id.substring(id.lastIndexOf('/') + 1);
            String slug = boardIdentifier(source);
            if (!id.matches("[0-9]{1,24}|[a-fA-F0-9-]{36}") || !BOARD_SLUG.matcher(slug).matches()) return Optional.empty();
            URI endpoint = URI.create("https://api.smartrecruiters.com/v1/companies/" + slug + "/postings/" + id);
            HttpRequest request = HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(8))
                    .header("Accept", "application/json").GET().build();
            var response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
            byte[] body;
            try (var stream = response.body()) { body = stream.readNBytes(MAX_BYTES + 1); }
            if (response.statusCode() != 200 || body.length > MAX_BYTES) return Optional.empty();
            JsonNode root = mapper.readTree(body);
            URI posting = URI.create(text(root, "postingUrl"));
            if (!"https".equalsIgnoreCase(posting.getScheme()) ||
                    !"jobs.smartrecruiters.com".equalsIgnoreCase(posting.getHost()) ||
                    posting.getUserInfo() != null || posting.getPort() != -1) return Optional.empty();
            JsonNode sections = root.path("jobAd").path("sections");
            String description = String.join("\n", List.of("jobDescription", "qualifications", "additionalInformation")
                    .stream().map(key -> plainText(text(sections.path(key), "text")))
                    .filter(value -> !value.isBlank()).toList());
            if (description.isBlank()) return Optional.empty();
            return Optional.of(new PublicJob(job.title(), job.company(), job.location(), bounded(description,12000),
                    job.postedAt(), job.tags(), posting.toString(), job.sourceUrl()));
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return Optional.empty();
        } catch (Exception unavailable) { return Optional.empty(); }
    }

    private Cache staleOrUnavailable(Cache previous) {
        if (previous != null && !previous.jobs.isEmpty()) return new Cache(previous.retrievedAt, previous.jobs, true);
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Public job search is temporarily unavailable. Try again later or import a public job URL.");
    }

    private boolean isHttps(String raw) { try { URI uri = URI.create(raw); return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null; } catch (IllegalArgumentException ex) { return false; } }
    private String text(JsonNode node, String key) { JsonNode value=node.path(key); return value.isTextual() ? value.asText() : ""; }
    private String bounded(String value,int max) { String normalized=value==null?"":value.trim(); return normalized.length()<=max?normalized:normalized.substring(0,max); }
    private String plainText(String value) { String safe=value.replaceAll("(?is)<(script|style)\\b[^>]*>.*?</\\1>"," "); return bounded(safe.replaceAll("(?s)<[^>]+>"," ").replaceAll("&nbsp;"," ").replaceAll("&amp;","&").replaceAll("\\s+"," ").trim(),12000); }
    private List<String> stringList(JsonNode node) { if(!node.isArray())return List.of(); List<String> result=new ArrayList<>(); node.forEach(v->{if(v.isTextual()&&result.size()<30)result.add(v.asText());});return List.copyOf(result); }
    // The public board slug identifies the employer board. It is not a verified legal company name.
    private String boardIdentifier(FeedSource source) {
        try {
            String path=URI.create(source.sourceUrl()).getPath();
            return path.matches("/[A-Za-z0-9_-]{1,100}/?") ? path.split("/")[1] : "";
        } catch (RuntimeException invalid) { return ""; }
    }
    private String firstNonBlank(String a,String b) { return a==null||a.isBlank()?b:a; }

    public record PublicJob(String title,String company,String location,String description,String postedAt,List<String> tags,String applicationUrl,String sourceUrl) {}
    public record SearchResult(String query,String source,String sourceUrl,Instant retrievedAt,boolean stale,List<PublicJob> jobs) {}
    enum FeedKind { ARBEITNOW, GREENHOUSE, LEVER, SMARTRECRUITERS }
    record FeedSource(URI apiUrl,String name,String sourceUrl,FeedKind kind) {}
    private record Cache(Instant retrievedAt,List<PublicJob> jobs,boolean stale) {}
}
