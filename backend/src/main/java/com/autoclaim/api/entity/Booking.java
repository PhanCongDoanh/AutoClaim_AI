package com.autoclaim.api.entity;

import com.autoclaim.api.entity.enums.BookingStatus;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import lombok.ToString;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "bookings")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@ToString(exclude = {"vehicle", "renter", "createdBy", "cccdHoldBy"})
public class Booking {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "booking_id", nullable = false, updatable = false)
    private UUID bookingId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "vehicle_id", nullable = false)
    private Vehicle vehicle;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "renter_id", nullable = false)
    private Renter renter;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "created_by", nullable = false)
    private User createdBy;

    @Builder.Default
    @Enumerated(EnumType.STRING)
    @Column(name = "status", length = 50)
    private BookingStatus status = BookingStatus.ACTIVE;

    @Column(name = "expected_return_at")
    private LocalDateTime expectedReturnAt;

    @Column(name = "handover_notes", columnDefinition = "TEXT")
    private String handoverNotes;

    @Column(name = "maintenance_notes", columnDefinition = "TEXT")
    private String maintenanceNotes;

    /** Admin "Giữ hồ sơ CCCD": the retention job skips this booking while true. */
    @Builder.Default
    @Column(name = "cccd_hold", nullable = false)
    private boolean cccdHold = false;

    @Column(name = "cccd_hold_reason", length = 255)
    private String cccdHoldReason;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "cccd_hold_by")
    private User cccdHoldBy;

    @Column(name = "cccd_hold_at")
    private LocalDateTime cccdHoldAt;

    /** Set once both ID card photos of the booking were deleted from the bucket. */
    @Column(name = "cccd_purged_at")
    private LocalDateTime cccdPurgedAt;

    /** When the rental became COMPLETED (V14); the report's "Ngày lập". Only set through {@link #markCompleted}. */
    @Column(name = "completed_at")
    private LocalDateTime completedAt;

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    /** The only way a booking becomes COMPLETED: status and completion time always change together. */
    public void markCompleted(LocalDateTime at) {
        this.status = BookingStatus.COMPLETED;
        this.completedAt = at;
    }
}
