package com.autoclaim.api.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestTemplate;

import java.time.Duration;

@Configuration
public class RestTemplateConfig {

    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(5);
    private static final Duration READ_TIMEOUT = Duration.ofSeconds(10);

    /** Used for calls to the AI service; timeouts keep a hung AI from blocking check-out or polling. */
    @Bean
    @Primary
    public RestTemplate restTemplate() {
        return build(READ_TIMEOUT);
    }

    /**
     * Only for {@code validate-slot}: one call runs YOLO + OpenCV on a photo (plus homography at check-out) and
     * can take far longer than the 10 s that fits detection triggers and progress polling.
     */
    @Bean
    public RestTemplate validateSlotRestTemplate(
            @Value("${app.ai.validate-slot-timeout-seconds:60}") long readTimeoutSeconds) {
        return build(Duration.ofSeconds(readTimeoutSeconds));
    }

    private static RestTemplate build(Duration readTimeout) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(CONNECT_TIMEOUT);
        factory.setReadTimeout(readTimeout);
        return new RestTemplate(factory);
    }
}
