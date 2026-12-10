package com.autoclaim.api.repository;

import com.autoclaim.api.entity.InspectionImage;
import com.autoclaim.api.entity.enums.AngleCode;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

@Repository
public interface InspectionImageRepository extends JpaRepository<InspectionImage, UUID> {

    List<InspectionImage> findBySession_SessionId(UUID sessionId);

    /** Photos of the given angles (ID card ones) of any session of the booking that are not purged yet. */
    @Query("""
            select i from InspectionImage i
            where i.session.booking.bookingId = :bookingId and i.angleCode in :angles and i.purgedAt is null
            """)
    List<InspectionImage> findNotPurgedByBookingAndAngles(@Param("bookingId") UUID bookingId,
                                                          @Param("angles") Collection<AngleCode> angles);
}
