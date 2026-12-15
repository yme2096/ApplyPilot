package ai.applypilot.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

@Component
public class OllamaLanguageModelProvider implements LanguageModelProvider {
    private final String provider;
    private final String baseUrl;
    private final String model;
    private final Duration timeout;
    private final ObjectMapper mapper;
    private final HttpClient client;
    private final int retryCount;
    private final Duration retryDelay;
    private final String keepAlive;

    @Autowired
    public OllamaLanguageModelProvider(
        @Value("${app.ai.provider:none}") String provider,
        @Value("${app.ai.base-url:http://localhost:11434}") String baseUrl,
        @Value("${app.ai.model:qwen2.5:3b}") String model,
        @Value("${app.ai.timeout-ms:30000}") long timeoutMs,
        ObjectMapper mapper,
        @Value("${app.ai.retry-count:1}") int retryCount,
        @Value("${app.ai.retry-delay-ms:500}") long retryDelayMs,
        @Value("${app.ai.keep-alive:5m}") String keepAlive
    ) {
        this.provider = provider == null ? "none" : provider.trim().toLowerCase();
        this.baseUrl = baseUrl == null || baseUrl.isBlank() ? "http://localhost:11434" : baseUrl.trim();
        this.model = model == null ? "" : model.trim();
        this.timeout = Duration.ofMillis(Math.max(1000, Math.min(timeoutMs, 120_000)));
        this.mapper = mapper;
        this.client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        this.retryCount = Math.max(0, Math.min(retryCount, 2));
        this.retryDelay = Duration.ofMillis(Math.max(0, Math.min(retryDelayMs, 3000)));
        this.keepAlive = keepAlive == null || keepAlive.isBlank() ? "5m" : keepAlive.trim();
    }

    public OllamaLanguageModelProvider(String provider, String baseUrl, String model, long timeoutMs, ObjectMapper mapper) {
        this(provider, baseUrl, model, timeoutMs, mapper, 1, 500, "5m");
    }

    @Override
    public boolean isConfigured() {
        return provider.equals("ollama") && !model.isBlank();
    }

    public boolean isAvailable() {
        if (!isConfigured()) return false;
        try {
            URI tags = URI.create(endpoint().toString().replaceFirst("/api/chat$", "/api/tags"));
            HttpRequest request = HttpRequest.newBuilder(tags).timeout(Duration.ofSeconds(3)).GET().build();
            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) return false;
            JsonNode models = mapper.readTree(response.body()).path("models");
            for (JsonNode available : models) {
                String name = available.path("name").asText("");
                if (name.equals(model) || (model.indexOf(':') < 0 && name.equals(model + ":latest"))) return true;
            }
        } catch (Exception ignored) { /* Report unavailable without logging endpoint details or candidate data. */ }
        return false;
    }

    @Override
    public JsonNode generateJson(String systemPrompt, String userPrompt) {
        if (!isConfigured()) {
            throw new AiProviderException(AiProviderException.Kind.DISABLED, "Local AI is disabled or no model is configured.");
        }
        try {
            URI endpoint = URI.create(baseUrl.endsWith("/") ? baseUrl + "api/chat" : baseUrl + "/api/chat");
            if (!List.of("http", "https").contains(endpoint.getScheme()) || endpoint.getHost() == null || endpoint.getUserInfo() != null) {
                throw new IllegalArgumentException("Invalid Ollama base URL configuration.");
            }
            String host = endpoint.getHost().toLowerCase();
            if (host.startsWith("[") && host.endsWith("]")) host = host.substring(1, host.length() - 1);
            if (!List.of("localhost", "127.0.0.1", "::1", "host.docker.internal").contains(host)) {
                throw new IllegalArgumentException("Ollama must use a local endpoint; remote AI providers are not enabled.");
            }
            var payload = Map.of(
                "model", model,
                "stream", false,
                "keep_alive", keepAlive,
                "format", "json",
                "messages", List.of(
                    Map.of("role", "system", "content", systemPrompt),
                    Map.of("role", "user", "content", userPrompt)
                ),
                "options", Map.of("temperature", 0.2)
            );
            String body = mapper.writeValueAsString(payload);
            HttpRequest request = HttpRequest.newBuilder(endpoint)
                .timeout(timeout)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();
            HttpResponse<String> response = sendWithTransientRetry(request);
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new AiProviderException(AiProviderException.Kind.UNAVAILABLE,
                    response.statusCode() == 404 ? "The configured Ollama model is not available." : "Local Ollama is unavailable.");
            }
            JsonNode responseJson = mapper.readTree(response.body());
            String content = responseJson.path("message").path("content").asText("").trim();
            if (content.isBlank()) throw new IllegalArgumentException("Ollama returned empty content.");
            if (content.startsWith("```") && content.endsWith("```")) {
                content = content.substring(content.indexOf('\n') + 1, content.length() - 3).trim();
            }
            JsonNode generated = mapper.readTree(content);
            if (generated == null || !generated.isObject()) throw new IllegalArgumentException("Ollama returned malformed JSON.");
            return generated;
        } catch (AiProviderException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new AiProviderException(AiProviderException.Kind.INVALID_RESPONSE, "Local Ollama returned an unusable response.", ex);
        }
    }

    /** Streams Ollama's NDJSON chat response; candidate content stays on the configured local endpoint. */
    public void streamText(String systemPrompt, String userPrompt, Consumer<String> onToken) {
        if (!isConfigured()) throw new AiProviderException(AiProviderException.Kind.DISABLED, "Local AI is disabled or no model is configured.");
        try {
            URI endpoint = endpoint();
            String body = mapper.writeValueAsString(Map.of("model", model, "stream", true, "keep_alive", keepAlive,
                    "messages", List.of(Map.of("role", "system", "content", systemPrompt), Map.of("role", "user", "content", userPrompt)),
                    "options", Map.of("temperature", 0.2)));
            HttpRequest request = HttpRequest.newBuilder(endpoint).timeout(timeout).header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body)).build();
            HttpResponse<java.util.stream.Stream<String>> response = sendStreamingWithTransientRetry(request);
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                response.body().close();
                throw new AiProviderException(AiProviderException.Kind.UNAVAILABLE,
                        response.statusCode() == 404 ? "The configured Ollama model is not available." : "Local Ollama is unavailable.");
            }
            var emitted = new java.util.concurrent.atomic.AtomicBoolean();
            try (var lines = response.body()) {
                lines.forEach(line -> {
                    try {
                        JsonNode frame = mapper.readTree(line);
                        String token = frame.path("message").path("content").asText("");
                        if (!token.isEmpty()) { emitted.set(true); onToken.accept(token); }
                        if (frame.path("error").isTextual()) throw new StreamFailure();
                    } catch (StreamFailure ex) { throw ex; }
                    catch (Exception ex) { throw new StreamFailure(); }
                });
            }
            if (!emitted.get()) throw new AiProviderException(AiProviderException.Kind.INVALID_RESPONSE, "Local Ollama returned an empty stream.");
        } catch (AiProviderException ex) { throw ex; }
        catch (InterruptedException ex) { Thread.currentThread().interrupt(); throw new AiProviderException(AiProviderException.Kind.UNAVAILABLE, "Local Ollama request was interrupted.", ex); }
        catch (java.net.http.HttpTimeoutException ex) { throw new AiProviderException(AiProviderException.Kind.UNAVAILABLE, "Local Ollama request timed out.", ex); }
        catch (Exception ex) { throw new AiProviderException(AiProviderException.Kind.INVALID_RESPONSE, "Local Ollama returned an unusable stream.", ex); }
    }

    private HttpResponse<String> sendWithTransientRetry(HttpRequest request) {
        for (int attempt = 0; ; attempt++) {
            try {
                HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
                if (!transientStatus(response.statusCode()) || attempt >= retryCount) return response;
            } catch (java.net.http.HttpTimeoutException ex) {
                throw new AiProviderException(AiProviderException.Kind.UNAVAILABLE, "Local Ollama request timed out.", ex);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt(); throw new AiProviderException(AiProviderException.Kind.UNAVAILABLE, "Local Ollama request was interrupted.", ex);
            } catch (java.io.IOException ex) {
                if (attempt >= retryCount) throw new AiProviderException(AiProviderException.Kind.UNAVAILABLE, "Local Ollama is unavailable.", ex);
            }
            pauseBeforeRetry();
        }
    }

    private HttpResponse<java.util.stream.Stream<String>> sendStreamingWithTransientRetry(HttpRequest request) throws InterruptedException, java.io.IOException {
        for (int attempt = 0; ; attempt++) {
            HttpResponse<java.util.stream.Stream<String>> response = client.send(request, HttpResponse.BodyHandlers.ofLines());
            if (!transientStatus(response.statusCode()) || attempt >= retryCount) return response;
            response.body().close();
            pauseBeforeRetry();
        }
    }

    private boolean transientStatus(int status) { return status == 429 || status == 502 || status == 503 || status == 504; }
    private void pauseBeforeRetry() {
        try { Thread.sleep(retryDelay.toMillis()); }
        catch (InterruptedException ex) { Thread.currentThread().interrupt(); throw new AiProviderException(AiProviderException.Kind.UNAVAILABLE, "Local Ollama retry was interrupted.", ex); }
    }
    private URI endpoint() {
        URI endpoint = URI.create(baseUrl.endsWith("/") ? baseUrl + "api/chat" : baseUrl + "/api/chat");
        if (!List.of("http", "https").contains(endpoint.getScheme()) || endpoint.getHost() == null || endpoint.getUserInfo() != null)
            throw new IllegalArgumentException("Invalid Ollama base URL configuration.");
        String host = endpoint.getHost().toLowerCase();
        if (host.startsWith("[") && host.endsWith("]")) host = host.substring(1, host.length() - 1);
        if (!List.of("localhost", "127.0.0.1", "::1", "host.docker.internal").contains(host))
            throw new IllegalArgumentException("Ollama must use a local endpoint; remote AI providers are not enabled.");
        return endpoint;
    }
    private static final class StreamFailure extends RuntimeException {}
}
