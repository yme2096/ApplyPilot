package ai.applypilot.resume;

import org.junit.jupiter.api.Test;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import static org.assertj.core.api.Assertions.assertThat;

class RoleResumeQualityTest {
    private static final String SOURCE = """
        Alex Example
        alex@example.test | https://example.test
        SKILLS
        Java, Spring Boot, SQL, Python, Git, React, TypeScript, AWS, Docker, Kubernetes, Rust, C++, Linux
        PROJECTS
        Service Ledger
        - Built a Java Spring Boot service using SQL.

        Product Dashboard
        - Built a React TypeScript dashboard using REST APIs.

        Cloud Lab
        - Built a Docker deployment using AWS and Kubernetes.

        Systems Lab
        - Built a Rust and C++ tool using Linux.

        Code Practice
        - Worked on a Python testing tool using Git and SQL.
        EDUCATION
        BSc Computer Science, Example University, 2028
        """;
    record Scenario(String key,String title,String description,String project,String summary) {}
    @Test void fiveRolesSelectEvidenceAndPreserveFacts() throws Exception {
        var cases = List.of(
            new Scenario("java-backend","Java Backend Engineer","Required Java, Spring Boot, SQL and REST APIs. Build backend services.","Service Ledger","Backend software engineering"),
            new Scenario("software","Software Engineer","Build reliable software with Python, Git and SQL. Write automated tests.","Code Practice","Software engineering"),
            new Scenario("full-stack","Full Stack Developer","Build full stack web products using React, TypeScript and REST APIs.","Product Dashboard","Full-stack software engineering"),
            new Scenario("cloud","Cloud Engineer","Operate AWS infrastructure with Docker and Kubernetes.","Cloud Lab","Cloud software engineering"),
            new Scenario("systems","Systems Software Engineer","Develop low-level tools in Rust and C++ on Linux.","Systems Lab","Systems software engineering")
        );
        Path output = Path.of("target","role-quality");
        Files.createDirectories(output);
        for (var c : cases) {
            String result = TailoringEngine.tailor(SOURCE,c.description(),c.title());
            String projects = result.substring(result.indexOf("PROJECTS"));
            assertThat(projects.lines().skip(1).filter(line -> !line.isBlank()).findFirst()).contains(c.project());
            assertThat(result).contains(c.summary(), "Example University, 2028").doesNotContain("Kubernetes expert");
            Files.writeString(output.resolve(c.key()+".txt"),result);
        }
    }
}
