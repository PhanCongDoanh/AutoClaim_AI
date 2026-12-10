package com.autoclaim.api.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

import java.time.Duration;

/**
 * {@code app.cccd.*}: retention of renters' ID card (CCCD) photos.
 *
 * @param retention      how long the photos are kept after the vehicle is returned (CHECK_OUT session), e.g.
 *                       {@code 12d}, or {@code 3m} for a demo
 * @param purgeEnabled   whether the daily cron run ({@code app.cccd.purge-cron}) deletes expired photos
 * @param purgeOnStartup whether one run also happens in the background once the application is ready (catches up
 *                       when the app was not running at the cron time); independent of {@code purgeEnabled}
 */
@ConfigurationProperties(prefix = "app.cccd")
public record CccdRetentionProperties(
        @DefaultValue("12d") Duration retention,
        @DefaultValue("true") boolean purgeEnabled,
        @DefaultValue("true") boolean purgeOnStartup
) {
}
