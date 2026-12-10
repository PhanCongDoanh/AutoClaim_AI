package com.autoclaim.api.service.retention;

/** What started a run of the CCCD retention job (logged with every purged booking). */
public enum CccdPurgeTrigger {
    /** Daily cron ({@code app.cccd.purge-cron}). */
    SCHEDULED,
    /** Once in the background after the application started ({@code app.cccd.purge-on-startup}). */
    STARTUP,
    /** Admin "Dọn dữ liệu CCCD hết hạn ngay". */
    MANUAL
}
