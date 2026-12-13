package com.autoclaim.api.service.admin;

import com.autoclaim.api.dto.request.CreateStaffRequest;
import com.autoclaim.api.dto.request.UpdateStaffRequest;
import com.autoclaim.api.dto.response.StaffEmailPolicyResponseDto;
import com.autoclaim.api.dto.response.StaffResponseDto;
import com.autoclaim.api.dto.response.VehicleResponseDto;
import com.autoclaim.api.entity.Role;
import com.autoclaim.api.entity.User;
import com.autoclaim.api.entity.Vehicle;
import com.autoclaim.api.entity.VehicleReferenceImage;
import com.autoclaim.api.entity.enums.AngleCode;
import com.autoclaim.api.entity.enums.RoleName;
import com.autoclaim.api.entity.enums.VehicleStatus;
import com.autoclaim.api.exception.BadRequestException;
import com.autoclaim.api.exception.ResourceNotFoundException;
import com.autoclaim.api.exception.StorageException;
import com.autoclaim.api.exception.UnauthorizedException;
import com.autoclaim.api.repository.RoleRepository;
import com.autoclaim.api.repository.UserRepository;
import com.autoclaim.api.repository.VehicleReferenceImageRepository;
import com.autoclaim.api.repository.VehicleRepository;
import com.autoclaim.api.service.S3StorageService;
import com.autoclaim.api.service.VehicleService;
import com.autoclaim.api.validation.StaffEmailDomainPolicy;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class AdminService {

    private static final String VEHICLE_AVATAR_FOLDER = "vehicles/avatars";

    private final UserRepository userRepository;
    private final RoleRepository roleRepository;
    private final VehicleRepository vehicleRepository;
    private final VehicleService vehicleService;
    private final VehicleReferenceImageRepository vehicleReferenceImageRepository;
    private final PasswordEncoder passwordEncoder;
    private final S3StorageService s3StorageService;
    private final StaffEmailDomainPolicy staffEmailDomainPolicy;

    public StaffEmailPolicyResponseDto getStaffEmailPolicy() {
        return new StaffEmailPolicyResponseDto(staffEmailDomainPolicy.getAllowedDomains());
    }

    public List<StaffResponseDto> getAllStaff() {
        return userRepository.findByIsDeletedFalseOrderByCreatedAtDesc()
                .stream()
                .map(StaffResponseDto::fromEntity)
                .toList();
    }

    public List<VehicleResponseDto> getAllVehicles() {
        return vehicleService.toVehicleResponseDtos(
                vehicleRepository.findByIsDeletedFalseOrderByCreatedAtDesc()
        );
    }

    @Transactional
    public VehicleResponseDto createVehicle(
            String model,
            String licensePlate,
            Integer seats,
            MultipartFile avatar) {
        return createVehicle(model, licensePlate, seats, avatar, null);
    }

    @Transactional
    public VehicleResponseDto createVehicle(
            String model,
            String licensePlate,
            Integer seats,
            MultipartFile avatar,
            Map<AngleCode, MultipartFile> referenceImages) {

        validateVehicleInputs(model, licensePlate);
        String trimmedPlate = licensePlate.trim();

        if (vehicleRepository.existsByLicensePlateIgnoreCase(trimmedPlate)) {
            throw new BadRequestException("Vehicle with license plate '%s' already exists".formatted(trimmedPlate));
        }

        int finalSeats = (seats != null && seats > 0) ? seats : 5;
        String avatarUrl = uploadAvatar(avatar);

        Vehicle vehicle = Vehicle.builder()
                .model(model.trim())
                .licensePlate(trimmedPlate)
                .seats(finalSeats)
                .avatarUrl(avatarUrl)
                .status(VehicleStatus.AVAILABLE)
                .isDeleted(false)
                .build();

        Vehicle saved = vehicleRepository.saveAndFlush(vehicle);
        saveReferenceImages(saved, referenceImages, null);
        return vehicleService.toVehicleResponseDto(saved);
    }

    @Transactional
    public VehicleResponseDto updateVehicle(
            UUID vehicleId,
            String model,
            String licensePlate,
            Integer seats,
            MultipartFile avatar) {
        return updateVehicle(vehicleId, model, licensePlate, seats, avatar, null, null);
    }

    @Transactional
    public VehicleResponseDto updateVehicle(
            UUID vehicleId,
            String model,
            String licensePlate,
            Integer seats,
            MultipartFile avatar,
            Map<AngleCode, MultipartFile> referenceImages,
            List<AngleCode> deletedAngles) {

        validateVehicleInputs(model, licensePlate);
        String trimmedPlate = licensePlate.trim();

        Vehicle vehicle = vehicleRepository.findByVehicleIdAndIsDeletedFalse(vehicleId)
                .orElseThrow(() -> new ResourceNotFoundException("Vehicle", vehicleId));

        if (vehicleRepository.existsByLicensePlateIgnoreCaseAndVehicleIdNot(trimmedPlate, vehicleId)) {
            throw new BadRequestException("Vehicle with license plate '%s' already exists".formatted(trimmedPlate));
        }

        vehicle.setModel(model.trim());
        vehicle.setLicensePlate(trimmedPlate);
        if (seats != null && seats > 0) {
            vehicle.setSeats(seats);
        }

        String newAvatarUrl = uploadAvatar(avatar);
        if (newAvatarUrl != null) {
            // Remove the previous avatar from the bucket only once the new URL is committed.
            s3StorageService.deleteAfterCommit(vehicle.getAvatarUrl());
            vehicle.setAvatarUrl(newAvatarUrl);
        }

        Vehicle saved = vehicleRepository.saveAndFlush(vehicle);
        saveReferenceImages(saved, referenceImages, deletedAngles);
        return vehicleService.toVehicleResponseDto(saved);
    }

    @Transactional
    public Map<String, String> updateVehicleReferences(
            UUID vehicleId,
            Map<AngleCode, MultipartFile> referenceImages,
            List<AngleCode> deletedAngles) {
        Vehicle vehicle = vehicleRepository.findByVehicleIdAndIsDeletedFalse(vehicleId)
                .orElseThrow(() -> new ResourceNotFoundException("Vehicle", vehicleId));
        saveReferenceImages(vehicle, referenceImages, deletedAngles);
        return vehicleService.getReferenceImages(vehicleId);
    }

    private void saveReferenceImages(
            Vehicle vehicle,
            Map<AngleCode, MultipartFile> referenceImages,
            List<AngleCode> deletedAngles) {

        if (deletedAngles != null && !deletedAngles.isEmpty()) {
            for (AngleCode angle : deletedAngles) {
                vehicleReferenceImageRepository.findByVehicle_VehicleIdAndAngleCode(vehicle.getVehicleId(), angle)
                        .ifPresent(ref -> {
                            s3StorageService.deleteAfterCommit(ref.getImageUrl());
                            vehicleReferenceImageRepository.delete(ref);
                        });
            }
        }

        if (referenceImages != null && !referenceImages.isEmpty()) {
            List<String> uploadedUrls = Collections.synchronizedList(new ArrayList<>());
            String folder = "vehicles/references/" + vehicle.getVehicleId();

            record UploadedRef(AngleCode angle, String url) {}
            List<CompletableFuture<UploadedRef>> futures = new ArrayList<>();

            for (Map.Entry<AngleCode, MultipartFile> entry : referenceImages.entrySet()) {
                AngleCode angle = entry.getKey();
                MultipartFile file = entry.getValue();
                if (file == null || file.isEmpty()) continue;

                futures.add(CompletableFuture.supplyAsync(() -> {
                    String url = s3StorageService.uploadFile(file, folder);
                    uploadedUrls.add(url);
                    s3StorageService.deleteOnRollback(url);
                    return new UploadedRef(angle, url);
                }));
            }

            List<UploadedRef> results;
            try {
                results = futures.stream().map(CompletableFuture::join).toList();
            } catch (CompletionException ex) {
                uploadedUrls.forEach(s3StorageService::deleteFileByUrl);
                Throwable cause = ex.getCause() != null ? ex.getCause() : ex;
                if (cause instanceof RuntimeException re) throw re;
                throw new StorageException("Lỗi khi tải ảnh tham chiếu lên hệ thống lưu trữ", cause);
            }

            // Save reference image records on the main thread within the active transaction
            for (UploadedRef refData : results) {
                Optional<VehicleReferenceImage> existing = vehicleReferenceImageRepository
                        .findByVehicle_VehicleIdAndAngleCode(vehicle.getVehicleId(), refData.angle());
                if (existing.isPresent()) {
                    VehicleReferenceImage ref = existing.get();
                    s3StorageService.deleteAfterCommit(ref.getImageUrl());
                    ref.setImageUrl(refData.url());
                    vehicleReferenceImageRepository.save(ref);
                } else {
                    vehicleReferenceImageRepository.save(VehicleReferenceImage.builder()
                            .vehicle(vehicle)
                            .angleCode(refData.angle())
                            .imageUrl(refData.url())
                            .build());
                }
            }
        }
    }

    @Transactional
    public StaffResponseDto createStaff(CreateStaffRequest request) {
        String email = staffEmailDomainPolicy.validateAndNormalize(request.email());
        if (userRepository.existsByEmail(email)) {
            throw new BadRequestException("User with email '%s' already exists".formatted(email));
        }

        RoleName roleName = request.roleName() != null ? request.roleName() : RoleName.STAFF;
        Role role = roleRepository.findByRoleName(roleName)
                .orElseThrow(() -> new ResourceNotFoundException("Role", roleName));

        User user = User.builder()
                .role(role)
                .name(request.fullName().trim())
                .email(email)
                .phone(trimToNull(request.phone()))
                .password(passwordEncoder.encode(request.password()))
                .isDeleted(false)
                .build();

        return StaffResponseDto.fromEntity(userRepository.saveAndFlush(user));
    }

    @Transactional
    public StaffResponseDto updateStaff(UUID userId, UpdateStaffRequest request) {
        User user = userRepository.findByUserIdAndIsDeletedFalse(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Staff User", userId));

        StaffGuard.checkRoleChange(currentAdminId(), user.getUserId(), user.getRole().getRoleName(),
                request.roleName(), this::lockAndCountActiveAdmins);

        user.setName(request.fullName().trim());
        user.setPhone(trimToNull(request.phone()));

        if (request.roleName() != null) {
            Role role = roleRepository.findByRoleName(request.roleName())
                    .orElseThrow(() -> new ResourceNotFoundException("Role", request.roleName()));
            user.setRole(role);
        }

        return StaffResponseDto.fromEntity(userRepository.saveAndFlush(user));
    }

    @Transactional
    public void deleteVehicle(UUID vehicleId) {
        Vehicle vehicle = vehicleRepository.findByVehicleIdAndIsDeletedFalse(vehicleId)
                .orElseThrow(() -> new ResourceNotFoundException("Vehicle", vehicleId));

        if (vehicle.getStatus() == VehicleStatus.RENTED) {
            throw new BadRequestException(
                    "Cannot delete vehicle %s while it is currently RENTED".formatted(vehicle.getLicensePlate()));
        }

        vehicle.setIsDeleted(true);
        vehicleRepository.saveAndFlush(vehicle);
    }

    @Transactional
    public void deleteStaff(UUID userId) {
        User user = userRepository.findByUserIdAndIsDeletedFalse(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Staff User", userId));

        StaffGuard.checkDelete(currentAdminId(), user.getUserId(), user.getRole().getRoleName(),
                this::lockAndCountActiveAdmins);

        user.setIsDeleted(true);
        userRepository.saveAndFlush(user);
    }

    private void validateVehicleInputs(String model, String licensePlate) {
        if (!StringUtils.hasText(model)) {
            throw new BadRequestException("Vehicle model is required");
        }
        if (!StringUtils.hasText(licensePlate)) {
            throw new BadRequestException("License plate is required");
        }
    }

    /** The admin performing the request (principal name = email of an active account, set by the JWT filter). */
    private UUID currentAdminId() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        String email = authentication != null ? authentication.getName() : null;
        if (!StringUtils.hasText(email) || "anonymousUser".equals(email)) {
            throw new UnauthorizedException("Vui lòng đăng nhập để tiếp tục.");
        }
        return userRepository.findActiveByEmailWithRole(email)
                .map(User::getUserId)
                .orElseThrow(() -> new UnauthorizedException("Tài khoản đã bị vô hiệu hoá, vui lòng đăng nhập lại."));
    }

    /** Locks the active admin rows until this transaction ends, then counts them. */
    private int lockAndCountActiveAdmins() {
        return userRepository.lockActiveByRole(RoleName.ADMIN).size();
    }

    private static String trimToNull(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }

    /** Uploads the avatar (if provided) and schedules its removal should the transaction roll back. */
    private String uploadAvatar(MultipartFile avatar) {
        if (avatar == null || avatar.isEmpty()) {
            return null;
        }
        String url = s3StorageService.uploadFile(avatar, VEHICLE_AVATAR_FOLDER);
        s3StorageService.deleteOnRollback(List.of(url));
        return url;
    }
}
