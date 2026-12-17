package ai.applypilot.jobs;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class CloudBoardJobUrlTest {
    @Test void acceptsOnlyCanonicalPublicPostingLinksAndDropsTracking() {
        assertEquals("https://boards.greenhouse.io/company/jobs/123",
            JobIngestionService.cloudBoardJobUrl("https://boards.greenhouse.io/company/jobs/123?email=private"));
        assertEquals("https://jobs.lever.co/company/12345678-1234-1234-1234-123456789abc",
            JobIngestionService.cloudBoardJobUrl("https://jobs.lever.co/company/12345678-1234-1234-1234-123456789abc/apply/"));
    }
    @Test void rejectsPrivateOrUnrelatedDestinations() {
        for (String url : new String[]{"http://boards.greenhouse.io/company/jobs/123",
            "https://boards.greenhouse.io.evil.test/company/jobs/123",
            "https://user@boards.greenhouse.io/company/jobs/123","https://127.0.0.1/jobs/123",
            "https://boards.greenhouse.io/company"})
            assertThrows(ResponseStatusException.class,()->JobIngestionService.cloudBoardJobUrl(url));
    }
}
