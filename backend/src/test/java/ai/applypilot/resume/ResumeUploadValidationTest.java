package ai.applypilot.resume;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;
import java.net.InetSocketAddress;
import java.nio.file.Path;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class ResumeUploadValidationTest {
    @TempDir Path storage;

    @Test void rejectedOrUnavailableParsingDoesNotCreateAnUnusableResume() throws Exception {
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        var status=new java.util.concurrent.atomic.AtomicInteger(422);
        server.createContext("/v1/resumes/parse-raw",exchange->{
            exchange.sendResponseHeaders(status.get(),-1);exchange.close();
        });
        server.start();
        try {
            var resumes=mock(ResumeRepository.class);
            var versions=mock(ResumeVersionRepository.class);
            var service=new ResumeService(resumes,versions,storage.toString(),
                "http://127.0.0.1:"+server.getAddress().getPort(),new ObjectMapper());
            var file=new MockMultipartFile("file","fictional.pdf","application/pdf","%PDF-test".getBytes());
            for(int expected:new int[]{422,503}) {
                status.set(expected==422?422:500);
                assertThatThrownBy(()->service.upload(UUID.randomUUID(),file))
                    .isInstanceOfSatisfying(ResponseStatusException.class,e->assertThat(e.getStatusCode().value()).isEqualTo(expected));
            }
            verifyNoInteractions(resumes,versions);
            try(var files=java.nio.file.Files.list(storage)){assertThat(files).isEmpty();}
        } finally {server.stop(0);}
    }
}
