package ai.applypilot.config;

import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ApiExceptionHandlerTest {
    private void uuidEndpoint(UUID id) { }

    @Test
    void malformedPathUuidReturnsControlledBadRequest() throws Exception {
        var parameter = new MethodParameter(getClass().getDeclaredMethod("uuidEndpoint", UUID.class), 0);
        var exception = new MethodArgumentTypeMismatchException("not-a-uuid", UUID.class, "id", parameter, null);

        var response = new ApiExceptionHandler().invalidPathValue(exception);

        assertEquals(400, response.getStatusCode().value());
        assertEquals("BAD_REQUEST", response.getBody().code());
        assertEquals("Request contains an invalid path value.", response.getBody().message());
    }
}
