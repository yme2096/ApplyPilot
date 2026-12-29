package ai.applypilot.jobs;

import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.regex.Pattern;

/** Conservative duration from candidate-entered, non-internship date ranges. */
final class ExperienceEvidence {
    private static final Pattern REQUIREMENT=Pattern.compile(
        "(?i)\\b(\\d{1,2})(?:\\s*[-–]\\s*\\d{1,2})?\\s*\\+?\\s*years?\\s+(?:of\\s+)?(?:professional\\s+|work\\s+|relevant\\s+)?experience\\b");
    private static final Pattern PERSONA=Pattern.compile(
        "(?i)\\bcandidate (?:persona|profile)\\s*[:–-]?\\s*(\\d{1,2})(?:\\s*[-–]\\s*\\d{1,2})?\\s*\\+?\\s*years?\\b");
    static int months(List<Map<String,Object>> records,YearMonth today) {
        var months=new HashSet<YearMonth>();
        for(var row:records) {
            if(Boolean.TRUE.equals(row.get("internship"))) continue;
            YearMonth start=parse(Objects.toString(row.get("start_date"),""),today);
            YearMonth end=parse(Objects.toString(row.get("end_date"),""),today);
            if(start==null || end==null || start.isAfter(end) || end.isAfter(today) || ChronoUnit.MONTHS.between(start,end)>600) continue;
            // Count only complete months, avoiding double-counting overlapping employment.
            for(var m=start.plusMonths(1);m.isBefore(end);m=m.plusMonths(1)) months.add(m);
        }
        return months.size();
    }
    private static YearMonth parse(String value,YearMonth today) {
        String s=value.strip().toLowerCase(Locale.ROOT);
        if(Set.of("present","current","now","ongoing").contains(s)) return today;
        try {return s.length()==10?YearMonth.from(LocalDate.parse(s)):YearMonth.parse(s);}
        catch(DateTimeException invalid){return null;}
    }
    static int requiredMonths(String description) {
        for(String line:Objects.toString(description,"").split("[\\n;]|(?<=[.!?])\\s+")) {
            if(line.toLowerCase(Locale.ROOT).matches(".*\\b(?:preferred|optional|bonus|nice.to.have)\\b.*")) continue;
            var m=REQUIREMENT.matcher(line);
            if(m.find()) return Integer.parseInt(m.group(1))*12;
            m=PERSONA.matcher(line);
            if(m.find()) return Integer.parseInt(m.group(1))*12;
        }
        return 0;
    }
    private ExperienceEvidence(){}
}
