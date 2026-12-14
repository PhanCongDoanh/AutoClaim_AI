package com.autoclaim.api.service;

import com.autoclaim.api.entity.Booking;
import com.autoclaim.api.entity.DamageDetection;
import com.autoclaim.api.entity.InspectionImage;
import com.autoclaim.api.entity.InspectionSession;
import com.autoclaim.api.entity.Renter;
import com.autoclaim.api.entity.User;
import com.autoclaim.api.entity.Vehicle;
import com.autoclaim.api.entity.enums.AngleCode;
import com.autoclaim.api.entity.enums.SessionType;
import com.autoclaim.api.repository.DamageDetectionRepository;
import com.autoclaim.api.repository.InspectionSessionRepository;
import com.autoclaim.api.service.report.DamageParts;
import com.lowagie.text.pdf.PdfReader;
import com.lowagie.text.pdf.parser.PdfTextExtractor;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Page layout of the report with fake data (no photos): the signatures always share a page with the end of the
 * per-part summary. Set {@code -Dreport.sampleDir=<dir>} to also write the generated PDFs there.
 */
class ReportServiceLayoutTest {

    private static final String STAFF_NAME = "Tran Van Kiem";

    @Test
    void summaryThatFitsOnOnePageStaysWholeWithSignatures() throws IOException {
        List<DamageDetection> damages = damages(15);
        List<String> pages = pagesOf(render(damages, "parts-15.pdf"));

        List<DamageParts.PartGroup> groups = DamageParts.groupDamages(DamageParts.reportOrder(damages));
        int signaturePage = pageOf(pages, STAFF_NAME);
        assertEquals(signaturePage, pageOf(pages, groups.getFirst().partName()),
                "the whole per-part table should be on the signature page");
        assertEquals(signaturePage, pageOf(pages, groups.getLast().partName()));
    }

    @Test
    void summaryTallerThanAPageKeepsLastRowsWithSignatures() throws IOException {
        List<DamageDetection> damages = damages(40);
        List<String> pages = pagesOf(render(damages, "parts-40.pdf"));

        List<DamageParts.PartGroup> groups = DamageParts.groupDamages(DamageParts.reportOrder(damages));
        int signaturePage = pageOf(pages, STAFF_NAME);
        assertEquals(signaturePage, pageOf(pages, groups.get(groups.size() - 2).partName()));
        assertEquals(signaturePage, pageOf(pages, groups.getLast().partName()));
        assertTrue(pageOf(pages, groups.getFirst().partName()) < signaturePage,
                "a summary taller than a page should flow over more than one page");
    }

    @Test
    void noDamageKeepsSignaturesOnFirstPage() throws IOException {
        List<String> pages = pagesOf(render(List.of(), "no-damage.pdf"));
        assertEquals(1, pages.size());
        assertEquals(1, pageOf(pages, STAFF_NAME));
    }

    // ---------------------------------------------------------------- fixtures

    private static byte[] render(List<DamageDetection> damages, String sampleName) throws IOException {
        Vehicle vehicle = Vehicle.builder().vehicleId(UUID.randomUUID()).model("Test Model").licensePlate("00A-000.00")
                .build();
        Renter renter = Renter.builder().renterId(UUID.randomUUID()).name("Renter Test").phoneNumber("0900000000")
                .build();
        Booking booking = Booking.builder().bookingId(UUID.randomUUID()).vehicle(vehicle).renter(renter)
                .completedAt(LocalDateTime.of(2026, 12, 14, 10, 30)).build();
        InspectionSession session = InspectionSession.builder().sessionId(UUID.randomUUID()).booking(booking)
                .staff(User.builder().name(STAFF_NAME).build()).sessionType(SessionType.CHECK_OUT)
                .createdAt(LocalDateTime.of(2026, 12, 14, 10, 0)).build();

        InspectionSessionRepository sessions = mock(InspectionSessionRepository.class);
        when(sessions.findById(session.getSessionId())).thenReturn(Optional.of(session));
        when(sessions.findFirstByBooking_BookingIdAndSessionTypeOrderByCreatedAtDesc(any(), any()))
                .thenReturn(Optional.empty());
        DamageDetectionRepository detections = mock(DamageDetectionRepository.class);
        when(detections.findByImage_Session_SessionId(session.getSessionId())).thenReturn(damages);
        S3StorageService storage = mock(S3StorageService.class);
        when(storage.download(anyString())).thenReturn(Optional.empty());

        ReportService service = new ReportService(sessions, detections, storage, mock(ReportImageAnnotator.class));
        byte[] pdf = service.generateInspectionReport(session.getSessionId());

        String sampleDir = System.getProperty("report.sampleDir");
        if (sampleDir != null && !sampleDir.isBlank()) {
            Path dir = Path.of(sampleDir);
            Files.createDirectories(dir);
            Files.write(dir.resolve(sampleName), pdf);
        }
        return pdf;
    }

    /** One damage per distinct part ("Part01".."PartNN"), spread over the 8 angles, each with its own photo. */
    private static List<DamageDetection> damages(int count) {
        AngleCode[] angles = {AngleCode.ANGLE_1, AngleCode.ANGLE_2, AngleCode.ANGLE_3, AngleCode.ANGLE_4,
                AngleCode.ANGLE_5, AngleCode.ANGLE_6, AngleCode.ANGLE_7, AngleCode.ANGLE_8};
        List<DamageDetection> list = new ArrayList<>();
        for (int i = 1; i <= count; i++) {
            InspectionImage image = InspectionImage.builder().imageId(UUID.randomUUID())
                    .angleCode(angles[(i - 1) % angles.length]).imageUrl("https://example.invalid/" + i).build();
            list.add(DamageDetection.builder().damageType("scratch").partName("Part%02d".formatted(i))
                    .confidenceScore(0.9).isOverridden(false).image(image).build());
        }
        return list;
    }

    private static List<String> pagesOf(byte[] pdf) throws IOException {
        PdfReader reader = new PdfReader(pdf);
        try {
            PdfTextExtractor extractor = new PdfTextExtractor(reader);
            List<String> pages = new ArrayList<>();
            for (int p = 1; p <= reader.getNumberOfPages(); p++) {
                pages.add(extractor.getTextFromPage(p));
            }
            return pages;
        } finally {
            reader.close();
        }
    }

    /**
     * 1-based last page whose text contains {@code needle}; fails if none. Part names also appear in table 1, so
     * their last occurrence is the per-part summary row.
     */
    private static int pageOf(List<String> pages, String needle) {
        for (int i = pages.size() - 1; i >= 0; i--) {
            if (pages.get(i).contains(needle)) {
                return i + 1;
            }
        }
        throw new AssertionError("'" + needle + "' not found in any page");
    }
}
