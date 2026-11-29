import type { VehicleStatus } from '@/types'

/** Router `location.state` accepted by Admin's VehicleManagement page (`/admin/vehicles`). */
export interface AdminVehiclesLocationState {
  /** Tab to open (e.g. "Quay lại tab Bảo trì" from the maintenance record). */
  tab?: VehicleStatus
  /** After completing maintenance on `/admin/maintenance/:vehicleId`: opens "Sẵn sàng" with a toast. */
  maintenanceCompleted?: {
    model: string
    licensePlate: string
    /** `notesSaved` of the complete-maintenance response (false = notes dropped, no booking to store them on). */
    notesSaved: boolean | null
  }
}
