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
        var words = jobDescription.toLowerCase(Locale.ROOT)
            .replaceAll("[^a-z0-9+#./ ]", " ")
            .split("\\s+");
        var freq = new LinkedHashMap<String, Integer>();
        for (var w : words) {
            if (w.length() >= 3 && !STOP_WORDS.contains(w)) {
                freq.merge(w, 1, Integer::sum);
            }
        }
        return freq.entrySet().stream()
            .sorted(Map.Entry.<String, Integer>comparingByValue().reversed())
            .limit(30)
            .map(Map.Entry::getKey)
            .collect(Collectors.toList());
    }

    public static String tailor(String resumeText, String jobDescription, String targetRole) {
        if (resumeText == null || resumeText.isBlank()) return "";
        var terms = new HashSet<>(extractKeywords(jobDescription));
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
                    groups.sort(Comparator.comparingInt((String group) -> relevance(group, terms)).reversed());
                    output.add(String.join("\n\n", groups));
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
                items.sort(Comparator.comparingInt((String item) -> relevance(item, terms)).reversed());
                output.add(prefix + String.join(", ", items));
            } else output.add(line);
        }
        return String.join("\n", output).trim();
    }

    private static int relevance(String text, Set<String> terms) {
        var words = new HashSet<>(Arrays.asList(text.toLowerCase(Locale.ROOT).split("[^a-z0-9+#./]+")));
        words.retainAll(terms);
        return words.size();
    }
}
