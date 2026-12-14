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
import com.autoclaim.api.exception.ConflictException;
import com.autoclaim.api.exception.DataIntegrityMessages;
import com.autoclaim.api.exception.ResourceNotFoundException;
import com.autoclaim.api.exception.StorageException;
import com.autoclaim.api.exception.UnauthorizedException;
import com.autoclaim.api.repository.RoleRepository;
import com.autoclaim.api.repository.UserRepository;
import com.autoclaim.api.repository.VehicleReferenceImageRepository;
import com.autoclaim.api.repository.VehicleRepository;
import com.autoclaim.api.service.S3StorageService;
import com.autoclaim.api.service.VehicleService;
import com.autoclaim.api.validation.ImageFileType;
import com.autoclaim.api.validation.LicensePlate;
import com.autoclaim.api.validation.PhoneNumber;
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
import java.util.EnumMap;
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
    static final String PLATE_EXISTS = DataIntegrityMessages.PLATE_EXISTS;
    static final String EMAIL_IN_USE = DataIntegrityMessages.EMAIL_IN_USE;
    private static final String VEHICLE_NOT_FOUND = "Không tìm thấy xe.";
    private static final String STAFF_NOT_FOUND = "Không tìm thấy tài khoản nhân viên.";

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

        String cleanModel = VehicleInputs.model(model);
        VehicleInputs.requirePlate(licensePlate);
        String plate = LicensePlate.normalize(licensePlate);
        int finalSeats = VehicleInputs.seats(seats, VehicleInputs.DEFAULT_SEATS);

        // Check every file before uploading anything, so a bad file leaves nothing in the bucket
        ImageFileType avatarType = avatar != null && !avatar.isEmpty() ? ImageFileType.require(avatar) : null;
        Map<AngleCode, ImageFileType> referenceTypes = requireImages(referenceImages);

        if (vehicleRepository.existsActiveByPlate(plate)) {
            throw new ConflictException(PLATE_EXISTS);
        }

        String avatarUrl = uploadAvatar(avatar, avatarType);

        Vehicle vehicle = Vehicle.builder()
                .model(cleanModel)
                .licensePlate(plate)
                .seats(finalSeats)
                .avatarUrl(avatarUrl)
                .status(VehicleStatus.AVAILABLE)
                .isDeleted(false)
                .build();

        // A concurrent create with the same plate fails here on uq_vehicles_license_plate_active → 409, rollback
        // removes the uploaded files (deleteOnRollback)
        Vehicle saved = vehicleRepository.saveAndFlush(vehicle);
        saveReferenceImages(saved, referenceImages, referenceTypes, null);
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

        String cleanModel = VehicleInputs.model(model);
        VehicleInputs.requirePlate(licensePlate);
        String plate = LicensePlate.normalize(licensePlate);

        Vehicle vehicle = findActiveVehicle(vehicleId);
        int finalSeats = VehicleInputs.seats(seats, vehicle.getSeats() != null ? vehicle.getSeats() : VehicleInputs.DEFAULT_SEATS);

        ImageFileType avatarType = avatar != null && !avatar.isEmpty() ? ImageFileType.require(avatar) : null;
        Map<AngleCode, ImageFileType> referenceTypes = requireImages(referenceImages);

        if (vehicleRepository.existsActiveByPlateExcept(plate, vehicleId)) {
            throw new ConflictException(PLATE_EXISTS);
        }

        vehicle.setModel(cleanModel);
        vehicle.setLicensePlate(plate);
        vehicle.setSeats(finalSeats);

        String newAvatarUrl = uploadAvatar(avatar, avatarType);
        if (newAvatarUrl != null) {
            // Remove the previous avatar from the bucket only once the new URL is committed.
            s3StorageService.deleteAfterCommit(vehicle.getAvatarUrl());
            vehicle.setAvatarUrl(newAvatarUrl);
        }

        Vehicle saved = vehicleRepository.saveAndFlush(vehicle);
        saveReferenceImages(saved, referenceImages, referenceTypes, deletedAngles);
        return vehicleService.toVehicleResponseDto(saved);
    }

    @Transactional
    public Map<String, String> updateVehicleReferences(
            UUID vehicleId,
            Map<AngleCode, MultipartFile> referenceImages,
            List<AngleCode> deletedAngles) {
        Vehicle vehicle = findActiveVehicle(vehicleId);
        Map<AngleCode, ImageFileType> referenceTypes = requireImages(referenceImages);
        saveReferenceImages(vehicle, referenceImages, referenceTypes, deletedAngles);
        return vehicleService.getReferenceImages(vehicleId);
    }

    /** Content check (magic bytes, ≤ 5MB) of every reference photo; 400 on the first bad one. */
    private static Map<AngleCode, ImageFileType> requireImages(Map<AngleCode, MultipartFile> images) {
        Map<AngleCode, ImageFileType> types = new EnumMap<>(AngleCode.class);
        if (images != null) {
            images.forEach((angle, file) -> {
                if (file != null && !file.isEmpty()) {
                    types.put(angle, ImageFileType.require(file));
                }
            });
        }
        return types;
    }

    private void saveReferenceImages(
            Vehicle vehicle,
            Map<AngleCode, MultipartFile> referenceImages,
            Map<AngleCode, ImageFileType> referenceTypes,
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

        if (referenceTypes.isEmpty()) {
            return;
        }

        String folder = "vehicles/references/" + vehicle.getVehicleId();
        record UploadedRef(AngleCode angle, String url) {}

        // Parallel uploads (worker threads have no transaction, so nothing transactional happens in them)
        Map<AngleCode, CompletableFuture<UploadedRef>> futures = new EnumMap<>(AngleCode.class);
        referenceTypes.forEach((angle, type) -> futures.put(angle, CompletableFuture.supplyAsync(() ->
                new UploadedRef(angle, s3StorageService.uploadImage(referenceImages.get(angle), folder, type)))));

        // Wait for ALL uploads (not just until the first failure), so no upload finishes after the cleanup below
        CompletableFuture.allOf(futures.values().toArray(new CompletableFuture[0]))
                .exceptionally(ex -> null)
                .join();

        List<UploadedRef> results = new ArrayList<>();
        Throwable failure = null;
        for (CompletableFuture<UploadedRef> future : futures.values()) {
            try {
                results.add(future.join());
            } catch (CompletionException ex) {
                if (failure == null) {
                    failure = ex.getCause() != null ? ex.getCause() : ex;
                }
            }
        }

        if (failure != null) {
            // One upload failed: remove the ones of this request that did succeed, then report the error
            results.forEach(ref -> s3StorageService.deleteFileByUrl(ref.url()));
            if (failure instanceof RuntimeException re) {
                throw re;
            }
            throw new StorageException("Lỗi khi tải ảnh gốc lên hệ thống lưu trữ", failure);
        }

        // Back on the request thread, inside the transaction: undo the uploads if it rolls back later
        s3StorageService.deleteOnRollback(results.stream().map(UploadedRef::url).toList());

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

    @Transactional
    public StaffResponseDto createStaff(CreateStaffRequest request) {
        String email = staffEmailDomainPolicy.validateAndNormalize(request.email());
        // Only active accounts count: an email freed by a deleted account can be reused (new identity)
        if (userRepository.existsActiveByEmail(email)) {
            throw new ConflictException(EMAIL_IN_USE);
        }
        String phone = PhoneNumber.normalizeOptional(request.phone());

        RoleName roleName = request.roleName() != null ? request.roleName() : RoleName.STAFF;
        Role role = roleRepository.findByRoleName(roleName)
                .orElseThrow(() -> new ResourceNotFoundException("Role", roleName));

        User user = User.builder()
                .role(role)
                .name(request.fullName().trim())
                .email(email)
                .phone(phone)
                .password(passwordEncoder.encode(request.password()))
                .isDeleted(false)
                .build();

        return StaffResponseDto.fromEntity(userRepository.saveAndFlush(user));
    }

    @Transactional
    public StaffResponseDto updateStaff(UUID userId, UpdateStaffRequest request) {
        User user = userRepository.findByUserIdAndIsDeletedFalse(userId)
                .orElseThrow(() -> new ResourceNotFoundException(STAFF_NOT_FOUND));

        StaffGuard.checkRoleChange(currentAdminId(), user.getUserId(), user.getRole().getRoleName(),
                request.roleName(), this::lockAndCountActiveAdmins);

        user.setName(request.fullName().trim());
        user.setPhone(PhoneNumber.normalizeOptional(request.phone()));

        if (request.roleName() != null) {
            Role role = roleRepository.findByRoleName(request.roleName())
                    .orElseThrow(() -> new ResourceNotFoundException("Role", request.roleName()));
            user.setRole(role);
        }

        return StaffResponseDto.fromEntity(userRepository.saveAndFlush(user));
    }

    @Transactional
    public void deleteVehicle(UUID vehicleId) {
        Vehicle vehicle = findActiveVehicle(vehicleId);

        if (vehicle.getStatus() == VehicleStatus.RENTED) {
            throw new BadRequestException(
                    "Không thể xoá xe %s vì xe đang được cho thuê.".formatted(vehicle.getLicensePlate()));
        }

        vehicle.setIsDeleted(true);
        vehicleRepository.saveAndFlush(vehicle);
    }

    @Transactional
    public void deleteStaff(UUID userId) {
        User user = userRepository.findByUserIdAndIsDeletedFalse(userId)
                .orElseThrow(() -> new ResourceNotFoundException(STAFF_NOT_FOUND));

        StaffGuard.checkDelete(currentAdminId(), user.getUserId(), user.getRole().getRoleName(),
                this::lockAndCountActiveAdmins);

        user.setIsDeleted(true);
        userRepository.saveAndFlush(user);
    }

    private Vehicle findActiveVehicle(UUID vehicleId) {
        return vehicleRepository.findByVehicleIdAndIsDeletedFalse(vehicleId)
                .orElseThrow(() -> new ResourceNotFoundException(VEHICLE_NOT_FOUND));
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

    /** Uploads the avatar (if provided) and schedules its removal should the transaction roll back. */
    private String uploadAvatar(MultipartFile avatar, ImageFileType type) {
        if (type == null) {
            return null;
        }
        // Synchronous upload on the request thread, so the rollback hook is registered in this transaction
        String url = s3StorageService.uploadImage(avatar, VEHICLE_AVATAR_FOLDER, type);
        s3StorageService.deleteOnRollback(url);
        return url;
    }
}
