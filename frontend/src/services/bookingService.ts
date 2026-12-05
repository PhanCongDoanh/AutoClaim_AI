import { axiosInstance } from '@/utils/axiosInstance'
import type { LocalDateTime, UUID } from '@/types'

export interface ExtendBookingRequest {
  newExpectedReturnAt: string
  reason?: string
}

export interface BookingExtensionResponse {
  extensionId: UUID
  bookingId: UUID
  previousExpectedReturnAt: LocalDateTime
  newExpectedReturnAt: LocalDateTime
  reason: string | null
  extendedById: UUID | null
  extendedByName: string | null
  createdAt: LocalDateTime
}

export const bookingService = {
  async extendBooking(bookingId: UUID, request: ExtendBookingRequest): Promise<BookingExtensionResponse> {
    const { data } = await axiosInstance.post<BookingExtensionResponse>(
      `/bookings/${bookingId}/extend`,
      request,
    )
    return data
  },

  async getExtensions(bookingId: UUID): Promise<BookingExtensionResponse[]> {
    const { data } = await axiosInstance.get<BookingExtensionResponse[]>(
      `/bookings/${bookingId}/extensions`,
    )
    return data
  },
}
