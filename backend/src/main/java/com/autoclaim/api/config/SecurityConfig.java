package com.autoclaim.api.config;

import com.autoclaim.api.repository.UserRepository;
import com.autoclaim.api.security.JwtAuthenticationFilter;
import com.autoclaim.api.security.JwtService;
import com.autoclaim.api.security.SecurityErrorWriter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.List;

@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

    private final CorsConfig corsConfig;

    public SecurityConfig(CorsConfig corsConfig) {
        this.corsConfig = corsConfig;
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            JwtService jwtService,
            UserRepository userRepository,
            SecurityErrorWriter errorWriter) throws Exception {
        http
                .csrf(AbstractHttpConfigurer::disable)
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .formLogin(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                .addFilterBefore(new JwtAuthenticationFilter(jwtService, userRepository, errorWriter),
                        UsernamePasswordAuthenticationFilter.class)
                // JSON ErrorResponse instead of Spring's default empty 403 / error page
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint((request, response, authException) -> errorWriter.write(
                                request, response, HttpStatus.UNAUTHORIZED, SecurityErrorWriter.LOGIN_REQUIRED))
                        .accessDeniedHandler((request, response, deniedException) -> errorWriter.write(
                                request, response, HttpStatus.FORBIDDEN, SecurityErrorWriter.FORBIDDEN)))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        .requestMatchers("/error").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/auth/login").permitAll()
                        .requestMatchers("/v3/api-docs/**", "/swagger-ui/**", "/swagger-ui.html").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/vehicles/*/maintenance").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.PATCH, "/api/vehicles/*/complete-maintenance").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/admin/cccd-retention/run").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.POST, "/api/admin/bookings/*/cccd-hold").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.DELETE, "/api/admin/bookings/*/cccd-hold").hasRole("ADMIN")
                        // Staff / vehicle management, admin history: every admin API needs an ADMIN account
                        .requestMatchers("/api/admin/**").hasRole("ADMIN")
                        .requestMatchers("/api/v1/statistics", "/api/v1/statistics/**").hasRole("ADMIN")
                        .requestMatchers("/api/**").hasAnyRole("STAFF", "ADMIN")
                        .anyRequest().authenticated());

        return http.build();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOriginPatterns(corsConfig.getAllowedOriginPatterns());
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"));
        config.setAllowedHeaders(List.of("*"));
        config.setExposedHeaders(List.of("Authorization", "Content-Disposition"));
        config.setAllowCredentials(true);
        config.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", config);
        return source;
    }
}
