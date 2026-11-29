import type {
  CompleteMaintenanceRequest,
  UUID,
  VehicleCounts,
  VehicleQuery,
  VehicleResponse,
} from '../types'
import { axiosInstance } from '@/utils/axiosInstance'

export const vehicleService = {
  async getVehicles(query: VehicleQuery): Promise<VehicleResponse[]> {
    const { data } = await axiosInstance.get<VehicleResponse[]>('/vehicles', { params: query })
    return data
  },

  /** Non-deleted vehicles per status, for the dashboard tab badges. */
  async getCounts(): Promise<VehicleCounts> {
    const { data } = await axiosInstance.get<VehicleCounts>('/vehicles/counts')
    return data
  },

  /** Admin-only maintenance details for a single vehicle currently in MAINTENANCE status. */
  async getMaintenanceVehicle(vehicleId: UUID): Promise<VehicleResponse> {
    const { data } = await axiosInstance.get<VehicleResponse>(`/vehicles/${vehicleId}/maintenance`)
    return data
  },

  async completeMaintenance(
    vehicleId: UUID,
    request?: CompleteMaintenanceRequest,
  ): Promise<VehicleResponse> {
    const { data } = await axiosInstance.patch<VehicleResponse>(
      `/vehicles/${vehicleId}/complete-maintenance`,
      request,
    )
    return data
  },

  /** 8 standard reference images mapped by angle code (ANGLE_1 to ANGLE_8). */
  async getReferences(vehicleId: UUID): Promise<Record<string, string>> {
    const { data } = await axiosInstance.get<Record<string, string>>(
      `/vehicles/${vehicleId}/references`,
    )
    return data
  },
}
