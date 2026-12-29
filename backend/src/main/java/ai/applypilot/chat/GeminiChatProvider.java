package ai.applypilot.chat;

import ai.applypilot.ai.AiProviderException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.*;
import java.util.function.Consumer;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/** Gemini streaming adapter. Calls are disabled unless explicitly enabled and the exact account is allow-listed. */
@Component
public class GeminiChatProvider {
    private static final URI API = URI.create("https://generativelanguage.googleapis.com/v1beta");
    private static final Pattern EMAIL = Pattern.compile("(?i)\\b[\\w.%+-]+@[\\w.-]+\\.[a-z]{2,}\\b");
    private static final Pattern PHONE = Pattern.compile("(?<!\\w)(?:\\+?\\d[\\d .()/-]{7,}\\d)(?!\\w)");
    private static final Pattern SENSITIVE_INTRO = Pattern.compile("(?i)\\b(my name is|my phone (?:is|number is)|my email is|my address is|social security number)\\b");
    private static final Pattern SENSITIVE_LABEL = Pattern.compile("(?i)\\b(?:date of birth|dob|passport number|national id|government id|driver'?s license|bank account)\\s*(?:is|:|#)?\\s*[\\p{Alnum}/-]{3,}");

    @Autowired(required=false) private ai.applypilot.config.CardlessPolicy publicBudget;
    private final boolean enabled;
    private boolean publicEnabled;
    private final String apiKey;
    private final String model;
    private final Set<String> allowlistedEmails;
    private final Duration timeout;
    private final ObjectMapper mapper;
    private final HttpClient client;
    private final URI apiBase;

    @Autowired
    public GeminiChatProvider(
            @Value("${app.ai.gemini.enabled:false}") boolean enabled,
            @Value("${app.ai.gemini.api-key:}") String apiKey,
            @Value("${app.ai.gemini.model:gemini-3.5-flash-lite}") String model,
            @Value("${app.ai.gemini.synthetic-email-allowlist:}") String allowlist,
            @Value("${app.ai.gemini.timeout-ms:30000}") long timeoutMs,
            @Value("${app.ai.gemini.public-enabled:false}") boolean publicEnabled,
            ObjectMapper mapper) {
        this(enabled, apiKey, model, allowlist, timeoutMs, mapper, API);
        this.publicEnabled = publicEnabled;
    }

    GeminiChatProvider(boolean enabled, String apiKey, String model, String allowlist, long timeoutMs,
                       ObjectMapper mapper, URI apiBase) {
        this.enabled = enabled;
        this.publicEnabled = false;
        this.apiKey = Objects.requireNonNullElse(apiKey, "").trim();
        this.model = Objects.requireNonNullElse(model, "").trim();
        this.allowlistedEmails = Arrays.stream(Objects.requireNonNullElse(allowlist, "").split(","))
                .map(String::trim).map(s -> s.toLowerCase(Locale.ROOT)).filter(s -> !s.isBlank()).collect(java.util.stream.Collectors.toUnmodifiableSet());
        this.timeout = Duration.ofMillis(Math.clamp(timeoutMs, 1000, 120000));
        this.mapper = mapper;
        this.apiBase = apiBase;
        this.client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    }

    public boolean isEnabledFor(String email) {
        if (!enabled || apiKey.isBlank() || model.isBlank() || email == null) return false;
        String normalized = email.trim().toLowerCase(Locale.ROOT);
        boolean syntheticDomain = normalized.endsWith(".test") || normalized.endsWith(".example") || normalized.endsWith(".invalid");
        return syntheticDomain && allowlistedEmails.contains(normalized);
    }

    public static boolean containsPersonalIdentifiers(String text) {
        if (text == null) return false;
        return EMAIL.matcher(text).find() || PHONE.matcher(text).find() || SENSITIVE_INTRO.matcher(text).find() || SENSITIVE_LABEL.matcher(text).find();
    }

    private boolean containsPersonalIdentifiersInPayload(JsonNode node, String fieldName) {
        if (node == null || node.isNull()) return false;
        if (node.isObject()) {
            var fields = node.fields();
            while (fields.hasNext()) {
                var field = fields.next();
                String name = field.getKey().toLowerCase(Locale.ROOT);
                // Opaque identifiers and dates are machine metadata, not candidate prose. Scanning
                // UUIDs as phone numbers blocked valid, owner-scoped function-call continuations.
                boolean opaqueId = name.equals("id") || name.endsWith("_id") || Set.of("userid", "candidateid", "jobid", "resumeid", "sourceid", "applicationid", "bundleid", "conversationid", "messageid").contains(name);
                boolean dateMetadata = name.equals("version") || name.endsWith("_date") || Set.of("createdat", "updatedat", "postedat", "savedat", "expiresat", "completedat", "scheduledat", "retrievedat", "issuedate", "expirationdate", "startdate", "enddate").contains(name);
                if (opaqueId || dateMetadata) continue;
                if (containsPersonalIdentifiersInPayload(field.getValue(), field.getKey())) return true;
            }
            return false;
        }
        if (node.isArray()) {
            for (JsonNode child : node) if (containsPersonalIdentifiersInPayload(child, fieldName)) return true;
            return false;
        }
        return node.isTextual() && containsPersonalIdentifiers(node.asText());
    }

    public ModelOutput stream(String email, Map<String, Object> request, Consumer<String> onText) {
        if (!isEnabledFor(email)) throw new AiProviderException(AiProviderException.Kind.DISABLED, "Gemini is disabled for this account.");
        Object contents = request.get("contents");
        if (!(contents instanceof List<?> list) || list.isEmpty()) throw new AiProviderException(AiProviderException.Kind.INVALID_RESPONSE, "Gemini request is incomplete.");
        for (Object item : list) {
            try {
                JsonNode content = mapper.valueToTree(item);
                if (containsPersonalIdentifiersInPayload(content, null)) throw new AiProviderException(AiProviderException.Kind.DISABLED, "This request contains personal data and was not sent to Gemini.");
            } catch (AiProviderException ex) { throw ex; }
            catch (Exception ex) { throw new AiProviderException(AiProviderException.Kind.INVALID_RESPONSE, "Gemini request is invalid.", ex); }
        }
        return sendRequest(request, onText);
    }

    public boolean publicAvailable() {
        return publicEnabled && !apiKey.isBlank() && !model.isBlank();
    }

    /** Only closed, non-personal templates cross this boundary. No user text or account data is accepted. */
    public ModelOutput publicGuidance(PublicTopic topic, Consumer<String> onText) {
        return publicGuidance(topic, Set.of(), onText);
    }

    /** Facets are selected locally from a fixed public vocabulary, never copied from a message. */
    static Set<String> publicFacets(String content) {
        String text=Objects.requireNonNullElse(content,"").toLowerCase(Locale.ROOT);
        Map<String,String> vocabulary=Map.ofEntries(
            Map.entry("java","Java"), Map.entry("spring boot","Spring Boot"),
            Map.entry("python","Python"), Map.entry("react","React"),
            Map.entry("backend","backend engineering"), Map.entry("full stack","full-stack engineering"),
            Map.entry("ats","ATS formatting"), Map.entry("internship","internships"),
            Map.entry("screening","screening questions"), Map.entry("project","project descriptions"));
        Set<String> result=new TreeSet<>();
        vocabulary.forEach((key,value)->{
            if(Pattern.compile("\\b"+Pattern.quote(key)+"\\b").matcher(text).find()) result.add(value);
        });
        return result;
    }

    ModelOutput publicGuidance(PublicTopic topic, Set<String> facets, Consumer<String> onText) {
        if (!publicAvailable() || topic == null)
            throw new AiProviderException(AiProviderException.Kind.DISABLED, "Public Gemini guidance is disabled.");
        checkPublicBudget();
        String prompt = switch (topic) {
            case RESUME -> "Explain how to tailor an ATS-friendly software engineering resume without inventing qualifications.";
            case SEARCH -> "Explain how to evaluate public software engineering internship listings and eligibility.";
            case APPLICATION -> "Explain how to prepare an application and review screening answers before manual submission.";
            case GENERAL -> "Explain the general workflow for using a job application assistant. Do not claim access to any account.";
        };
        // Revalidate even internal callers so this method cannot carry arbitrary text.
        Set<String> allowed=Set.of("Java","Spring Boot","Python","React","backend engineering",
            "full-stack engineering","ATS formatting","internships","screening questions","project descriptions");
        String context=facets.stream().filter(allowed::contains).sorted().collect(java.util.stream.Collectors.joining(", "));
        if(!context.isEmpty()) prompt += " Relevant public topics: " + context + ".";
        prompt += " Keep the answer concise. Do not imply the candidate has any skill or achievement. Use placeholders for example metrics.";
        return sendRequest(Map.of("contents", List.of(Map.of("role", "user",
                "parts", List.of(Map.of("text", prompt))))), onText);
    }

    public enum PublicTopic { RESUME, SEARCH, APPLICATION, GENERAL }

    public enum Intent { SEARCH, PREPARE, PENDING, DOWNLOAD, START, PAUSE, RESUME, NONE }

    /** Select from locally derived candidates. Raw messages and account context never leave Java. */
    public Intent selectIntent(Set<Intent> candidates) {
        if (!publicAvailable() || candidates.isEmpty()) return Intent.NONE;
        checkPublicBudget();
        var names = candidates.stream().map(Enum::name).sorted().toList();
        // The local router selects only closed public categories. Never include the raw
        // message, profile, search locations, or account context in this request.
        String request = candidates.stream().filter(i -> i != Intent.NONE).sorted()
                .map(i -> switch (i) {
                    case SEARCH -> "Find public job or internship listings.";
                    case PREPARE -> "Prepare resume drafts for eligible jobs.";
                    case PENDING -> "Show pending applications.";
                    case DOWNLOAD -> "Retrieve a saved resume.";
                    case START -> "Start the application preparation agent.";
                    case PAUSE -> "Pause the application preparation agent.";
                    case RESUME -> "Resume the application preparation agent.";
                    default -> "";
                }).collect(java.util.stream.Collectors.joining(" "));
        String prompt = "Public request category: " + request + " Select the best action from these public action labels: " + String.join(", ", names)
                + ". Return a JSON object with one field intent. Use NONE if uncertain.";
        var schema = Map.of("type", "OBJECT", "properties", Map.of("intent",
                Map.of("type", "STRING", "enum", names)), "required", List.of("intent"));
        var output = sendRequest(Map.of("contents", List.of(Map.of("role", "user",
                "parts", List.of(Map.of("text", prompt)))), "generationConfig",
                Map.of("responseMimeType", "application/json", "responseSchema", schema)), ignored -> {});
        try {
            Intent intent = Intent.valueOf(mapper.readTree(output.text()).path("intent").asText(""));
            return candidates.contains(intent) ? intent : Intent.NONE;
        } catch (Exception invalid) { return Intent.NONE; }
    }

    private void checkPublicBudget() {
        if (publicBudget != null) {
            Long count=publicBudget.increment("applypilot:gemini:public:day",86400);
            if(count==null || count>100)
                throw new AiProviderException(AiProviderException.Kind.QUOTA,"Public AI budget reached.");
        }
    }
    private ModelOutput sendRequest(Map<String, Object> request, Consumer<String> onText) {
        URI uri = apiBase.resolve("/v1beta/models/" + model + ":streamGenerateContent?alt=sse");
        try {
            HttpRequest httpRequest = HttpRequest.newBuilder(uri).timeout(timeout)
                    .header("Content-Type", "application/json")
                    .header("x-goog-api-key", apiKey)
                    .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(request))).build();
            HttpResponse<Stream<String>> response = client.send(httpRequest, HttpResponse.BodyHandlers.ofLines());
            try (Stream<String> lines = response.body()) {
                if (response.statusCode() < 200 || response.statusCode() >= 300) {
                    if (response.statusCode() == 429) {
                        throw new AiProviderException(AiProviderException.Kind.QUOTA, "Gemini free-tier quota or rate limit was reached.");
                    }
                    if (response.statusCode() == 400) {
                        throw new AiProviderException(AiProviderException.Kind.INVALID_RESPONSE, "Gemini rejected the request (HTTP 400).");
                    }
                    throw new AiProviderException(AiProviderException.Kind.UNAVAILABLE,
                            response.statusCode() == 404 ? "The configured Gemini model is unavailable." : "Gemini is temporarily unavailable.");
                }
                StringBuilder text = new StringBuilder();
                Map<String, JsonNode> calls = new LinkedHashMap<>();
                lines.filter(line -> line.startsWith("data:")).map(line -> line.substring(5).trim())
                        .filter(data -> !data.isBlank() && !data.equals("[DONE]"))
                        .forEach(data -> consumeEvent(data, text, calls, onText));
                if (text.isEmpty() && calls.isEmpty()) throw new AiProviderException(AiProviderException.Kind.INVALID_RESPONSE, "Gemini returned no usable content.");
                List<FunctionCall> functionCalls = calls.entrySet().stream().map(e -> {
                    JsonNode part = e.getValue();
                    JsonNode call = part.path("functionCall");
                    return new FunctionCall(e.getKey(), call.path("args"), part.path("thoughtSignature").asText(null));
                }).toList();
                return new ModelOutput(text.toString(), functionCalls);
            }
        } catch (AiProviderException ex) { throw ex; }
        catch (java.net.http.HttpTimeoutException ex) { throw new AiProviderException(AiProviderException.Kind.UNAVAILABLE, "Gemini request timed out.", ex); }
        catch (InterruptedException ex) { Thread.currentThread().interrupt(); throw new AiProviderException(AiProviderException.Kind.UNAVAILABLE, "Gemini request was interrupted.", ex); }
        catch (IOException | RuntimeException ex) { throw new AiProviderException(AiProviderException.Kind.INVALID_RESPONSE, "Gemini returned an unusable response.", ex); }
    }

    private void consumeEvent(String data, StringBuilder text, Map<String, JsonNode> calls, Consumer<String> onText) {
        try {
            JsonNode root = mapper.readTree(data);
            JsonNode parts = root.path("candidates").path(0).path("content").path("parts");
            if (!parts.isArray()) return;
            for (JsonNode part : parts) {
                String token = part.path("text").asText("");
                if (!token.isEmpty()) { text.append(token); onText.accept(token); }
                JsonNode call = part.path("functionCall");
                String name = call.path("name").asText("");
                if (!name.isBlank()) calls.put(name, part.deepCopy());
            }
        } catch (Exception ex) { throw new AiProviderException(AiProviderException.Kind.INVALID_RESPONSE, "Gemini returned a malformed streaming response.", ex); }
    }

    public record FunctionCall(String name, JsonNode arguments, String thoughtSignature) {}
    public record ModelOutput(String text, List<FunctionCall> functionCalls) {}
}
