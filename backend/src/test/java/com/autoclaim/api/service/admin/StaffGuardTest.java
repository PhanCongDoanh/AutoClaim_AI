package com.autoclaim.api.service.admin;

import com.autoclaim.api.entity.enums.RoleName;
import com.autoclaim.api.exception.ConflictException;
import org.junit.jupiter.api.Test;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.IntSupplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class StaffGuardTest {

    private static final UUID ME = UUID.randomUUID();
    private static final UUID OTHER = UUID.randomUUID();

    /** Fails the test if the admin count is read when it should not be. */
    private static final IntSupplier NOT_CALLED = () -> {
        throw new AssertionError("admin rows should not be locked for this action");
    };

    @Test
    void cannotDeleteSelf() {
        assertThatThrownBy(() -> StaffGuard.checkDelete(ME, ME, RoleName.ADMIN, () -> 5))
                .isInstanceOf(ConflictException.class)
                .hasMessage(StaffGuard.CANNOT_DELETE_SELF);
    }

    @Test
    void deletingStaffDoesNotLockAdmins() {
        assertThatCode(() -> StaffGuard.checkDelete(ME, OTHER, RoleName.STAFF, NOT_CALLED)).doesNotThrowAnyException();
    }

    @Test
    void deletingAnotherAdminNeedsOneLeft() {
        assertThatCode(() -> StaffGuard.checkDelete(ME, OTHER, RoleName.ADMIN, () -> 2)).doesNotThrowAnyException();
        assertThatThrownBy(() -> StaffGuard.checkDelete(ME, OTHER, RoleName.ADMIN, () -> 1))
                .isInstanceOf(ConflictException.class)
                .hasMessage(StaffGuard.LAST_ADMIN);
    }

    @Test
    void cannotChangeOwnRole() {
        assertThatThrownBy(() -> StaffGuard.checkRoleChange(ME, ME, RoleName.ADMIN, RoleName.STAFF, () -> 5))
                .isInstanceOf(ConflictException.class)
                .hasMessage(StaffGuard.CANNOT_CHANGE_OWN_ROLE);
    }

    @Test
    void editingOwnProfileWithSameOrNoRoleIsAllowed() {
        assertThatCode(() -> StaffGuard.checkRoleChange(ME, ME, RoleName.ADMIN, RoleName.ADMIN, NOT_CALLED))
                .doesNotThrowAnyException();
        assertThatCode(() -> StaffGuard.checkRoleChange(ME, ME, RoleName.ADMIN, null, NOT_CALLED))
                .doesNotThrowAnyException();
    }

    @Test
    void demotingTheLastAdminIsRejected() {
        assertThatThrownBy(() -> StaffGuard.checkRoleChange(ME, OTHER, RoleName.ADMIN, RoleName.STAFF, () -> 1))
                .isInstanceOf(ConflictException.class)
                .hasMessage(StaffGuard.LAST_ADMIN);
    }

    @Test
    void demotingAnAdminWhenAnotherRemainsIsAllowed() {
        AtomicInteger calls = new AtomicInteger();
        assertThatCode(() -> StaffGuard.checkRoleChange(ME, OTHER, RoleName.ADMIN, RoleName.STAFF,
                () -> calls.incrementAndGet() + 1)).doesNotThrowAnyException();
        assertThat(calls.get()).isEqualTo(1);
    }

    @Test
    void promotingStaffDoesNotLockAdmins() {
        assertThatCode(() -> StaffGuard.checkRoleChange(ME, OTHER, RoleName.STAFF, RoleName.ADMIN, NOT_CALLED))
                .doesNotThrowAnyException();
    }
}
