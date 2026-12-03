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
}
