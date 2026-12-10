package com.autoclaim.api.validation;

import com.autoclaim.api.exception.BadRequestException;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class StaffEmailDomainPolicyTest {

    private final StaffEmailDomainPolicy singleDomainPolicy = new StaffEmailDomainPolicy("autoclaim.vn");

    @Test
    void acceptsExactDomainAndNormalizesCaseAndWhitespace() {
        assertTrue(singleDomainPolicy.isAllowed("a@autoclaim.vn"));
        assertTrue(singleDomainPolicy.isAllowed(" A@AutoClaim.VN "));
        assertEquals("a@autoclaim.vn", singleDomainPolicy.validateAndNormalize("a@autoclaim.vn"));
        assertEquals("a@autoclaim.vn", singleDomainPolicy.validateAndNormalize(" A@AutoClaim.VN "));
    }

    @Test
    void rejectsOtherDomainsSubdomainsSuffixSpoofingAndMultipleAtSigns() {
        List<String> invalidEmails = List.of(
                "a@ghhh.vn",
                "a@mail.autoclaim.vn",
                "a@autoclaim.vn.evil.com",
                "a@fakeautoclaim.vn",
                "a@autoclaim.vn@x.com"
        );

        for (String email : invalidEmails) {
            assertFalse(singleDomainPolicy.isAllowed(email), () -> "Should reject: " + email);
            BadRequestException ex = assertThrows(
                    BadRequestException.class,
                    () -> singleDomainPolicy.validateAndNormalize(email),
                    () -> "Should throw BadRequestException for: " + email
            );
            assertEquals("Email phải thuộc tên miền @autoclaim.vn", ex.getMessage());
        }
    }

    @Test
    void supportsMultipleCommaSeparatedDomainsAndListsAllInMessage() {
        StaffEmailDomainPolicy multiPolicy = new StaffEmailDomainPolicy("autoclaim.vn, Gmail.COM ");
        assertEquals(List.of("autoclaim.vn", "gmail.com"), multiPolicy.getAllowedDomains());
        assertTrue(multiPolicy.isAllowed("staff@autoclaim.vn"));
        assertTrue(multiPolicy.isAllowed("staff@gmail.com"));
        assertFalse(multiPolicy.isAllowed("staff@yahoo.com"));

        BadRequestException ex = assertThrows(
                BadRequestException.class,
                () -> multiPolicy.validateAndNormalize("staff@yahoo.com")
        );
        assertEquals("Email phải thuộc tên miền @autoclaim.vn, @gmail.com", ex.getMessage());
    }
}
