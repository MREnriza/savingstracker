package com.savings.tracker.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * MVC configuration for the REST API.
 *
 * <p>During development the React app is served by Vite on port 5173 while the
 * API runs on port 8080, so cross-origin requests must be allowed. The allowed
 * origins are configurable through the {@code app.cors.allowed-origins}
 * property (environment variable {@code CORS_ALLOWED_ORIGINS}) and default to
 * the two common local Vite origins.
 */
@Configuration
public class WebConfig implements WebMvcConfigurer {

    private final String[] allowedOrigins;

    /**
     * @param allowedOrigins comma-separated list of origins permitted to call {@code /api/**}
     */
    public WebConfig(
            @Value("${app.cors.allowed-origins:http://localhost:5173,http://127.0.0.1:5173,https://appassets.androidplatform.net}")
            String allowedOrigins) {
        this.allowedOrigins = allowedOrigins.split("\\s*,\\s*");
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                .allowedOrigins(allowedOrigins)
                .allowedMethods("GET", "POST", "PUT", "DELETE", "OPTIONS")
                .allowedHeaders("*");
    }
}
