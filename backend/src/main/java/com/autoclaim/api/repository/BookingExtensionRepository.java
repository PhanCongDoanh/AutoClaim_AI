package com.autoclaim.api.repository;

import com.autoclaim.api.entity.BookingExtension;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface BookingExtensionRepository extends JpaRepository<BookingExtension, UUID> {

    @EntityGraph(attributePaths = {"extendedBy"})
    List<BookingExtension> findByBooking_BookingIdOrderByCreatedAtDesc(UUID bookingId);
}
