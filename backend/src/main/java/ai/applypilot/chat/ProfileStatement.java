package ai.applypilot.chat;

import java.util.regex.Pattern;

/** Recognizes explicit volunteered details without sending them to an AI provider. */
final class ProfileStatement {
    private static final Pattern NAME=Pattern.compile("(?iu)^(?:my name(?: is|'s)|i(?:'m| am) called|call me)\\s+([\\p{L}][\\p{L}\\p{M} .’'-]{0,158})[.!]?$");
    private static final Pattern LOCATION=Pattern.compile("(?iu)^(?:i (?:live|am based) in|i(?:'m| am) from|my (?:current )?location is)\\s+([\\p{L}][\\p{L}\\p{M} ,.'’-]{0,158})[.!]?$");
    private static final Pattern YEAR=Pattern.compile("(?i)^(?:i (?:graduate|am graduating) in|my graduation year is)\\s+(\\d{4})[.!]?$");
    private ProfileStatement() {}

    static String response(String input) {
        String text=input==null?"":input.strip();
        var name=NAME.matcher(text);
        if(name.matches()) {
            String value=name.group(1).strip().replaceFirst("[.!]+$","");
            if(value.split("\\s+").length<=8 && !value.matches("(?iu).*\\b(?:and|but|please|update|change|save|my|is|live|from)\\b.*"))
                return "Nice to meet you, " + value + "! You can confirm saving this as your profile name in chat.";
        }
        var location=LOCATION.matcher(text);
        if(location.matches()) {
            String value=location.group(1).strip().replaceFirst("[.!]+$","");
            if(!value.matches("(?iu).*\\b(?:and|but|please|update|change|save|my|is)\\b.*"))
                return "You can confirm saving " + value + " as your profile location in chat.";
        }
        var year=YEAR.matcher(text);
        if(year.matches() && Integer.parseInt(year.group(1))>=1950 && Integer.parseInt(year.group(1))<=2100)
            return "You can confirm saving " + year.group(1) + " as your graduation year in chat.";
        return null;
    }
}
