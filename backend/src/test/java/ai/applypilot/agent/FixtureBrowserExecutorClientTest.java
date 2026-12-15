package ai.applypilot.agent;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class FixtureBrowserExecutorClientTest {
    private static final String TOKEN="fixture-test-token-that-is-longer-than-32-characters";

    @Test void enables_only_internal_fixture_service_with_long_token() {
        assertTrue(new FixtureBrowserExecutorClient(true,"http://browser-executor:8090",TOKEN,new ObjectMapper()).enabled());
        assertFalse(new FixtureBrowserExecutorClient(true,"http://localhost:8090",TOKEN,new ObjectMapper()).enabled());
        assertFalse(new FixtureBrowserExecutorClient(true,"https://browser-executor:8090",TOKEN,new ObjectMapper()).enabled());
        assertFalse(new FixtureBrowserExecutorClient(true,"http://browser-executor:8090","short",new ObjectMapper()).enabled());
        assertFalse(new FixtureBrowserExecutorClient(false,"http://browser-executor:8090",TOKEN,new ObjectMapper()).enabled());
    }
}
