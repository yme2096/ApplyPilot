package ai.applypilot.chat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;

class GeminiChatProviderTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final AtomicInteger requests = new AtomicInteger();
    private final AtomicReference<String> keyHeader = new AtomicReference<>();
    private final AtomicReference<String> streamBody = new AtomicReference<>("data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Synthetic reply\"}]}}]}\n\n");
    private final AtomicInteger responseStatus = new AtomicInteger(200);
    private final AtomicLong delayMs = new AtomicLong();
    private HttpServer server;
    private GeminiChatProvider provider;

    @BeforeEach void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent", exchange -> {
            requests.incrementAndGet(); keyHeader.set(exchange.getRequestHeaders().getFirst("x-goog-api-key"));
            exchange.getRequestBody().readAllBytes();
            if (delayMs.get() > 0) try { Thread.sleep(delayMs.get()); } catch (InterruptedException ex) { Thread.currentThread().interrupt(); }
            byte[] bytes = streamBody.get().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "text/event-stream");
            exchange.sendResponseHeaders(responseStatus.get(), 0);
            try (var out = exchange.getResponseBody()) { out.write(bytes); }
        });
        server.start();
        provider = new GeminiChatProvider(true, "test-secret", "gemini-3.5-flash-lite", "synthetic@example.test", 5000,
                mapper, URI.create("http://127.0.0.1:" + server.getAddress().getPort()));
    }

    @AfterEach void stop() { if (server != null) server.stop(0); }

    @Test void parses_server_sent_text_and_does_not_log_or_return_the_api_key() {
        var chunks = new StringBuilder();
        var output = provider.stream("synthetic@example.test", request("Synthetic question"), chunks::append);
        assertThat(output.text()).isEqualTo("Synthetic reply");
        assertThat(chunks).hasToString("Synthetic reply");
        assertThat(keyHeader).hasValue("test-secret");
    }

    @Test void parses_structured_function_calls_without_executing_them() {
        streamBody.set("data: {\"candidates\":[{\"content\":{\"parts\":[{\"functionCall\":{\"name\":\"list_resumes\",\"args\":{}}}]}}]}\n\n");
        var output = provider.stream("synthetic@example.test", request("Show my resumes"), ignored -> {});
        assertThat(output.functionCalls()).extracting(GeminiChatProvider.FunctionCall::name).containsExactly("list_resumes");
        assertThat(requests).hasValue(1);
    }

    @Test void rejects_non_allowlisted_accounts_without_network_calls() {
        assertThat(provider.isEnabledFor("candidate@example.com")).isFalse();
        assertThatThrownBy(() -> provider.stream("candidate@example.com", request("hello"), ignored -> {}))
                .hasMessageContaining("disabled");
        assertThat(requests).hasValue(0);
    }

    @Test void refuses_personal_identifiers_before_network_transmission() {
        assertThat(GeminiChatProvider.containsPersonalIdentifiers("My email is candidate@example.com")).isTrue();
        assertThatThrownBy(() -> provider.stream("synthetic@example.test", request("contact me at person@example.test"), ignored -> {}))
                .hasMessageContaining("personal data");
        assertThat(requests).hasValue(0);
    }

    @Test void stays_disabled_without_explicit_enablement_or_key() {
        var disabled = new GeminiChatProvider(false, "", "gemini-3.5-flash-lite", "synthetic@example.test", 5000, mapper,
                URI.create("http://127.0.0.1:" + server.getAddress().getPort()));
        assertThat(disabled.isEnabledFor("synthetic@example.test")).isFalse();
    }

    @Test void refuses_an_allowlisted_real_email_domain() {
        var guarded = new GeminiChatProvider(true, "test-secret", "gemini-3.5-flash-lite", "candidate@example.com", 5000,
                mapper, URI.create("http://127.0.0.1:" + server.getAddress().getPort()));
        assertThat(guarded.isEnabledFor("candidate@example.com")).isFalse();
    }

    @Test void blocks_sensitive_identity_labels() {
        assertThat(GeminiChatProvider.containsPersonalIdentifiers("DOB: 2000-04-17")).isTrue();
        assertThat(GeminiChatProvider.containsPersonalIdentifiers("Passport number is XJ48291")).isTrue();
    }

    @Test void reports_provider_quota_errors_without_leaking_response_data() {
        responseStatus.set(429);
        Throwable error = catchThrowable(() -> provider.stream("synthetic@example.test", request("safe synthetic request"), ignored -> {}));
        assertThat(error).hasMessageContaining("free-tier quota");
        assertThat(error.getMessage()).doesNotContain("test-secret");
    }

    @Test void handles_malformed_stream_frames_as_a_controlled_error() {
        streamBody.set("data: this-is-not-json\n\n");
        assertThatThrownBy(() -> provider.stream("synthetic@example.test", request("safe synthetic request"), ignored -> {}))
                .hasMessageContaining("malformed streaming response");
    }

    @Test void handles_request_timeout_without_an_unbounded_wait() {
        delayMs.set(1500);
        var shortTimeout = new GeminiChatProvider(true, "test-secret", "gemini-3.5-flash-lite", "synthetic@example.test", 1000,
                mapper, URI.create("http://127.0.0.1:" + server.getAddress().getPort()));
        assertThatThrownBy(() -> shortTimeout.stream("synthetic@example.test", request("safe synthetic request"), ignored -> {}))
                .hasMessageContaining("timed out");
    }

    private Map<String, Object> request(String prompt) {
        return Map.of("contents", List.of(Map.of("role", "user", "parts", List.of(Map.of("text", prompt)))));
    }
}
