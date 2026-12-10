import type {
  AdminInspectionHistoryQuery,
  CccdPurgeResult,
  CccdStatus,
  CreateStaffRequest,
  HistoryStaffOption,
  InspectionHistoryItem,
  InspectionHistorySummary,
  InspectionHistorySummaryQuery,
  MessageResponse,
  PageResponse,
  StaffEmailPolicyResponse,
  StaffResponse,
  UpdateStaffRequest,
  UUID,
  VehicleFormData,
  VehicleResponse,
} from '../types'
import { axiosInstance } from '@/utils/axiosInstance'

/** Axios swaps this for `multipart/form-data; boundary=...` when the body is `FormData`. */
const MULTIPART_CONFIG = { headers: { 'Content-Type': 'multipart/form-data' } }

/** Spring binds these as `@RequestParam model/licensePlate/seats` + `@RequestPart("avatar")` + angle files. */
function toVehicleFormData({
  model,
  licensePlate,
  seats,
  avatar,
  referenceImages,
  deletedAngles,
}: VehicleFormData): FormData {
  const formData = new FormData()
  formData.append('model', model)
  formData.append('licensePlate', licensePlate)
  if (seats !== undefined) formData.append('seats', String(seats))
  if (avatar) formData.append('avatar', avatar, avatar.name)
  if (referenceImages) {
    for (const [angle, file] of Object.entries(referenceImages)) {
      if (file) formData.append(angle, file, file.name)
    }
  }
  if (deletedAngles && deletedAngles.length > 0) {
    deletedAngles.forEach((angle) => formData.append('deletedAngles', angle))
  }
  return formData
}

export const adminService = {
  async getVehicles(): Promise<VehicleResponse[]> {
    const { data } = await axiosInstance.get<VehicleResponse[]>('/admin/vehicles')
    return data
  },

  async createVehicle(vehicle: VehicleFormData, onProgress?: (percent: number) => void): Promise<VehicleResponse> {
    const { data } = await axiosInstance.post<VehicleResponse>(
      '/admin/vehicles',
      toVehicleFormData(vehicle),
      {
        ...MULTIPART_CONFIG,
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total && onProgress) {
            const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total)
            onProgress(percent)
          }
        },
      },
    )
    return data
  },

  /** Omitting `avatar` keeps the current photo; the API has no way to remove one. */
  async updateVehicle(
    vehicleId: UUID,
    vehicle: VehicleFormData,
    onProgress?: (percent: number) => void,
  ): Promise<VehicleResponse> {
    const { data } = await axiosInstance.put<VehicleResponse>(
      `/admin/vehicles/${vehicleId}`,
      toVehicleFormData(vehicle),
      {
        ...MULTIPART_CONFIG,
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total && onProgress) {
            const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total)
            onProgress(percent)
          }
        },
      },
    )
    return data
  },

  async deleteVehicle(vehicleId: UUID): Promise<MessageResponse> {
    const { data } = await axiosInstance.delete<MessageResponse>(`/admin/vehicles/${vehicleId}`)
    return data
  },

  async getStaff(): Promise<StaffResponse[]> {
    const { data } = await axiosInstance.get<StaffResponse[]>('/admin/staff')
    return data
  },

  async getStaffEmailPolicy(): Promise<StaffEmailPolicyResponse> {
    const { data } = await axiosInstance.get<StaffEmailPolicyResponse>('/admin/staff/email-policy')
    return data
  },

  async createStaff(request: CreateStaffRequest): Promise<StaffResponse> {
    const { data } = await axiosInstance.post<StaffResponse>('/admin/staff', request)
    return data
  },

  async updateStaff(staffId: UUID, request: UpdateStaffRequest): Promise<StaffResponse> {
    const { data } = await axiosInstance.put<StaffResponse>(`/admin/staff/${staffId}`, request)
    return data
  },

  async deleteStaff(staffId: UUID): Promise<MessageResponse> {
    const { data } = await axiosInstance.delete<MessageResponse>(`/admin/staff/${staffId}`)
    return data
  },

  /** Returned rentals with the monitoring filters (`GET /admin/inspections/history`), newest check-out first. */
  async getHistory(query: AdminInspectionHistoryQuery): Promise<PageResponse<InspectionHistoryItem>> {
    const { data } = await axiosInstance.get<PageResponse<InspectionHistoryItem>>('/admin/inspections/history', {
      params: query,
    })
    return data
  },

  /** Summary cards over search / month / staff (`GET /admin/inspections/history/summary`). */
  async getHistorySummary(query: InspectionHistorySummaryQuery): Promise<InspectionHistorySummary> {
    const { data } = await axiosInstance.get<InspectionHistorySummary>('/admin/inspections/history/summary', {
      params: query,
    })
    return data
  },

  /** Everyone who ran a check-out, soft-deleted users and admins included (`GET /admin/inspections/history/staff`). */
  async getHistoryStaff(): Promise<HistoryStaffOption[]> {
    const { data } = await axiosInstance.get<HistoryStaffOption[]>('/admin/inspections/history/staff')
    return data
  },

  /** Deletes expired ID card photos now (`POST /admin/cccd-retention/run`), same as the daily job. */
  async runCccdPurge(): Promise<CccdPurgeResult> {
    const { data } = await axiosInstance.post<CccdPurgeResult>('/admin/cccd-retention/run')
    return data
  },

  /** "Giữ hồ sơ CCCD" (`POST /admin/bookings/{id}/cccd-hold`); 409 once the photos are deleted. */
  async holdCccd(bookingId: UUID, reason: string): Promise<CccdStatus> {
    const { data } = await axiosInstance.post<CccdStatus>(`/admin/bookings/${bookingId}/cccd-hold`, { reason })
    return data
  },

  /** "Bỏ giữ hồ sơ" (`DELETE /admin/bookings/{id}/cccd-hold`). */
  async releaseCccdHold(bookingId: UUID): Promise<CccdStatus> {
    const { data } = await axiosInstance.delete<CccdStatus>(`/admin/bookings/${bookingId}/cccd-hold`)
    return data
  },
}
