package ai.applypilot.resume;

import java.util.*;
import java.util.stream.Collectors;

public final class TailoringEngine {
    private TailoringEngine() {}

    private static final Set<String> STOP_WORDS = Set.of(
        "the","a","an","and","or","but","in","on","at","to","for","of","with","by",
        "from","is","are","was","were","be","been","being","have","has","had","do",
        "does","did","will","would","could","should","may","might","must","shall",
        "this","that","these","those","we","you","your","our","their","its","it",
        "as","if","when","then","than","so","not","no","nor","yet","both","either",
        "neither","each","more","most","other","some","such","only","own","same",
        "few","into","through","during","before","after",
        "above","below","between","out","up","down","about","against","within"
    );

    public static List<String> extractKeywords(String jobDescription) {
        if (jobDescription == null || jobDescription.isBlank()) return List.of();
        return TECHNOLOGIES.stream().filter(t -> java.util.regex.Pattern.compile(
            "(?i)(?<![a-z0-9+#])"+java.util.regex.Pattern.quote(t)+"(?![a-z0-9+#])")
            .matcher(jobDescription).find()).toList();
    }
    public static List<String> matchedKeywords(String description,String resume) {
        if(resume==null)return List.of();
        return extractKeywords(description).stream().filter(t->java.util.regex.Pattern.compile(
            "(?i)(?<![a-z0-9+#])"+java.util.regex.Pattern.quote(t)+"(?![a-z0-9+#])").matcher(resume).find()).toList();
    }

    public static String tailor(String resumeText, String jobDescription, String targetRole) {
        if (resumeText == null || resumeText.isBlank()) return "";
        var terms = extractKeywords(jobDescription).stream().map(t->t.toLowerCase(Locale.ROOT)).collect(Collectors.toSet());
        String focus = roleFocus(targetRole, jobDescription);
        var priorities = rolePriorities(focus);
        var lines = resumeText.replace("\r\n", "\n").replace('\r','\n').split("\n", -1);
        var output = new ArrayList<String>();
        boolean skills = false;
        for (int index = 0; index < lines.length; index++) {
            String line = lines[index];
            String heading = line.trim().replaceAll(":$", "").toLowerCase(Locale.ROOT);
            if (heading.matches("(selected |academic |personal |key )?projects")) {
                output.add(line);
                int end = index + 1;
                while (end < lines.length && !lines[end].trim().replaceAll(":$", "").toLowerCase(Locale.ROOT)
                        .matches("(technical |core |key )?skills|technologies|(selected |academic |personal |key )?projects|education|experience|work experience|professional experience|certifications?|achievements?|summary|professional summary|internships?|awards|leadership|activities|languages|links|interests|references")) end++;
                var section = String.join("\n", Arrays.copyOfRange(lines, index + 1, end));
                var groups = new ArrayList<>(Arrays.asList(section.strip().split("\\n\\s*\\n")));
                if (groups.size() > 1 && groups.stream().allMatch(g -> g.contains("\n") && !g.stripLeading().matches("(?s)^[-•*].*"))) {
                    java.util.function.ToIntFunction<String> score = group ->
                        relevance(group, terms) + 4 * technologyMatches(group, priorities);
                    groups.sort(Comparator.comparingInt(score).reversed());
                    // Keep all tied projects. Omit lower-ranked blocks only from the tailored copy.
                    if (groups.size() > 3 && score.applyAsInt(groups.get(2)) > score.applyAsInt(groups.get(3)))
                        groups = new ArrayList<>(groups.subList(0, 3));
                    output.add(String.join("\n\n", groups.stream().map(TailoringEngine::polishProject).toList()));
                    output.add("");
                } else output.add(section);
                index = end - 1;
                skills = false;
                continue;
            }
            if (heading.matches("(technical |core |key )?skills|technologies")) skills = true;
            else if (heading.matches("(selected |academic |personal |key )?projects|education|experience|work experience|professional experience|certifications?|achievements?|summary|professional summary|internships?|awards|leadership|activities|languages|links|interests|references")) skills = false;
            // Only reorder explicit skill lists. Keep descriptions, dates and other sections intact.
            if (skills && line.contains(",") && !line.matches("(?i).*[()<>].*|.*https?://.*|.*\\b(not|no|learning|beginner)\\b.*")) {
                int colon = line.indexOf(':');
                String prefix = colon >= 0 ? line.substring(0, colon + 1) + " " : "";
                String list = colon >= 0 ? line.substring(colon + 1) : line;
                var items = new ArrayList<>(Arrays.stream(list.split(",", -1)).map(String::trim).toList());
                items.sort(Comparator.comparingInt((String item) ->
                    relevance(item, terms) + 4 * technologyMatches(item, priorities)).reversed());
                output.add(prefix + String.join(", ", items));
            } else output.add(line);
        }
        String result = String.join("\n", output).trim();
        return addEvidenceSummary(result, jobDescription, targetRole);
    }

    private static final List<String> TECHNOLOGIES = List.of(
        "Java", "Spring Boot", "SQL", "PostgreSQL", "JavaScript", "TypeScript", "React",
        "Node.js", "Python", "C++", "C#", "Go", "Rust", "Docker", "Kubernetes", "AWS",
        "Azure", "GCP", "Linux", "Git", "Redis", "Kafka", "MongoDB", "REST APIs");

    /** Summaries use only explicit, standalone skills from the source's skills section. */
    private static String addEvidenceSummary(String source, String description, String role) {
        String[] lines = source.split("\\n", -1);
        int section = -1;
        boolean skills = false;
        Set<String> present = new LinkedHashSet<>();
        for (int i=0; i<lines.length; i++) {
            String heading = lines[i].trim().replaceAll(":$", "").toLowerCase(Locale.ROOT);
            if (heading.matches("(professional |career )?summary|objective|profile")) return source;
            if (heading.matches("(technical |core |key )?skills|technologies")) {
                if (section < 0) section = i;
                skills = true;
                continue;
            }
            if (heading.matches("(selected |academic |personal |key )?projects|education|experience|work experience|professional experience|certifications?|achievements?|internships?|awards|languages|links|interests|references")) {
                skills = false;
            }
            if (!skills || lines[i].matches("(?i).*(https?://|\\b(no|not|learning|beginner|familiar)\\b).*")) continue;
            String list = lines[i].replaceFirst("^\\s*[-•*]\\s*", "");
            if (list.contains(":")) list = list.substring(list.indexOf(':') + 1);
            for (String item : list.split("[,;|]")) {
                for (String technology : TECHNOLOGIES)
                    if (item.trim().equalsIgnoreCase(technology)) present.add(technology);
            }
        }
        if (section < 0 || present.size() < 2) return source;
        String job = (Objects.toString(description,"") + " " + Objects.toString(role,"")).toLowerCase(Locale.ROOT);
        List<String> relevant = present.stream().filter(t -> java.util.regex.Pattern.compile(
            "(?<![a-z0-9+#])" + java.util.regex.Pattern.quote(t.toLowerCase(Locale.ROOT)) + "(?![a-z0-9+#])")
            .matcher(job).find()).limit(4).toList();
        if (relevant.size() < 2) return source;
        String focus = roleFocus(role, description);
        List<String> result = new ArrayList<>(Arrays.asList(lines));
        result.add(section, "PROFESSIONAL SUMMARY\n" + focus + " candidate with skills in " +
            String.join(", ", relevant) + ".\n");
        return String.join("\n", result);
    }

    private static String roleFocus(String role, String description) {
        String title = Objects.toString(role, "").toLowerCase(Locale.ROOT);
        String value = title.isBlank() ? Objects.toString(description, "").toLowerCase(Locale.ROOT) : title;
        if (value.contains("full-stack") || value.contains("full stack")) return "Full-stack software engineering";
        if (value.contains("cloud")) return "Cloud software engineering";
        if (value.contains("systems")) return "Systems software engineering";
        if (value.contains("backend") || value.contains("back-end")) return "Backend software engineering";
        return "Software engineering";
    }

    private static List<String> rolePriorities(String focus) {
        return switch (focus) {
            case "Backend software engineering" -> List.of("Java", "Spring Boot", "SQL", "PostgreSQL", "REST APIs", "Redis");
            case "Full-stack software engineering" -> List.of("React", "TypeScript", "JavaScript", "Node.js", "Java", "REST APIs");
            case "Cloud software engineering" -> List.of("AWS", "Azure", "GCP", "Docker", "Kubernetes", "Linux");
            case "Systems software engineering" -> List.of("C++", "Rust", "Go", "Linux", "Docker", "Git");
            default -> List.of("Java", "Python", "SQL", "Git", "TypeScript", "Linux");
        };
    }

    private static int technologyMatches(String text, List<String> terms) {
        return (int) terms.stream().filter(term -> java.util.regex.Pattern.compile(
            "(?<![a-z0-9+#])" + java.util.regex.Pattern.quote(term) + "(?![a-z0-9+#])",
            java.util.regex.Pattern.CASE_INSENSITIVE).matcher(text).find()).count();
    }

    /** Limited wording changes preserve the original action and all factual detail. */
    private static String polishProject(String group) {
        return group.replaceAll("(?m)^(\\s*[-•*]\\s*|\\s*)(?i:Built) (.+?) using (.+)$",
            "$1Developed $2 using $3")
            .replaceAll("(?m)^(\\s*[-•*]\\s*|\\s*)(?i:Worked on) (.+)$", "$1Contributed to $2");
    }

    private static int relevance(String text, Set<String> terms) {
        var words = new HashSet<>(Arrays.asList(text.toLowerCase(Locale.ROOT).split("[^a-z0-9+#./]+")));
        words.retainAll(terms);
        return words.size();
    }
}
