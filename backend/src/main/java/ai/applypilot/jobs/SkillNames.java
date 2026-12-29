package ai.applypilot.jobs;

import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/** Normalize common spelling variants without matching substrings of other skills. */
final class SkillNames {
    private static final Map<String,String> ALIASES=Map.ofEntries(
        Map.entry("postgres","postgresql"),Map.entry("springboot","spring boot"),
        Map.entry("nodejs","node.js"),Map.entry("node js","node.js"),Map.entry("k8s","kubernetes"),
        Map.entry("js","javascript"),Map.entry("ts","typescript"),Map.entry("restful api","rest apis"),
        Map.entry("restful apis","rest apis"),Map.entry("rest api","rest apis"));
    private static final Pattern ALIAS=Pattern.compile("(?<![a-z0-9+#])("+
        String.join("|",ALIASES.keySet().stream().sorted((a,b)->Integer.compare(b.length(),a.length()))
            .map(Pattern::quote).toList())+")(?![a-z0-9+#])",Pattern.CASE_INSENSITIVE);
    static String normalize(String text) {
        return ALIAS.matcher(text.toLowerCase(Locale.ROOT)).replaceAll(m->
            java.util.regex.Matcher.quoteReplacement(ALIASES.get(m.group(1).toLowerCase(Locale.ROOT))));
    }
    private SkillNames(){}
}
