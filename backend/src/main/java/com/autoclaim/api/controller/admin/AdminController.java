package com.autoclaim.api.controller.admin;

import com.autoclaim.api.dto.request.CreateStaffRequest;
import com.autoclaim.api.dto.request.UpdateStaffRequest;
import com.autoclaim.api.dto.response.StaffEmailPolicyResponseDto;
import com.autoclaim.api.dto.response.StaffResponseDto;
import com.autoclaim.api.dto.response.VehicleResponseDto;
import com.autoclaim.api.entity.enums.AngleCode;
import com.autoclaim.api.service.admin.AdminService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.multipart.MultipartHttpServletRequest;

import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/admin")
@RequiredArgsConstructor
@Tag(name = "Admin", description = "Admin endpoints for managing staff and vehicles")
public class AdminController {

    private final AdminService adminService;

    @Operation(summary = "List all active staff", description = "Returns all users where isDeleted = false.")
    @GetMapping("/staff")
    public ResponseEntity<List<StaffResponseDto>> getStaff() {
        return ResponseEntity.ok(adminService.getAllStaff());
    }

    @Operation(summary = "Get allowed email domains for staff accounts", description = "Returns configured email domains permitted when creating staff accounts.")
    @GetMapping("/staff/email-policy")
    public ResponseEntity<StaffEmailPolicyResponseDto> getStaffEmailPolicy() {
        return ResponseEntity.ok(adminService.getStaffEmailPolicy());
    }

    @Operation(summary = "List all active vehicles", description = "Returns all vehicles where isDeleted = false.")
    @GetMapping("/vehicles")
    public ResponseEntity<List<VehicleResponseDto>> getVehicles() {
        return ResponseEntity.ok(adminService.getAllVehicles());
    }

    @Operation(
            summary = "Create a new vehicle",
            description = "Creates an AVAILABLE vehicle using multipart/form-data with model, licensePlate, seats (defaults to 5), optional avatar image, and optional exterior reference images (ANGLE_1 to ANGLE_8)."
    )
    @PostMapping(value = "/vehicles", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<VehicleResponseDto> createVehicle(
            @Parameter(description = "Vehicle model name", required = true, example = "Toyota Vios 2024")
            @RequestParam String model,

            @Parameter(description = "Unique license plate", required = true, example = "43A-888.99")
            @RequestParam String licensePlate,

            @Parameter(description = "Number of seats, 2–16 (create: defaults to 5; update: unchanged when omitted)", example = "5")
            @RequestParam(required = false) Integer seats,

            @Parameter(
                    description = "Optional vehicle avatar image",
                    content = @Content(
                            mediaType = MediaType.MULTIPART_FORM_DATA_VALUE,
                            schema = @Schema(type = "string", format = "binary")
                    )
            )
            @RequestPart(value = "avatar", required = false) MultipartFile avatar,
            HttpServletRequest request) {
        Map<AngleCode, MultipartFile> referenceImages = extractReferenceImages(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(adminService.createVehicle(model, licensePlate, seats, avatar, referenceImages));
    }

    @Operation(
            summary = "Update an existing vehicle",
            description = "Updates vehicle info (model, licensePlate, seats), replaces avatar, and updates reference images."
    )
    @PutMapping(value = "/vehicles/{id}", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<VehicleResponseDto> updateVehicle(
            @PathVariable UUID id,

            @Parameter(description = "Vehicle model name", required = true, example = "Toyota Vios 2024")
            @RequestParam String model,

            @Parameter(description = "Unique license plate", required = true, example = "43A-888.99")
            @RequestParam String licensePlate,

            @Parameter(description = "Number of seats, 2–16 (create: defaults to 5; update: unchanged when omitted)", example = "5")
            @RequestParam(required = false) Integer seats,

            @Parameter(
                    description = "Optional new vehicle avatar image",
                    content = @Content(
                            mediaType = MediaType.MULTIPART_FORM_DATA_VALUE,
                            schema = @Schema(type = "string", format = "binary")
                    )
            )
            @RequestPart(value = "avatar", required = false) MultipartFile avatar,
            @RequestParam(value = "deletedAngles", required = false) List<AngleCode> deletedAngles,
            HttpServletRequest request) {
        Map<AngleCode, MultipartFile> referenceImages = extractReferenceImages(request);
        return ResponseEntity.ok(adminService.updateVehicle(id, model, licensePlate, seats, avatar, referenceImages, deletedAngles));
    }

    @Operation(summary = "Update vehicle reference images", description = "Updates or removes 8 exterior reference images for a vehicle.")
    @PutMapping(value = "/vehicles/{id}/references", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Map<String, String>> updateVehicleReferences(
            @PathVariable UUID id,
            @RequestParam(value = "deletedAngles", required = false) List<AngleCode> deletedAngles,
            HttpServletRequest request) {
        Map<AngleCode, MultipartFile> referenceImages = extractReferenceImages(request);
        return ResponseEntity.ok(adminService.updateVehicleReferences(id, referenceImages, deletedAngles));
    }

    private Map<AngleCode, MultipartFile> extractReferenceImages(HttpServletRequest request) {
        Map<AngleCode, MultipartFile> map = new EnumMap<>(AngleCode.class);
        if (request instanceof MultipartHttpServletRequest multipartRequest) {
            for (AngleCode angle : AngleCode.values()) {
                // Exterior reference photos only: CCCD_FRONT / CCCD_BACK are never vehicle references
                if (!angle.name().startsWith("ANGLE_")) {
                    continue;
                }
                MultipartFile file = multipartRequest.getFile(angle.name());
                if (file != null && !file.isEmpty()) {
                    map.put(angle, file);
                }
            }
        }
        return map;
    }

    @Operation(summary = "Create a new staff user", description = "Creates a staff/admin user from fullName, email, phone, password (stored BCrypt-hashed) and roleName.")
    @PostMapping("/staff")
    public ResponseEntity<StaffResponseDto> createStaff(@Valid @RequestBody CreateStaffRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(adminService.createStaff(request));
    }

    @Operation(summary = "Update an existing staff user", description = "Updates a staff/admin user's fullName, phone, and roleName. Email and password cannot be changed here.")
    @PutMapping("/staff/{id}")
    public ResponseEntity<StaffResponseDto> updateStaff(
            @PathVariable UUID id,
            @Valid @RequestBody UpdateStaffRequest request) {
        return ResponseEntity.ok(adminService.updateStaff(id, request));
    }

    @Operation(summary = "Soft-delete a vehicle", description = "Sets isDeleted = true on the vehicle. Fails if the vehicle is currently RENTED.")
    @DeleteMapping("/vehicles/{id}")
    public ResponseEntity<Map<String, Object>> deleteVehicle(@PathVariable UUID id) {
        adminService.deleteVehicle(id);
        return ResponseEntity.ok(Map.of(
                "vehicleId", id,
                "isDeleted", true,
                "message", "Vehicle deleted successfully"
        ));
    }

    @Operation(summary = "Soft-delete a staff user", description = "Sets isDeleted = true on the user.")
    @DeleteMapping("/staff/{id}")
    public ResponseEntity<Map<String, Object>> deleteStaff(@PathVariable UUID id) {
        adminService.deleteStaff(id);
        return ResponseEntity.ok(Map.of(
                "userId", id,
                "isDeleted", true,
                "message", "Staff member deleted successfully"
        ));
    }
}
