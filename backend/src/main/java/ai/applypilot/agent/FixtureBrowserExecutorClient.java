package ai.applypilot.agent;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;

/** Calls the internal, fixture-only Playwright service. No employer URL is accepted here. */
@Component
public class FixtureBrowserExecutorClient {
    private final boolean enabled;
    private final URI baseUri;
    private final String token;
    private final HttpClient client;
    private final ObjectMapper mapper;

    public FixtureBrowserExecutorClient(
            @Value("${app.agent.fixture-execution.enabled:false}") boolean enabled,
            @Value("${app.agent.fixture-execution.url:http://browser-executor:8090}") String url,
            @Value("${app.agent.fixture-execution.token:}") String token,
            ObjectMapper mapper) {
        this.enabled = enabled;
        this.baseUri = URI.create(url);
        this.token = token == null ? "" : token;
        this.mapper = mapper;
        this.client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    }

    public boolean enabled() { return enabled && token.length() >= 32 && isLoopbackFixtureService(baseUri); }

    public Map<String, Object> execute(Map<String, Object> payload) {
        if (!enabled()) throw new ExecutorException("FIXTURE_EXECUTOR_DISABLED", 503);
        try {
            URI endpoint = baseUri.resolve("/execute");
            HttpRequest request = HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(90))
                    .header("Content-Type", "application/json")
                    .header("Authorization", "Bearer " + token)
                    .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(payload))).build();
            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new ExecutorException(response.statusCode() == 504 ? "AMBIGUOUS_FIXTURE_RESULT" : "FIXTURE_EXECUTOR_FAILED", response.statusCode());
            }
            Map<String, Object> result = mapper.readValue(response.body(), new TypeReference<>() {});
            if (result == null || result.isEmpty()) throw new ExecutorException("EMPTY_FIXTURE_RESULT", 502);
            return result;
        } catch (ExecutorException ex) {
            throw ex;
        } catch (java.net.http.HttpTimeoutException ex) {
            throw new ExecutorException("AMBIGUOUS_FIXTURE_RESULT", 504, ex);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new ExecutorException("FIXTURE_EXECUTOR_INTERRUPTED", 503, ex);
        } catch (Exception ex) {
            throw new ExecutorException("FIXTURE_EXECUTOR_UNAVAILABLE", 503, ex);
        }
    }

    private static boolean isLoopbackFixtureService(URI uri) {
        return "http".equals(uri.getScheme()) && "browser-executor".equalsIgnoreCase(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 8090) && uri.getUserInfo() == null;
    }

    public static final class ExecutorException extends RuntimeException {
        private final String code;
        private final int status;
        public ExecutorException(String code, int status) { super(code); this.code=code; this.status=status; }
        public ExecutorException(String code, int status, Throwable cause) { super(code, cause); this.code=code; this.status=status; }
        public String code() { return code; }
        public int status() { return status; }
    }
}
