package com.autoclaim.api.service.retention;

import com.autoclaim.api.config.CccdRetentionProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Starts the CCCD retention job: every day at 03:00 Vietnam time ({@code app.cccd.purge-cron}, switch
 * {@code app.cccd.purge-enabled}), and once in the background after startup ({@code app.cccd.purge-on-startup}) so
 * photos that expired while the app was not running (laptop off, free hosting asleep at night) are deleted right away.
 *
 * <p>A single backend instance is deployed, so no distributed lock (e.g. ShedLock) is needed yet; with several
 * instances every one would run the job, which stays correct (row locks + re-check) but does duplicate work.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class CccdRetentionScheduler {

    private final CccdRetentionService retentionService;
    private final CccdRetentionProperties properties;

    @Scheduled(cron = "${app.cccd.purge-cron:0 0 3 * * *}", zone = "Asia/Ho_Chi_Minh")
    public void purgeDaily() {
        if (!properties.purgeEnabled()) {
            log.info("CCCD retention [SCHEDULED]: disabled (app.cccd.purge-enabled=false), skipped");
            return;
        }
        run(CccdPurgeTrigger.SCHEDULED);
    }

    /** Runs on its own daemon thread so it never delays startup. */
    @EventListener(ApplicationReadyEvent.class)
    public void purgeOnStartup() {
        if (!properties.purgeOnStartup()) {
            log.info("CCCD retention [STARTUP]: disabled (app.cccd.purge-on-startup=false), skipped");
            return;
        }
        Thread thread = new Thread(() -> run(CccdPurgeTrigger.STARTUP), "cccd-purge-startup");
        thread.setDaemon(true);
        thread.start();
    }

    private void run(CccdPurgeTrigger trigger) {
        try {
            retentionService.purgeExpired(trigger);
        } catch (RuntimeException ex) {
            log.error("CCCD retention [{}]: run failed", trigger, ex);
        }
    }
}
