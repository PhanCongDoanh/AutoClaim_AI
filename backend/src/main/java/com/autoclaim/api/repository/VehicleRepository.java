package com.autoclaim.api.repository;

import com.autoclaim.api.entity.Vehicle;
import com.autoclaim.api.entity.enums.VehicleStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface VehicleRepository extends JpaRepository<Vehicle, UUID> {

    /**
     * Staff vehicle list search: model contains {@code modelPattern} (a LIKE pattern, wildcards escaped with '\\'),
     * or the plate without separators contains {@code plateKey} (letters/digits only, e.g. "92A11234" finds
     * "92A-112.34"); an empty {@code plateKey} disables the plate match.
     */
    @Query("""
            select v from Vehicle v
            where v.status = :status and v.isDeleted = false
              and (lower(v.model) like lower(:modelPattern) escape '\\'
                   or (:plateKey <> '' and upper(replace(replace(replace(v.licensePlate, '-', ''), '.', ''), ' ', ''))
                       like concat('%', :plateKey, '%')))
            """)
    List<Vehicle> searchActiveByStatus(@Param("status") VehicleStatus status,
                                       @Param("modelPattern") String modelPattern,
                                       @Param("plateKey") String plateKey);

    List<Vehicle> findByStatusAndIsDeletedFalse(VehicleStatus status);

    List<Vehicle> findByIsDeletedFalse();

    List<Vehicle> findByIsDeletedFalseOrderByCreatedAtDesc();

    Optional<Vehicle> findByVehicleIdAndIsDeletedFalse(UUID vehicleId);

    /** One row per status that has at least one non-deleted vehicle: [VehicleStatus, Long count]. */
    @Query("select v.status, count(v) from Vehicle v where v.isDeleted = false group by v.status")
    List<Object[]> countByStatus();

    /**
     * A non-deleted vehicle already uses this plate. {@code canonicalPlate} must come from
     * {@code LicensePlate.normalize}: plates are stored canonical, as in index {@code uq_vehicles_license_plate_active}.
     */
    @Query("select count(v) > 0 from Vehicle v where v.licensePlate = :plate and v.isDeleted = false")
    boolean existsActiveByPlate(@Param("plate") String canonicalPlate);

    /** Same as {@link #existsActiveByPlate} but ignoring the vehicle being edited. */
    @Query("select count(v) > 0 from Vehicle v "
            + "where v.licensePlate = :plate and v.isDeleted = false and v.vehicleId <> :vehicleId")
    boolean existsActiveByPlateExcept(@Param("plate") String canonicalPlate, @Param("vehicleId") UUID vehicleId);
}
