package com.autoclaim.api.repository;

import com.autoclaim.api.entity.User;
import com.autoclaim.api.entity.enums.RoleName;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface UserRepository extends JpaRepository<User, UUID> {

    Optional<User> findByEmailAndIsDeletedFalse(String email);

    @Query("SELECT u FROM User u JOIN FETCH u.role WHERE LOWER(u.email) = LOWER(:email) AND u.isDeleted = false")
    Optional<User> findActiveByEmailWithRole(@Param("email") String email);

    Optional<User> findByUserIdAndIsDeletedFalse(UUID userId);

    /** Used by the JWT filter on every authenticated request (role fetched: no lazy load outside a transaction). */
    @Query("SELECT u FROM User u JOIN FETCH u.role WHERE u.userId = :userId AND u.isDeleted = false")
    Optional<User> findActiveByIdWithRole(@Param("userId") UUID userId);

    /**
     * Active accounts with the given role, row-locked ({@code SELECT ... FOR UPDATE}) until the transaction ends, so
     * two concurrent requests cannot both remove "one of the last two" admins.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT u FROM User u WHERE u.role.roleName = :roleName AND u.isDeleted = false")
    List<User> lockActiveByRole(@Param("roleName") RoleName roleName);

    /** Any account, deleted ones included: only for {@code DatabaseSeeder} (never re-create a deleted default). */
    boolean existsByEmail(String email);

    /** A non-deleted account already uses this email (case-insensitive, as index {@code uq_users_email_active}). */
    @Query("SELECT count(u) > 0 FROM User u WHERE LOWER(u.email) = LOWER(:email) AND u.isDeleted = false")
    boolean existsActiveByEmail(@Param("email") String email);

    List<User> findByIsDeletedFalse();

    List<User> findByIsDeletedFalseOrderByCreatedAtDesc();
}
