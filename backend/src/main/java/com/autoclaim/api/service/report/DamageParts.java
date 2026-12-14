package com.autoclaim.api.service.report;

import com.autoclaim.api.entity.DamageDetection;
import com.autoclaim.api.service.InspectionLabels;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

/**
 * Vehicle part of a damage as printed in the report, and the per-part summary (report table 2).
 */
public final class DamageParts {

    public static final String UNKNOWN_PART = "Chưa xác định";

    static final String GLASS_SHATTER = "glass_shatter";
    private static final String DOOR_PREFIX = "Cửa ";
    /** Tailgate: its glass is the rear window. */
    private static final String TAILGATE = "Cửa cốp";
    private static final String REAR_GLASS = "Kính sau";
    /** Runs of at least this many consecutive numbers are written as a range ("#7–#10"). */
    private static final int MIN_RANGE_LENGTH = 3;

    private DamageParts() {
    }

    /**
     * Part of one damage: the AI part name, except a shattered glass on a door is that door's glass
     * ("Cửa sau phải" → "Kính cửa sau phải", "Cửa cốp" → "Kính sau"). No part → "Chưa xác định".
     */
    public static String displayPartName(String damageType, String partName) {
        if (!StringUtils.hasText(partName)) {
            return UNKNOWN_PART;
        }
        String part = partName.trim();
        if (GLASS_SHATTER.equals(damageType)) {
            if (TAILGATE.equals(part)) {
                return REAR_GLASS;
            }
            if (part.startsWith(DOOR_PREFIX)) {
                return "Kính c" + part.substring(1); // "Cửa sau phải" → "Kính cửa sau phải"
            }
        }
        return part;
    }

    /**
     * Damages that count in the report, numbered #1, #2, … in this order: not rejected by staff, sorted like the
     * results screen ({@link InspectionLabels#DAMAGE_ORDER}).
     */
    public static List<DamageDetection> reportOrder(Collection<DamageDetection> damages) {
        return damages.stream()
                .filter(damage -> !Boolean.TRUE.equals(damage.getIsOverridden()))
                .sorted(InspectionLabels.DAMAGE_ORDER)
                .toList();
    }

    public static String displayPartName(DamageDetection damage) {
        return displayPartName(damage.getDamageType(), damage.getPartName());
    }

    /** Parts of damages already in report order (non-overridden, {@code InspectionLabels.DAMAGE_ORDER}). */
    public static List<PartGroup> groupDamages(List<DamageDetection> orderedDamages) {
        return groupByPart(orderedDamages, DamageParts::displayPartName);
    }

    /** A part and the 1-based numbers (report table 1) of its damages. */
    public record PartGroup(String partName, List<Integer> damageNumbers) {

        /** "#5, #7–#10". */
        public String damageNumbersText() {
            return formatNumbers(damageNumbers);
        }
    }

    /**
     * Groups damages by display part, in order of first appearance. {@code orderedDamages} must be in report order
     * (damage #1 first); {@code partOf} gives each damage's display part name.
     */
    public static <T> List<PartGroup> groupByPart(List<T> orderedDamages, Function<T, String> partOf) {
        Map<String, List<Integer>> numbersByPart = new LinkedHashMap<>();
        for (int i = 0; i < orderedDamages.size(); i++) {
            numbersByPart.computeIfAbsent(partOf.apply(orderedDamages.get(i)), key -> new ArrayList<>()).add(i + 1);
        }
        return numbersByPart.entrySet().stream()
                .map(e -> new PartGroup(e.getKey(), List.copyOf(e.getValue())))
                .toList();
    }

    /**
     * Ascending damage numbers as text; 3+ consecutive numbers become a range:
     * [7, 8] → "#7, #8", [7, 8, 9, 10] → "#7–#10", [5, 7, 8, 9, 10] → "#5, #7–#10".
     */
    public static String formatNumbers(List<Integer> numbers) {
        List<String> parts = new ArrayList<>();
        int i = 0;
        while (i < numbers.size()) {
            int j = i;
            while (j + 1 < numbers.size() && numbers.get(j + 1) == numbers.get(j) + 1) {
                j++;
            }
            if (j - i + 1 >= MIN_RANGE_LENGTH) {
                parts.add("#" + numbers.get(i) + "–#" + numbers.get(j));
            } else {
                for (int k = i; k <= j; k++) {
                    parts.add("#" + numbers.get(k));
                }
            }
            i = j + 1;
        }
        return String.join(", ", parts);
    }
}
