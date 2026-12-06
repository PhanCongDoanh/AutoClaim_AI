package com.autoclaim.api.repository;

import com.autoclaim.api.entity.DamageDetection;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

@Repository
public interface DamageDetectionRepository extends JpaRepository<DamageDetection, UUID> {

    /** All detections of a session; image and overriding staff are fetched (no N+1 when mapping to DamageDto). */
    @EntityGraph(attributePaths = {"image", "overriddenBy"})
    List<DamageDetection> findByImage_Session_SessionId(UUID sessionId);

    List<DamageDetection> findByImage_ImageId(UUID imageId);

    /** Damages not rejected by staff (is_overridden false or null) of several sessions, image and session fetched. */
    @Query("""
            select d from DamageDetection d join fetch d.image i join fetch i.session s
            where s.sessionId in :sessionIds
              and (d.isOverridden = false or d.isOverridden is null)
            """)
    List<DamageDetection> findActiveBySessionIds(@Param("sessionIds") Collection<UUID> sessionIds);
}
