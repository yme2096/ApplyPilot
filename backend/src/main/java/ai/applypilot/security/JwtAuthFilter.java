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
    public JwtAuthFilter(JwtService jwt, ai.applypilot.identity.UserRepository users,
                         @org.springframework.beans.factory.annotation.Value("${app.realcloud:false}") boolean realCloud) {
        this.jwt = jwt; this.users=users; this.realCloud=realCloud;
    }
    @Override protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) try {
            var user = jwt.subject(header.substring(7));
            if (realCloud && !users.existsById(user)) throw new IllegalArgumentException("Account no longer exists");
            SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(user, null, List.of()));
        } catch (RuntimeException ignored) { SecurityContextHolder.clearContext(); }
        chain.doFilter(request, response);
    }
}
