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
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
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
    private static final Pattern BOARD_SLUG = Pattern.compile("[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}");
    private static final Pattern INTERN_TITLE = Pattern.compile("(?i)\\b(?:intern(?:ship)?s?|co[- ]?op)\\b");
    private static final Pattern JAVA = Pattern.compile("(?i)\\bjava\\b");
    private final ObjectMapper mapper;
    private final HttpClient http;
    private final URI source;
    private final Map<String, Cache> cache = new ConcurrentHashMap<>();
    private final Map<String, Cache> curatedFeeds = new ConcurrentHashMap<>();
    private final Map<String, Instant> failedUntil = new ConcurrentHashMap<>();
    private record CuratedEntry(Instant cachedAt,SearchResult result) {}
    private final Map<String,CuratedEntry> curatedCache = new LinkedHashMap<>();
    private final Object curatedLock=new Object();
    private static final Object[] FEED_LOCKS = java.util.stream.IntStream.range(0,32)
        .mapToObj(i -> new Object()).toArray();
    private static final java.util.concurrent.ExecutorService BOARD_READS = Executors.newFixedThreadPool(3, task -> {
        Thread thread=new Thread(task,"public-board-reader"); thread.setDaemon(true); return thread;
    });
    private static final java.util.concurrent.ExecutorService CLOUD_BOARD_READS = Executors.newFixedThreadPool(2,task -> {
        Thread thread=new Thread(task,"public-board-reader-cloud"); thread.setDaemon(true); return thread;
    });
    @Autowired(required=false) private ScheduledPublicFeed scheduled;
    @org.springframework.beans.factory.annotation.Value("${app.realcloud:false}") private boolean realCloud;
    @org.springframework.beans.factory.annotation.Value("${app.discovery.boards:}") private String curatedBoards = "";

    /** Remove only expired public-feed cache entries; stored jobs are untouched. */
    public synchronized int clearExpiredCache() {
        Instant cutoff = Instant.now().minus(Duration.ofMinutes(15));
        int before = cache.size();
        cache.entrySet().removeIf(entry -> entry.getValue().retrievedAt().isBefore(cutoff));
        curatedFeeds.entrySet().removeIf(entry -> entry.getValue().retrievedAt().isBefore(Instant.now().minus(Duration.ofHours(24))));
        failedUntil.entrySet().removeIf(entry -> entry.getValue().isBefore(Instant.now()));
        synchronized(curatedLock) {
            curatedCache.entrySet().removeIf(entry -> entry.getValue().cachedAt().isBefore(cutoff));
        }
        return Math.max(0, before - cache.size());
    }

    /** Search the configured public boards using a bounded, locally filtered internship query. */
    public SearchResult searchCurated(String role, String location) {
        return searchCurated(role, location, true);
    }

    public SearchResult searchCurated(String role, String location, boolean internshipsOnly) {
        return searchCurated(role,location,internshipsOnly,20);
    }

    SearchResult searchCurated(String role, String location, boolean internshipsOnly,int requestedLimit) {
        String key=Objects.toString(role,"").strip().toLowerCase(Locale.ROOT)+"|"+
            Objects.toString(location,"").strip().toLowerCase(Locale.ROOT)+"|"+internshipsOnly+"|"+requestedLimit;
        // Share only public postings, with a bounded cache, across candidate workspaces.
        synchronized(curatedLock) {
            var cached=curatedCache.get(key);
            if(cached!=null && cached.cachedAt().plus(Duration.ofMinutes(15)).isAfter(Instant.now()))
                return cached.result();
            var result=searchCuratedUncached(role,location,internshipsOnly,requestedLimit);
            if(!result.stale()) {
                if(curatedCache.size()>=(realCloud?8:24)) curatedCache.remove(curatedCache.keySet().iterator().next());
                curatedCache.put(key,new CuratedEntry(Instant.now(),result));
            }
            return result;
        }
    }
    private SearchResult searchCuratedUncached(String role, String location, boolean internshipsOnly,int requestedLimit) {
        int limit=Math.max(1,Math.min(60,requestedLimit));
        String focus = Objects.toString(role,"").trim().toLowerCase(Locale.ROOT);
        String place = Objects.toString(location,"").trim().toLowerCase(Locale.ROOT);
        if (!Set.of("java","java-backend","backend","full-stack","software","cloud","systems").contains(focus) ||
                !place.matches("[a-z ,.-]{0,80}"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Choose a supported role and optional city.");
        if (curatedBoards.isBlank()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Curated boards are not configured.");
        List<List<PublicJob>> batches = new ArrayList<>();
        boolean stale = false;
        Instant retrievedAt = null;
        var reads=Arrays.stream(curatedBoards.split(",")).limit(32).map(board ->
            CompletableFuture.supplyAsync(() -> {
                try {
                    return search(internshipsOnly ? "intern" : "*",board.trim(), job -> {
                    String title=Objects.toString(job.title(),"").toLowerCase(Locale.ROOT);
                    String details=title + " " + String.join(" ",job.tags()).toLowerCase(Locale.ROOT) + " " +
                        Objects.toString(job.description(),"").toLowerCase(Locale.ROOT);
                    boolean software=title.contains("software") || title.contains("developer") ||
                        title.matches(".*\\b(?:sde|swe|sdet|backend|frontend|full[- ]?stack|(?:java|python|javascript) engineer)\\b.*") ||
                        (title.matches(".*\\bengineering intern\\b.*") &&
                         details.matches("(?s).*\\b(?:software|programming|python|java|javascript|apis?|backend|full.stack|gen ai)\\b.*"));
                    boolean matches=switch(focus) {
                        case "java-backend" -> software && JAVA.matcher(details).find() && (details.contains("backend") || details.contains("back-end") || details.contains("back end"));
                        case "java" -> (software || title.contains("engineer") || title.contains("java")) && JAVA.matcher(details).find();
                        case "backend" -> software && (details.contains("backend") || details.contains("back-end") || details.contains("back end"));
                        case "full-stack" -> software && (details.contains("full stack") || details.contains("full-stack") || details.contains("fullstack"));
                        case "cloud" -> title.contains("cloud");
                        case "systems" -> title.contains("systems") || title.contains("system software");
                        default -> software || title.matches(".*\\b(?:cloud|systems) (?:software )?engineer(?:ing)?\\b.*");
                    };
                    boolean cityMatch=place.isBlank() || Arrays.stream(place.split(",")).map(String::trim)
                        .filter(p -> !p.isBlank()).anyMatch(p -> locationMatches(job.location(),p));
                    boolean schoolOnly=schoolOnly(title,details);
                    return !schoolOnly && (!internshipsOnly || internship(job)) && matches && cityMatch;
                    },true);
                } catch (ResponseStatusException unavailable) { return null; }
            }, realCloud?CLOUD_BOARD_READS:BOARD_READS)).toList();
        int successful=0;
        List<List<PublicJob>> staleBatches=new ArrayList<>();
        Instant staleAt=null;
        var diagnostics=new ArrayList<SourceStatus>();
        var boards=Arrays.stream(curatedBoards.split(",")).limit(32).map(String::trim).toList();
        for (int index=0;index<reads.size();index++) {
            var read=reads.get(index);
            var result=read.join();
            diagnostics.add(new SourceStatus(boards.get(index),result==null?"UNAVAILABLE":result.stale()?"CACHED":"CHECKED",
                result==null?null:result.retrievedAt(),result==null?0:result.jobs().size()));
            if(result != null) {
                if(result.stale()) {
                    staleBatches.add(result.jobs());
                    if(staleAt==null || result.retrievedAt().isBefore(staleAt)) staleAt=result.retrievedAt();
                    continue;
                }
                successful++; batches.add(result.jobs());
                if (retrievedAt == null || result.retrievedAt().isBefore(retrievedAt)) retrievedAt=result.retrievedAt();
            }
        }
        if(successful==0 && !staleBatches.isEmpty()) {stale=true;batches.addAll(staleBatches);retrievedAt=staleAt;}
        else if(successful==0) stale=true;
        var unique=new LinkedHashMap<String,PublicJob>();
        for (int i=0; i<25 && unique.size()<limit; i++)
            for (var batch:batches) if (i<batch.size() && unique.size()<limit) {
                var job=batch.get(i); unique.putIfAbsent(canonicalJobUrl(job.applicationUrl()),job);
            }
        return new SearchResult(focus,"Curated public boards","",retrievedAt,stale,List.copyOf(unique.values()),List.copyOf(diagnostics));
    }

    private static final Map<String,List<String>> INDIA_PLACES = Map.ofEntries(
        Map.entry("bangalore",List.of("bangalore","bengaluru")), Map.entry("hyderabad",List.of("hyderabad")),
        Map.entry("chennai",List.of("chennai","madras")), Map.entry("pune",List.of("pune")),
        Map.entry("mumbai",List.of("mumbai","bombay")), Map.entry("delhi",List.of("delhi")),
        Map.entry("noida",List.of("noida")), Map.entry("gurugram",List.of("gurugram","gurgaon")),
        Map.entry("kolkata",List.of("kolkata","calcutta")), Map.entry("ahmedabad",List.of("ahmedabad")),
        Map.entry("kochi",List.of("kochi","cochin")), Map.entry("chandigarh",List.of("chandigarh")),
        Map.entry("other",List.of("india","jaipur","indore","bhubaneswar","coimbatore","thiruvananthapuram","trivandrum","vizag","visakhapatnam","nagpur","surat","lucknow","mysuru","mysore","vadodara"))
    );
    private static boolean word(String text,String term) {
        return Pattern.compile("(?<![a-z0-9])"+Pattern.quote(term)+"(?![a-z0-9])").matcher(text).find();
    }
    public static boolean locationMatches(String location, String requested) {
        String city=Objects.toString(location,"").toLowerCase(Locale.ROOT);
        String target=Objects.toString(requested,"").strip().toLowerCase(Locale.ROOT);
        if(target.isBlank()) return false;
        if(target.endsWith("-remote"))
            return word(city,"remote") && locationMatches(city,target.substring(0,target.length()-7));
        if(target.equals("india") || target.equals("indian"))
            return INDIA_PLACES.values().stream().flatMap(List::stream).anyMatch(t -> word(city,t));
        for(var aliases:INDIA_PLACES.values()) if(aliases.contains(target))
            return aliases.stream().anyMatch(t -> word(city,t));
        return word(city,target);
    }
    public static boolean internship(PublicJob job) {
        return INTERN_TITLE.matcher(Objects.toString(job.title(),"")).find()
            || job.tags().stream().anyMatch(tag -> INTERN_TITLE.matcher(tag).matches());
    }
    static boolean schoolOnly(String title,String details) {
        return Objects.toString(title,"").toLowerCase(Locale.ROOT).matches("(?s).*\\b(?:high|secondary) school\\b.*") ||
            Objects.toString(details,"").toLowerCase(Locale.ROOT).matches(
                "(?s).*\\b(?:high school|secondary school) (?:students?|interns?|pupils?)\\b.*");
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
        return search(rawQuery,rawBoardUrl,filter,false);
    }
    private SearchResult search(String rawQuery,String rawBoardUrl,java.util.function.Predicate<PublicJob> filter,boolean curated) {
        if (scheduled != null && !realCloud && rawBoardUrl != null && !rawBoardUrl.isBlank())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Board imports are disabled in this pilot.");
        String query = rawQuery == null ? "" : rawQuery.trim();
        if ((query.length() < 2 && !"*".equals(query)) || query.length() > 100) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter 2 to 100 characters for a job search.");
        if (EMAIL.matcher(query).find() || PHONE.matcher(query).find()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Search terms must not contain personal contact information.");
        FeedSource resolved = rawBoardUrl == null || rawBoardUrl.isBlank()
                ? new FeedSource(source, "Arbeitnow", "https://www.arbeitnow.com/remote-jobs", FeedKind.ARBEITNOW)
                : resolveBoard(rawBoardUrl);
        // Never forward free-form search text to an employer. A fixed internship filter
        // lets the public API scope its first page, with all personal filtering local.
        boolean internshipQuery=INTERN_TITLE.matcher(query).find();
        FeedSource feedSource = resolved.kind == FeedKind.SMARTRECRUITERS && internshipQuery
                ? new FeedSource(URI.create(resolved.apiUrl + "&q=intern"),
                    resolved.name, resolved.sourceUrl, resolved.kind) : resolved;
        Cache feed = loadFeed(feedSource,curated);
        Set<String> terms = new LinkedHashSet<>(Arrays.stream(query.toLowerCase(Locale.ROOT).split("\\s+")).filter(x -> !x.isBlank() && !"*".equals(x)).toList());
        var matches = feed.jobs.stream().filter(job -> {
            String haystack = String.join(" ", job.title(), job.company(), job.location(), job.description(), String.join(" ", job.tags())).toLowerCase(Locale.ROOT);
            return !job.expired() && terms.stream().allMatch(term ->
                INTERN_TITLE.matcher(term).matches() ? internship(job)
                : "java".equals(term) ? JAVA.matcher(haystack).find()
                : Set.of("bangalore","bengaluru").contains(term) ? locationMatches(job.location(),term)
                : haystack.contains(term)) && filter.test(job);
        }).limit(25).toList();
        if (feedSource.kind == FeedKind.SMARTRECRUITERS) {
            // Scope detail requests to plausible titles/locations before making extra public calls.
            matches = matches.stream().filter(filter).limit(5).map(job -> enrichSmartRecruiters(job, feedSource))
                    .flatMap(Optional::stream).filter(job->!job.expired()).filter(filter).toList();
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
            if(host.equals("www.arbeitnow.com") && parts.equals(List.of("remote-jobs")))
                return new FeedSource(source,"Arbeitnow","https://www.arbeitnow.com/remote-jobs",FeedKind.ARBEITNOW);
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
            if(host.equals("jobs.ashbyhq.com") && parts.size()==1 && BOARD_SLUG.matcher(parts.getFirst()).matches()) {
                String slug=parts.getFirst();
                return new FeedSource(URI.create("https://api.ashbyhq.com/posting-api/job-board/"+slug+"?includeCompensation=true"),
                    "Ashby public board","https://jobs.ashbyhq.com/"+slug,FeedKind.ASHBY);
            }
        } catch (RuntimeException ignored) { }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use a public HTTPS Greenhouse, Lever, Ashby or SmartRecruiters company careers-board URL.");
    }

    private Cache loadFeed(FeedSource source,boolean curated) {
        String cacheKey = source.apiUrl.toString();
        Map<String,Cache> store=curated?curatedFeeds:cache;
        String failureKey=(curated?"curated:":"direct:")+cacheKey;
        Cache current = store.get(cacheKey);
        if (current != null && current.retrievedAt.plus(Duration.ofMinutes(15)).isAfter(Instant.now())) return current;
        synchronized (FEED_LOCKS[Math.floorMod(cacheKey.hashCode(),FEED_LOCKS.length)]) {
            current = store.get(cacheKey);
            if (current != null && current.retrievedAt.plus(Duration.ofMinutes(15)).isAfter(Instant.now())) return current;
            if(failedUntil.getOrDefault(failureKey,Instant.MIN).isAfter(Instant.now())) return staleOrUnavailable(current);
            if (scheduled != null && source.kind == FeedKind.ARBEITNOW) {
                try {
                    var snapshot = scheduled.latest();
                    if (snapshot != null && (current == null || snapshot.at().isAfter(current.retrievedAt))) {
                        var jobs = parseArbeitnow(mapper.readTree(snapshot.json()), source);
                        if (!jobs.isEmpty()) {
                        var loaded = new Cache(snapshot.at(), List.copyOf(jobs),false);
                            store.put(cacheKey, loaded);
                            return loaded;
                        }
                    } else if (snapshot != null && current != null) return current;
                } catch (Exception unavailable) { /* Direct, bounded public-source fallback below. */ }
            }
            try {
                var builder=HttpRequest.newBuilder(source.apiUrl).timeout(Duration.ofSeconds(10)).header("Accept", "application/json");
                if(current!=null && !current.etag().isBlank()) builder.header("If-None-Match",current.etag());
                else if(current!=null && !current.lastModified().isBlank()) builder.header("If-Modified-Since",current.lastModified());
                HttpRequest request=builder.GET().build();
                HttpResponse<java.io.InputStream> response = sendBounded(request);
                byte[] body;
                try (var input = response.body()) { body = input.readNBytes(MAX_BYTES + 1); }
                if(response.statusCode()==304 && current!=null) {
                    var checked=new Cache(Instant.now(),current.jobs(),false,current.etag(),current.lastModified());
                    store.put(cacheKey,checked);failedUntil.remove(failureKey);return checked;
                }
                if (response.statusCode() != 200 || body.length == 0 || body.length > MAX_BYTES) throw new IOException("Public job source returned an invalid response");
                JsonNode root = mapper.readTree(body);
                List<PublicJob> jobs = switch (source.kind) {
                    case ARBEITNOW -> parseArbeitnow(root, source);
                    case GREENHOUSE -> parseGreenhouse(root, source);
                    case LEVER -> parseLever(root, source);
                    case SMARTRECRUITERS -> parseSmartRecruiters(root, source);
                    case ASHBY -> parseAshby(root,source);
                };
                if(source.kind==FeedKind.SMARTRECRUITERS) {
                    var pages=new ArrayList<>(jobs);
                    for(int offset=100;offset<300 && root.path("totalFound").asInt(0)>offset;offset+=100) {
                        URI next=URI.create(source.apiUrl+"&offset="+offset);
                        var page=http.send(HttpRequest.newBuilder(next).timeout(Duration.ofSeconds(10))
                            .header("Accept","application/json").GET().build(),HttpResponse.BodyHandlers.ofInputStream());
                        byte[] bytes;
                        try(var stream=page.body()){bytes=stream.readNBytes(MAX_BYTES+1);}
                        if(page.statusCode()!=200 || bytes.length>MAX_BYTES) break;
                        pages.addAll(parseSmartRecruiters(mapper.readTree(bytes),source));
                    }
                    jobs=List.copyOf(pages);
                }
                if(curated) jobs=compactPublicFeed(jobs);
                Cache loaded = new Cache(Instant.now(), List.copyOf(jobs), false,
                    response.headers().firstValue("ETag").orElse(""),response.headers().firstValue("Last-Modified").orElse(""));
                int capacity=curated?32:(realCloud?2:scheduled==null?50:3);
                if (store.size() >= capacity && !store.containsKey(cacheKey)) {
                    store.entrySet().stream().min(Comparator.comparing(entry -> entry.getValue().retrievedAt))
                            .ifPresent(oldest -> store.remove(oldest.getKey()));
                }
                store.put(cacheKey, loaded);failedUntil.remove(failureKey);
                return loaded;
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                return staleOrUnavailable(current);
            } catch (Exception ex) { failedUntil.put(failureKey,Instant.now().plusSeconds(60));return staleOrUnavailable(current); }
        }
    }

    /** Retry only transient responses once; never wait on an upstream's long rate-limit window. */
    private HttpResponse<java.io.InputStream> sendBounded(HttpRequest request) throws IOException,InterruptedException {
        var response=http.send(request,HttpResponse.BodyHandlers.ofInputStream());
        if(response.statusCode()!=429 && response.statusCode()!=503) return response;
        String retry=response.headers().firstValue("Retry-After").orElse("1");
        int seconds;
        try { seconds=Integer.parseInt(retry); } catch(NumberFormatException invalid) { return response; }
        if(seconds<0 || seconds>1) return response;
        response.body().close();
        if(seconds>0) Thread.sleep(1000L*seconds);
        return http.send(request,HttpResponse.BodyHandlers.ofInputStream());
    }

    /** Cache only bounded public engineering postings, never candidate-specific results. */
    private List<PublicJob> compactPublicFeed(List<PublicJob> jobs) {
        return jobs.stream().filter(j->!j.expired() && Objects.toString(j.title(),"").toLowerCase(Locale.ROOT)
                .matches(".*\\b(?:software|developer|backend|frontend|full[- ]?stack|sde|swe|sdet|cloud|systems|(?:java|python|javascript) engineer|engineering intern)\\b.*"))
            .sorted(Comparator.comparing((PublicJob j)->!locationMatches(j.location(),"india")))
            .limit(realCloud?60:150).map(j->new PublicJob(j.title(),j.company(),j.location(),bounded(j.description(),12000),
                j.postedAt(),j.tags(),j.applicationUrl(),j.sourceUrl(),j.deadlineAt(),j.salary())).toList();
    }

    /** Ignore tracking parameters while retaining identifiers required by the posting URL. */
    static String canonicalJobUrl(String raw) {
        try {
            URI uri=URI.create(raw).normalize();
            String query=Objects.toString(uri.getRawQuery(),"");
            String kept=Arrays.stream(query.split("&")).filter(p->!p.isBlank())
                .filter(p->!p.toLowerCase(Locale.ROOT).matches("(?:utm_[^=]*|source|ref|referrer)=.*"))
                .collect(java.util.stream.Collectors.joining("&"));
            String path=Objects.toString(uri.getRawPath(),"").replaceAll("/+$","");
            return uri.getScheme().toLowerCase(Locale.ROOT)+"://"+uri.getHost().toLowerCase(Locale.ROOT)+
                (uri.getPort()<0?"":":"+uri.getPort())+path+(kept.isEmpty()?"":"?"+kept);
        } catch(RuntimeException invalid) { return Objects.toString(raw,""); }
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
                    plainText(text(item,"content")), "", List.of("Greenhouse"), url, source.sourceUrl,deadline(item)));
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
            String description=leverDescription(item);
            jobs.add(new PublicJob(bounded(text(item,"text"),255), leverCompany(description,boardIdentifier(source)), bounded(leverLocation(item),255),
                    bounded(description,12000), posted, List.copyOf(tags), url, source.sourceUrl,deadline(item)));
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
                    "https://jobs.smartrecruiters.com/" + slug + "/" + id, source.sourceUrl,deadline(item)));
        }
        return jobs;
    }

    List<PublicJob> parseAshby(JsonNode root,FeedSource source) throws IOException {
        if(!root.path("jobs").isArray()) throw new IOException("Ashby postings response is malformed");
        var result=new ArrayList<PublicJob>();
        for(JsonNode item:root.path("jobs")) {
            if(!item.path("isListed").asBoolean(false)) continue;
            String url=text(item,"jobUrl");
            try {
                URI parsed=URI.create(url);
                if(!"https".equalsIgnoreCase(parsed.getScheme()) || !"jobs.ashbyhq.com".equalsIgnoreCase(parsed.getHost())
                    || parsed.getUserInfo()!=null || parsed.getPort()!=-1) continue;
            } catch(IllegalArgumentException invalid){continue;}
            String place=text(item,"location");
            for(JsonNode secondary:item.path("secondaryLocations")) {
                String location=text(secondary,"location");
                if(!location.isBlank()) place+=" / "+location;
            }
            String workplace=text(item,"workplaceType");
            if(!workplace.isBlank()) place+=" · "+workplace;
            String description=text(item,"descriptionPlain");
            if(description.isBlank()) description=plainText(text(item,"descriptionHtml"));
            String salary=item.path("shouldDisplayCompensationOnJobPostings").asBoolean(false)
                ? bounded(text(item.path("compensation"),"scrapeableCompensationSalarySummary"),200) : "";
            result.add(new PublicJob(bounded(text(item,"title"),255),boardIdentifier(source),bounded(place,255),
                bounded(description,12000),bounded(text(item,"publishedAt"),80),
                List.of("Ashby",text(item,"employmentType")),url,source.sourceUrl,deadline(item),salary));
            if(result.size()>=1500) break;
        }
        return result;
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
                    job.postedAt(), job.tags(), posting.toString(), job.sourceUrl(),deadline(root)==null?job.deadlineAt():deadline(root)));
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return Optional.empty();
        } catch (Exception unavailable) { return Optional.empty(); }
    }

    private Cache staleOrUnavailable(Cache previous) {
        if (previous != null && !previous.jobs.isEmpty()) return new Cache(previous.retrievedAt, previous.jobs, true);
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Public job search is temporarily unavailable. Try again later or import a public job URL.");
    }

    private boolean isHttps(String raw) {
        try {
            URI uri=URI.create(raw);String host=uri.getHost();
            return "https".equalsIgnoreCase(uri.getScheme()) && host!=null && host.contains(".") &&
                !host.matches("(?i)(?:[0-9.]+|.*\\.(?:localhost|local|internal|test|invalid))") &&
                uri.getUserInfo()==null && (uri.getPort()==-1 || uri.getPort()==443);
        } catch(IllegalArgumentException ex) { return false; }
    }
    private String text(JsonNode node, String key) { JsonNode value=node.path(key); return value.isTextual() ? value.asText() : ""; }
    private static String bounded(String value,int max) { String normalized=value==null?"":value.trim(); return normalized.length()<=max?normalized:normalized.substring(0,max); }
    private String plainText(String value) { return bounded(structuredText(value),12000); }

    /** Preserve section and bullet boundaries for the local requirements parser. */
    static String structuredText(String value) {
        String decoded=org.springframework.web.util.HtmlUtils.htmlUnescape(Objects.toString(value,""))
            .replaceAll("(?i)<br\\s*/?>|</(?:p|li|div|h[1-6]|ul|ol)>", "\n");
        return Arrays.stream(decoded.split("[\\r\\n]+"))
            .map(JobIngestionService::stripHtml).filter(line->!line.isBlank())
            .collect(java.util.stream.Collectors.joining("\n"));
    }
    static String leverLocation(JsonNode item) {
        String city=item.path("categories").path("location").asText("");
        return "remote".equalsIgnoreCase(item.path("workplaceType").asText()) && !city.toLowerCase(Locale.ROOT).contains("remote")
            ? (city.isBlank() ? "Remote" : city + " · Remote") : city;
    }
    // Agencies may publish for clients. Only use a company explicitly named in the posting.
    static String leverCompany(String description,String board) {
        var match=java.util.regex.Pattern.compile("(?im)\\bCompany Name:\\s*([^\\r\\n]{1,100}?)(?=\\s+(?:Industry|Seniority level|Min Experience|Location|JobType):|[\\r\\n]|$)")
            .matcher(Objects.toString(description,""));
        if(!match.find()) return board;
        String name=match.group(1).strip();
        return name.isBlank() || name.contains(":") ? board : bounded(name+" (via "+board+")",255);
    }
    static String leverDescription(JsonNode item) {
        // Lever keeps eligibility and qualifications in independent HTML lists.
        var parts=new ArrayList<String>();
        String intro=item.path("descriptionPlain").asText("");
        parts.add(intro.isBlank()?item.path("description").asText(""):intro);
        parts.add(item.path("openingPlain").asText(item.path("opening").asText("")));
        if (item.path("lists").isArray()) for (var section:item.path("lists")) {
            parts.add(section.path("text").asText(""));
            parts.add(section.path("content").asText(""));
        }
        parts.add(item.path("additionalPlain").asText(item.path("additional").asText("")));
        // Some Lever boards place the actual requirements in salaryDescription.
        parts.add(item.path("salaryDescriptionPlain").asText(item.path("salaryDescription").asText("")));
        return structuredText(String.join("\n",parts));
    }
    static Instant deadline(JsonNode item) {
        return JobIngestionService.parsePublishedDeadline(item.path("validThrough").asText(item.path("expiresAt").asText("")));
    }
    private List<String> stringList(JsonNode node) { if(!node.isArray())return List.of(); List<String> result=new ArrayList<>(); node.forEach(v->{if(v.isTextual()&&result.size()<30)result.add(v.asText());});return List.copyOf(result); }
    // The public board slug identifies the employer board. It is not a verified legal company name.
    private String boardIdentifier(FeedSource source) {
        try {
            String path=URI.create(source.sourceUrl()).getPath();
            return path.matches("/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}/?") ? path.split("/")[1] : "";
        } catch (RuntimeException invalid) { return ""; }
    }
    private String firstNonBlank(String a,String b) { return a==null||a.isBlank()?b:a; }

    public record PublicJob(String title,String company,String location,String description,String postedAt,List<String> tags,String applicationUrl,String sourceUrl,Instant deadlineAt,String salary) {
        public PublicJob(String title,String company,String location,String description,String postedAt,List<String> tags,String applicationUrl,String sourceUrl,Instant deadlineAt) {
            this(title,company,location,description,postedAt,tags,applicationUrl,sourceUrl,deadlineAt,"");
        }
        public PublicJob(String title,String company,String location,String description,String postedAt,List<String> tags,String applicationUrl,String sourceUrl) {
            this(title,company,location,description,postedAt,tags,applicationUrl,sourceUrl,null,"");
        }
        public boolean expired() { return deadlineAt != null && !deadlineAt.isAfter(Instant.now()); }
    }
    public record SourceStatus(String board,String status,Instant checkedAt,int matchingSampleCount) {}
    public record SearchResult(String query,String source,String sourceUrl,Instant retrievedAt,boolean stale,List<PublicJob> jobs,List<SourceStatus> sources) {
        public SearchResult(String query,String source,String sourceUrl,Instant retrievedAt,boolean stale,List<PublicJob> jobs) {
            this(query,source,sourceUrl,retrievedAt,stale,jobs,List.of());
        }
    }
    enum FeedKind { ARBEITNOW, GREENHOUSE, LEVER, SMARTRECRUITERS, ASHBY }
    record FeedSource(URI apiUrl,String name,String sourceUrl,FeedKind kind) {}
    private record Cache(Instant retrievedAt,List<PublicJob> jobs,boolean stale,String etag,String lastModified) {
        Cache(Instant at,List<PublicJob> jobs,boolean stale){this(at,jobs,stale,"","");}
    }
}
