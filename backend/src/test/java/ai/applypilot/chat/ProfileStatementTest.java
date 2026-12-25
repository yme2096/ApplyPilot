package ai.applypilot.chat;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class ProfileStatementTest {
    @Test void offersConfirmationForExplicitDetails() {
        assertThat(ProfileStatement.response("my name is subbu")).contains("Nice to meet you, subbu", "confirm");
        assertThat(ProfileStatement.response("I live in Bengaluru")).contains("profile location");
        assertThat(ProfileStatement.response("I graduate in 2028.")).contains("graduation year");
    }
    @Test void doesNotInterpretMixedInstructionsAsAName() {
        assertThat(ProfileStatement.response("my name is Subbu and find jobs")).isNull();
        assertThat(ProfileStatement.response("my name is")).isNull();
    }
}
