package com.autoclaim.api.service.admin;

import com.autoclaim.api.entity.enums.RoleName;
import com.autoclaim.api.exception.ConflictException;

import java.util.UUID;
import java.util.function.IntSupplier;

/**
 * Rules that keep the system administrable when an admin deletes or re-roles accounts:
 * no deleting yourself, no changing your own role, and never removing the last active admin.
 * <p>
 * {@code lockAndCountActiveAdmins} is only called when the action would remove an admin; it must lock the active
 * admin rows ({@code FOR UPDATE}) in the caller's transaction so concurrent requests cannot both pass the check.
 */
final class StaffGuard {

    static final String CANNOT_DELETE_SELF = "Không thể xoá tài khoản đang đăng nhập.";
    static final String CANNOT_CHANGE_OWN_ROLE = "Không thể tự thay đổi quyền của chính mình.";
    static final String LAST_ADMIN = "Hệ thống phải còn ít nhất một tài khoản Admin.";

    private StaffGuard() {
    }

    static void checkDelete(UUID actorId, UUID targetId, RoleName targetRole, IntSupplier lockAndCountActiveAdmins) {
        if (targetId.equals(actorId)) {
            throw new ConflictException(CANNOT_DELETE_SELF);
        }
        if (targetRole == RoleName.ADMIN) {
            requireAnotherAdmin(lockAndCountActiveAdmins);
        }
    }

    /**
     * @param requestedRole null = role not part of the request (unchanged); re-sending your current role is allowed so
     *                      editing your own name / phone still works
     */
    static void checkRoleChange(UUID actorId, UUID targetId, RoleName currentRole, RoleName requestedRole,
                                IntSupplier lockAndCountActiveAdmins) {
        if (requestedRole == null || requestedRole == currentRole) {
            return;
        }
        if (targetId.equals(actorId)) {
            throw new ConflictException(CANNOT_CHANGE_OWN_ROLE);
        }
        if (currentRole == RoleName.ADMIN) {
            requireAnotherAdmin(lockAndCountActiveAdmins);
        }
    }

    private static void requireAnotherAdmin(IntSupplier lockAndCountActiveAdmins) {
        if (lockAndCountActiveAdmins.getAsInt() <= 1) {
            throw new ConflictException(LAST_ADMIN);
        }
    }
}
