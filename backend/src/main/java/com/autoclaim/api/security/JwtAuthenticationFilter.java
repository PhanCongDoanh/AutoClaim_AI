package com.autoclaim.api.security;

import com.autoclaim.api.entity.User;
import com.autoclaim.api.repository.UserRepository;
import io.jsonwebtoken.Claims;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * JWT filter. A request <b>without</b> {@code Authorization: Bearer ...} passes through untouched (access rules stay
 * in {@code SecurityConfig}). A request <b>with</b> a token is either authenticated or rejected with 401:
 * <ul>
 *   <li>expired, tampered or malformed token → 401 "session expired";</li>
 *   <li>the account in the token ({@code sub} = userId) was deleted or no longer exists → 401 "account disabled".</li>
 * </ul>
 * The account is loaded from the DB by userId on every request, and its email and role come from the DB, not from the
 * token: a deleted or demoted account loses access at once, and a token can never map to a new account that reuses
 * the email of a deleted one.
 *
 * <p>Not a Spring bean on purpose, so Spring Boot does not also register it as a global servlet filter.
 */
@RequiredArgsConstructor
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private static final String BEARER_PREFIX = "Bearer ";
    /** A stale token left in the browser must not block logging in again. */
    private static final String LOGIN_PATH = "/api/auth/login";

    private final JwtService jwtService;
    private final UserRepository userRepository;
    private final SecurityErrorWriter errorWriter;

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return LOGIN_PATH.equals(request.getRequestURI().substring(request.getContextPath().length()));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String header = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (header == null || !header.startsWith(BEARER_PREFIX)
                || SecurityContextHolder.getContext().getAuthentication() != null) {
            chain.doFilter(request, response);
            return;
        }

        Optional<Claims> claims = jwtService.parseToken(header.substring(BEARER_PREFIX.length()).trim());
        if (claims.isEmpty()) {
            errorWriter.write(request, response, HttpStatus.UNAUTHORIZED, SecurityErrorWriter.SESSION_EXPIRED);
            return;
        }

        Optional<User> user = parseUserId(claims.get().getSubject()).flatMap(userRepository::findActiveByIdWithRole);
        if (user.isEmpty()) {
            errorWriter.write(request, response, HttpStatus.UNAUTHORIZED, SecurityErrorWriter.ACCOUNT_DISABLED);
            return;
        }

        authenticate(user.get(), request);
        chain.doFilter(request, response);
    }

    private static Optional<UUID> parseUserId(String subject) {
        try {
            return Optional.of(UUID.fromString(subject));
        } catch (IllegalArgumentException | NullPointerException ex) {
            return Optional.empty();
        }
    }

    /** Principal name stays the email (used by {@code resolveCurrentStaff()} and friends), taken from the DB. */
    private static void authenticate(User user, HttpServletRequest request) {
        List<SimpleGrantedAuthority> authorities =
                List.of(new SimpleGrantedAuthority("ROLE_" + user.getRole().getRoleName().name()));
        UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken(user.getEmail(), null, authorities);
        authentication.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
        SecurityContextHolder.getContext().setAuthentication(authentication);
    }
}
