package ai.applypilot.security;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class RecruiterGuestRouteTest {
    @Test void recommendationAccessIsScopedAndDoesNotEnableScheduling() {
        assertTrue(JwtAuthFilter.guestRouteAllowed("GET","/api/recommendations"));
        assertTrue(JwtAuthFilter.guestRouteAllowed("POST","/api/recommendations/refresh"));
        assertFalse(JwtAuthFilter.guestRouteAllowed("POST","/api/agent/control"));
        assertFalse(JwtAuthFilter.guestRouteAllowed("GET","/api/recommendations/another-user"));
    }
    @Test void allowsOnlyDemoWorkflows() {
        assertTrue(JwtAuthFilter.guestRouteAllowed("POST","/api/jobs/discover/curated"));
        assertTrue(JwtAuthFilter.guestRouteAllowed("POST","/api/resumes/1234/versions/1/export"));
        assertTrue(JwtAuthFilter.guestRouteAllowed("POST","/api/resumes/1234/versions/1/review"));
        assertTrue(JwtAuthFilter.guestRouteAllowed("PATCH","/api/resumes/1234"));
        assertTrue(JwtAuthFilter.guestRouteAllowed("DELETE","/api/resumes/1234"));
        assertFalse(JwtAuthFilter.guestRouteAllowed("DELETE","/api/resumes/1234/versions/1"));
        assertTrue(JwtAuthFilter.guestRouteAllowed("GET","/api/applications/dashboard"));
        assertFalse(JwtAuthFilter.guestRouteAllowed("POST","/api/agent/start"));
        assertFalse(JwtAuthFilter.guestRouteAllowed("DELETE","/api/account"));
        assertFalse(JwtAuthFilter.guestRouteAllowed("POST","/api/applications/confirm-bundle"));
        assertFalse(JwtAuthFilter.guestRouteAllowed("POST","/api/resumes"));
        assertFalse(JwtAuthFilter.guestRouteAllowed("PATCH","/api/applications/1234"));
    }
}
