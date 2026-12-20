package ai.applypilot.jobs;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.InputStream;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** Opt-in public read-only check. Run with -Dtest=PublicBoardLiveIT. No candidate or database access. */
class PublicBoardLiveIT {
    @Test void searchesRealConfiguredBoardsWithoutSendingPersonalDetails() throws Exception {
        var discovery=new PublicJobDiscoveryService(new ObjectMapper());
        try (InputStream stream=getClass().getResourceAsStream("/application-realcloud.yml")) {
            assertNotNull(stream);
            String boards=new String(stream.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8)
                .lines().map(String::trim).filter(line->line.startsWith("boards: ")).findFirst().orElseThrow().substring(8);
            ReflectionTestUtils.setField(discovery,"curatedBoards",boards);
            ReflectionTestUtils.setField(discovery,"realCloud",true);
        }
        int listed=0;
        for (String role:List.of("software","java","backend","full-stack")) {
            var result=discovery.searchCurated(role,"Bangalore,Hyderabad,Chennai,remote");
            System.out.println("Public "+role+" matches: "+result.jobs().size());
            assertFalse(result.stale());
            Set<String> unique=new HashSet<>();
            for (var job:result.jobs()) {
                assertTrue(unique.add(job.applicationUrl()));
                assertTrue(job.applicationUrl().startsWith("https://"));
                assertFalse(job.expired());
                String status=new EligibilityAnalyzer().analyze(job.title(),job.description(),2028).status();
                System.out.println(job.title()+" | "+job.location()+" | "+status+" | "+job.applicationUrl());
                listed++;
            }
        }
        assertTrue(listed>0,"No India or remote internships returned by the configured public boards");
    }
}
