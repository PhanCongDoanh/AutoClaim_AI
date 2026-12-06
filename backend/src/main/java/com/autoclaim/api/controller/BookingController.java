package com.autoclaim.api.controller;

import com.autoclaim.api.dto.request.ExtendBookingRequest;
import com.autoclaim.api.dto.response.BookingExtensionResponseDto;
import com.autoclaim.api.service.BookingService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/bookings")
@RequiredArgsConstructor
@Tag(name = "Bookings", description = "Endpoints for rental bookings and extensions")
public class BookingController {

    private final BookingService bookingService;

    @Operation(summary = "Extend rental booking", description = "Allows Staff or Admin to extend the return deadline of an ACTIVE rental booking.")
    @PreAuthorize("hasAnyRole('ADMIN', 'STAFF')")
    @PostMapping("/{id}/extend")
    public ResponseEntity<BookingExtensionResponseDto> extendBooking(
            @PathVariable UUID id,
            @Valid @RequestBody ExtendBookingRequest request) {
        return ResponseEntity.ok(bookingService.extendBooking(id, request));
    }

    @Operation(summary = "Get extension history", description = "Returns the list of extension records for a booking.")
    @PreAuthorize("hasAnyRole('ADMIN', 'STAFF')")
    @GetMapping("/{id}/extensions")
    public ResponseEntity<List<BookingExtensionResponseDto>> getBookingExtensions(@PathVariable UUID id) {
        return ResponseEntity.ok(bookingService.getBookingExtensions(id));
    }
}
