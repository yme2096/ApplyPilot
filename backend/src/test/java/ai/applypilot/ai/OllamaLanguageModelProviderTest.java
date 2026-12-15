package ai.applypilot.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class OllamaLanguageModelProviderTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final AtomicReference<String> content = new AtomicReference<>("{\"answer\":\"Grounded draft\"}");
    private final AtomicReference<String> requestPath = new AtomicReference<>("");
    private final AtomicReference<String> requestBody = new AtomicReference<>("");
    private final AtomicInteger responseStatus = new AtomicInteger(200);
    private final AtomicInteger requestCount = new AtomicInteger();
    private final AtomicInteger delayMs = new AtomicInteger(0);
    private HttpServer server;
    private ExecutorService executor;

    @BeforeEach
    void startServer() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        executor = Executors.newCachedThreadPool();
        server.setExecutor(executor);
        server.createContext("/api/chat", exchange -> {
            requestPath.set(exchange.getRequestURI().getPath());
            String posted = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            requestBody.set(posted);
            int call = requestCount.incrementAndGet();
            if (delayMs.get() > 0) {
                try { Thread.sleep(delayMs.get()); }
                catch (InterruptedException ex) { Thread.currentThread().interrupt(); }
            }
            int status = responseStatus.get() == 503 && call > 1 ? 200 : responseStatus.get();
            boolean stream = posted.contains("\"stream\":true");
            byte[] body = status == 200
                ? (stream ? ("{\"message\":{\"content\":\"Local \"},\"done\":false}\n{\"message\":{\"content\":\"response\"},\"done\":true}\n").getBytes(StandardCharsets.UTF_8)
                    : mapper.writeValueAsBytes(java.util.Map.of("message", java.util.Map.of("content", content.get()))))
                : mapper.writeValueAsBytes(java.util.Map.of("error", "model not found"));
            exchange.sendResponseHeaders(status, stream ? 0 : body.length);
            try (var output = exchange.getResponseBody()) { output.write(body); }
        });
        server.createContext("/api/tags", exchange -> {
            byte[] body = mapper.writeValueAsBytes(java.util.Map.of("models", java.util.List.of(java.util.Map.of("name", "qwen2.5:3b"))));
            exchange.sendResponseHeaders(200, body.length);
            try (var output = exchange.getResponseBody()) { output.write(body); }
        });
        server.start();
    }

    @AfterEach
    void stopServer() {
        if (server != null) server.stop(0);
        if (executor != null) executor.shutdownNow();
    }

    @Test
    void sends_chat_request_to_configured_model_without_pull() {
        var result = provider("ollama", "qwen2.5:3b", 5000).generateJson("system", "user");
        assertThat(result.path("answer").asText()).isEqualTo("Grounded draft");
        assertThat(requestPath.get()).isEqualTo("/api/chat");
        assertThat(requestBody.get()).contains("qwen2.5:3b", "\"format\":\"json\"", "\"keep_alive\":\"5m\"");
        assertThat(requestPath.get()).doesNotContain("pull");
    }

    @Test
    void remains_disabled_without_provider_and_model() {
        var disabled = provider("none", "", 1000);
        assertThat(disabled.isConfigured()).isFalse();
        assertThatThrownBy(() -> disabled.generateJson("system", "user"))
            .isInstanceOf(AiProviderException.class)
            .extracting(ex -> ((AiProviderException) ex).kind()).isEqualTo(AiProviderException.Kind.DISABLED);
        assertThat(requestPath.get()).isEmpty();
        assertThat(provider("ollama", "", 1000).isConfigured()).isFalse();
    }

    @Test
    void reports_missing_model_without_attempting_a_download() {
        responseStatus.set(404);
        assertThatThrownBy(() -> provider("ollama", "missing-model", 5000).generateJson("system", "user"))
            .isInstanceOf(AiProviderException.class)
            .extracting(ex -> ((AiProviderException) ex).kind()).isEqualTo(AiProviderException.Kind.UNAVAILABLE);
        assertThat(requestPath.get()).isEqualTo("/api/chat");
    }

    @Test
    void reports_malformed_model_json() {
        content.set("not a JSON object");
        assertThatThrownBy(() -> provider("ollama", "qwen2.5:3b", 5000).generateJson("system", "user"))
            .isInstanceOf(AiProviderException.class)
            .extracting(ex -> ((AiProviderException) ex).kind()).isEqualTo(AiProviderException.Kind.INVALID_RESPONSE);
    }

    @Test
    void reports_timeout_as_unavailable() {
        delayMs.set(1500);
        assertThatThrownBy(() -> provider("ollama", "qwen2.5:3b", 1000).generateJson("system", "user"))
            .isInstanceOf(AiProviderException.class)
            .extracting(ex -> ((AiProviderException) ex).kind()).isEqualTo(AiProviderException.Kind.UNAVAILABLE);
    }

    @Test
    void refuses_remote_hosts_to_prevent_cloud_calls() {
        var remote = new OllamaLanguageModelProvider("ollama", "https://ollama.com", "some-model", 5000, mapper);
        assertThatThrownBy(() -> remote.generateJson("system", "user"))
            .isInstanceOf(AiProviderException.class)
            .extracting(ex -> ((AiProviderException) ex).kind()).isEqualTo(AiProviderException.Kind.INVALID_RESPONSE);
        assertThat(requestPath.get()).isEmpty();
    }

    @Test
    void retries_one_transient_service_unavailable_response() {
        responseStatus.set(503);
        var result = provider("ollama", "qwen2.5:3b", 5000).generateJson("system", "user");
        assertThat(result.path("answer").asText()).isEqualTo("Grounded draft");
        assertThat(requestCount.get()).isEqualTo(2);
    }

    @Test
    void streams_local_tokens_from_ollama_ndjson() {
        var tokens = new java.util.ArrayList<String>();
        provider("ollama", "qwen2.5:3b", 5000).streamText("system", "private synthetic prompt", tokens::add);
        assertThat(tokens).containsExactly("Local ", "response");
        assertThat(requestBody.get()).contains("\"stream\":true", "\"keep_alive\":\"5m\"", "private synthetic prompt");
    }

    @Test
    void health_check_requires_the_configured_model_to_be_installed() {
        assertThat(provider("ollama", "qwen2.5:3b", 5000).isAvailable()).isTrue();
        assertThat(provider("ollama", "missing:latest", 5000).isAvailable()).isFalse();
    }

    private OllamaLanguageModelProvider provider(String name, String model, long timeoutMs) {
        return new OllamaLanguageModelProvider(name, "http://127.0.0.1:" + server.getAddress().getPort(), model, timeoutMs, mapper);
    }
}
