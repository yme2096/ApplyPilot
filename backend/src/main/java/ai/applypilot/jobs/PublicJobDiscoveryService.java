package ai.applypilot.jobs;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.beans.factory.annotation.Autowired;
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
import java.util.regex.Pattern;

/** Search a fixed permitted public feed. Search terms are filtered locally and never sent to the source. */
@Service
public class PublicJobDiscoveryService {
    private static final URI SOURCE = URI.create("https://www.arbeitnow.com/api/job-board-api");
    private static final int MAX_BYTES = 2_000_000;
    private static final Pattern EMAIL = Pattern.compile("(?i)\\b[^\\s@]+@[^\\s@]+\\.[^\\s@]+\\b");
    private static final Pattern PHONE = Pattern.compile("(?<!\\w)(?:\\+?\\d[\\d(). -]{7,}\\d)(?!\\w)");
    private final ObjectMapper mapper;
    private final HttpClient http;
    private volatile Cache cache;

    @Autowired
    public PublicJobDiscoveryService(ObjectMapper mapper) {
        this(mapper, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build(), SOURCE);
    }

    PublicJobDiscoveryService(ObjectMapper mapper, HttpClient http, URI source) {
        this.mapper = mapper;
        this.http = http;
        this.source = source;
    }

    private final URI source;

    public SearchResult search(String rawQuery) {
        String query = rawQuery == null ? "" : rawQuery.trim();
        if (query.length() < 2 || query.length() > 100) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter 2 to 100 characters for a job search.");
        if (EMAIL.matcher(query).find() || PHONE.matcher(query).find()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Search terms must not contain personal contact information.");
        Cache feed = loadFeed();
        Set<String> terms = new LinkedHashSet<>(Arrays.stream(query.toLowerCase(Locale.ROOT).split("\\s+")).filter(x -> !x.isBlank()).toList());
        var matches = feed.jobs.stream().filter(job -> {
            String haystack = String.join(" ", job.title(), job.company(), job.location(), job.description(), String.join(" ", job.tags())).toLowerCase(Locale.ROOT);
            return terms.stream().allMatch(haystack::contains);
        }).limit(25).toList();
        return new SearchResult(query, "Arbeitnow", "https://www.arbeitnow.com/remote-jobs", feed.retrievedAt, feed.stale, matches);
    }

    private Cache loadFeed() {
        Cache current = cache;
        if (current != null && current.retrievedAt.plus(Duration.ofMinutes(15)).isAfter(Instant.now())) return current;
        synchronized (this) {
            current = cache;
            if (current != null && current.retrievedAt.plus(Duration.ofMinutes(15)).isAfter(Instant.now())) return current;
            try {
                HttpRequest request = HttpRequest.newBuilder(source).timeout(Duration.ofSeconds(10)).header("Accept", "application/json").GET().build();
                HttpResponse<java.io.InputStream> response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
                byte[] body;
                try (var input = response.body()) { body = input.readNBytes(MAX_BYTES + 1); }
                if (response.statusCode() != 200 || body.length == 0 || body.length > MAX_BYTES)
                    throw new IOException("Public job source returned an invalid response");
                JsonNode root = mapper.readTree(body);
                JsonNode data = root.path("data");
                if (!data.isArray()) throw new IOException("Public job source response is malformed");
                List<PublicJob> jobs = new ArrayList<>();
                for (JsonNode item : data) {
                    String url = text(item, "url");
                    if (url.isBlank() || !isHttps(url)) continue;
                    jobs.add(new PublicJob(bounded(text(item, "title"), 255), bounded(text(item, "company_name"), 255), bounded(text(item, "location"), 255),
                            plainText(text(item, "description")), bounded(text(item, "created_at"), 80), stringList(item.path("tags")), url,
                            "https://www.arbeitnow.com/remote-jobs"));
                    if (jobs.size() >= 500) break;
                }
                if (jobs.isEmpty()) throw new IOException("Public job source contained no usable listings");
                cache = new Cache(Instant.now(), List.copyOf(jobs), false);
                return cache;
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                return staleOrUnavailable(current);
            } catch (Exception ex) {
                return staleOrUnavailable(current);
            }
        }
    }

    private Cache staleOrUnavailable(Cache previous) {
        if (previous != null && !previous.jobs.isEmpty()) return new Cache(previous.retrievedAt, previous.jobs, true);
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Public job search is temporarily unavailable. Try again later or import a public job URL.");
    }

    private boolean isHttps(String raw) {
        try { URI uri = URI.create(raw); return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null; }
        catch (IllegalArgumentException ex) { return false; }
    }
    private String text(JsonNode node, String key) { JsonNode value = node.path(key); return value.isTextual() ? value.asText() : ""; }
    private String bounded(String value, int max) { String normalized = value == null ? "" : value.trim(); return normalized.length() <= max ? normalized : normalized.substring(0, max); }
    private String plainText(String value) {
        String withoutActiveContent = value.replaceAll("(?is)<(script|style)\\b[^>]*>.*?</\\1>", " ");
        return bounded(withoutActiveContent.replaceAll("(?s)<[^>]+>", " ").replaceAll("&nbsp;", " ").replaceAll("&amp;", "&").replaceAll("\\s+", " ").trim(), 12000);
    }
    private List<String> stringList(JsonNode node) { if (!node.isArray()) return List.of(); List<String> result = new ArrayList<>(); node.forEach(v -> { if (v.isTextual() && result.size() < 30) result.add(v.asText()); }); return List.copyOf(result); }

    public record PublicJob(String title, String company, String location, String description, String postedAt,
                            List<String> tags, String applicationUrl, String sourceUrl) {}
    public record SearchResult(String query, String source, String sourceUrl, Instant retrievedAt, boolean stale, List<PublicJob> jobs) {}
    private record Cache(Instant retrievedAt, List<PublicJob> jobs, boolean stale) {}
}
