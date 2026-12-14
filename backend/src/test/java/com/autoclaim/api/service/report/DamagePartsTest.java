package com.autoclaim.api.service.report;

import com.autoclaim.api.entity.DamageDetection;
import com.autoclaim.api.entity.InspectionImage;
import com.autoclaim.api.entity.enums.AngleCode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

class DamagePartsTest {

    // ---------------------------------------------------------------- part names

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "glass_shatter | Cửa sau phải   | Kính cửa sau phải",
            "glass_shatter | Cửa trước trái | Kính cửa trước trái",
            "glass_shatter | Cửa trước      | Kính cửa trước",
            "glass_shatter | Cửa cốp        | Kính sau",
            "glass_shatter | Kính lái       | Kính lái",
            "glass_shatter | Kính sau       | Kính sau",
            "glass_shatter | Cản sau        | Cản sau",
            "scratch       | Cửa sau phải   | Cửa sau phải",
            "dent          | Cửa cốp        | Cửa cốp",
            "scratch       | Cản sau        | Cản sau",
    })
    void displayPartName(String type, String part, String expected) {
        assertEquals(expected, DamageParts.displayPartName(type, part));
    }

    @Test
    void missingPartIsUnknown() {
        assertEquals("Chưa xác định", DamageParts.displayPartName("scratch", null));
        assertEquals("Chưa xác định", DamageParts.displayPartName("glass_shatter", "  "));
    }

    // ---------------------------------------------------------------- number ranges

    @Test
    void onlyRunsOfThreeOrMoreBecomeRanges() {
        assertEquals("#7, #8", DamageParts.formatNumbers(List.of(7, 8)));
        assertEquals("#7–#9", DamageParts.formatNumbers(List.of(7, 8, 9)));
        assertEquals("#7–#10", DamageParts.formatNumbers(List.of(7, 8, 9, 10)));
        assertEquals("#5, #7–#10", DamageParts.formatNumbers(List.of(5, 7, 8, 9, 10)));
        assertEquals("#1, #2, #4–#6, #9", DamageParts.formatNumbers(List.of(1, 2, 4, 5, 6, 9)));
        assertEquals("#3", DamageParts.formatNumbers(List.of(3)));
        assertEquals("", DamageParts.formatNumbers(List.of()));
    }

    @Test
    void groupsByDisplayPartInOrderOfAppearance() {
        List<DamageDetection> damages = List.of(
                damage("scratch", "Cửa sau phải"),   // #1
                damage("scratch", "Cản sau"),        // #2
                damage("glass_shatter", "Cửa sau phải"), // #3 → its own part: the door glass
                damage("dent", "Cản sau"),           // #4
                damage("scratch", null),             // #5
                damage("dent", "Cản sau"),           // #6
                damage("scratch", "Cản sau"));       // #7

        List<DamageParts.PartGroup> groups = DamageParts.groupDamages(damages);

        assertEquals(List.of("Cửa sau phải", "Cản sau", "Kính cửa sau phải", "Chưa xác định"),
                groups.stream().map(DamageParts.PartGroup::partName).toList());
        assertEquals("#2, #4, #6, #7", groups.get(1).damageNumbersText());
        assertEquals("#3", groups.get(2).damageNumbersText());
    }

    @Test
    void reportOrderDropsOverriddenAndSortsByAngleThenConfidence() {
        DamageDetection rearLow = damage("scratch", "Cản sau", AngleCode.ANGLE_5, 0.6);
        DamageDetection rearHigh = damage("dent", "Cản sau", AngleCode.ANGLE_5, 0.9);
        DamageDetection front = damage("scratch", "Cản trước", AngleCode.ANGLE_1, 0.5);
        DamageDetection rejected = damage("scratch", "Nắp capo", AngleCode.ANGLE_1, 0.99);
        rejected.setIsOverridden(true);

        assertEquals(List.of(front, rearHigh, rearLow),
                DamageParts.reportOrder(List.of(rearLow, rejected, rearHigh, front)));
    }

    private static DamageDetection damage(String type, String part) {
        return damage(type, part, AngleCode.ANGLE_1, 0.8);
    }

    private static DamageDetection damage(String type, String part, AngleCode angle, double confidence) {
        return DamageDetection.builder()
                .damageType(type)
                .partName(part)
                .confidenceScore(confidence)
                .isOverridden(false)
                .image(InspectionImage.builder().angleCode(angle).build())
                .build();
    }
}
