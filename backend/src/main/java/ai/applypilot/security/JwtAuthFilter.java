package ai.applypilot.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import java.io.IOException;
import java.util.List;

@Component
public class JwtAuthFilter extends OncePerRequestFilter {
    private final JwtService jwt;
    private final ai.applypilot.identity.UserRepository users;
    private final boolean realCloud;
    @org.springframework.beans.factory.annotation.Autowired(required=false) private ai.applypilot.identity.RecruiterGuestService guests;
    public JwtAuthFilter(JwtService jwt, ai.applypilot.identity.UserRepository users,
                         @org.springframework.beans.factory.annotation.Value("${app.realcloud:false}") boolean realCloud) {
        this.jwt = jwt; this.users=users; this.realCloud=realCloud;
    }
    static boolean guestRouteAllowed(String method,String path) {
        if ("GET".equals(method)) return path.matches("/api/(conversations(?:/.*)?|profile(?:/.*)?|resumes(?:/.*)?|jobs(?:/.*)?|bundles(?:/.*)?|applications(?:/.*)?|followups|notifications|notification-preferences|agent/master-resume|recommendations)");
        if ("PUT".equals(method)) return path.matches("/api/conversations/[0-9a-f-]+/search-context");
        if ("PATCH".equals(method)) return path.matches("/api/(bundles|resumes)/[0-9a-f-]+");
        if ("DELETE".equals(method)) return path.matches("/api/resumes/[0-9a-f-]+");
        if (!"POST".equals(method)) return false;
        return path.matches("/api/conversations(?:/ai-intent|/ai-diagnostics|/[0-9a-f-]+/(?:messages|stream|actions|search))?"
            +"|/api/jobs/(?:discover|discover/curated|analyze)"
            +"|/api/resumes/[0-9a-f-]+/versions/[0-9]+/(?:tailor|export|review)"
            +"|/api/jobs|/api/bundles(?:/[0-9a-f-]+/answers)?|/api/recommendations/refresh|/api/applications");
    }
    @Override protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) try {
            var user = jwt.subject(header.substring(7));
            if (realCloud && (!users.existsById(user) || (guests != null && guests.expired(user)))) throw new IllegalArgumentException("Account no longer exists");
            if (guests != null && guests.isGuest(user) && (!guests.allowRequest(user) || !guestRouteAllowed(request.getMethod(),request.getRequestURI()))) {
                response.setStatus(403);
                response.setContentType("application/json");
                response.getWriter().write("{\"message\":\"This action is unavailable in the public demo.\"}");
                return;
            }
            SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(user, null, List.of()));
        } catch (RuntimeException ignored) { SecurityContextHolder.clearContext(); }
        chain.doFilter(request, response);
    }
}
