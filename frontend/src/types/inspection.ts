import type { LocalDateTime, UUID } from './common'
import type { AngleCode, BookingStatus, SessionType, VehicleStatus } from './enums'
import type { VehicleResponse } from './vehicle'

/** `inspection_sessions.ai_status` of a CHECK_OUT session (a missing value is reported as `FAILED`). */
export type AiStatus = 'PENDING' | 'PROCESSING' | 'DONE' | 'FAILED'

/** Trạng thái tiền kiểm định góc chụp của từng slot ảnh (FAIL-CLOSED) */
export type SlotValidationStatus =
  | 'EMPTY'
  | 'VALIDATING'
  | 'VALID'
  | 'INVALID'
  | 'ERROR'
  /** CCCD photo accepted but not auto-verified; staff must confirm against the original card. */
  | 'NEEDS_CONFIRMATION'
  /** Vehicle angle: AI warned (severity WARN); staff must choose "Giữ ảnh này" or retake. */
  | 'WARNING'
  /** Vehicle angle: AI warned and staff chose "Giữ ảnh này"; counts as ready to submit. */
  | 'CONFIRMED'

/** Mirrors backend `SlotSeverity`: BLOCK rejects, WARN needs staff confirmation, PASS is valid. */
export type SlotSeverity = 'BLOCK' | 'WARN' | 'PASS'

export interface SlotValidationQualityDetails {
  blur_score?: number
  brightness?: number
  width?: number
  height?: number
}

export interface SlotValidationResult {
  valid: boolean
  /** Missing only from an outdated backend; treat as `valid ? PASS : BLOCK`. */
  severity?: SlotSeverity | null
  expectedAngle?: AngleCode | string | null
  detectedAngle?: AngleCode | string | null
  viewpointVerified?: boolean
  viewpointScore?: number | null
  qualityPassed?: boolean
  qualityDetails?: SlotValidationQualityDetails | null
  aligned?: boolean
  alignmentReliable?: boolean
  inliers?: number | null
  deviationPercent?: number | null
  comparableCoveragePercent?: number | null
  maxDeviationPercent?: number | null
  errorCode?: string | null
  message?: string | null
  imageHash?: string | null
}

/** Mirrors `CheckInRequest` (sent as the `data` part of a multipart request). */
export interface CheckInRequest {
  renterName: string
  renterPhone: string
  vehicleId: UUID
  expectedReturnAt?: LocalDateTime
  handoverNotes?: string
  /** Angles whose AI warning the staff member accepted with "Giữ ảnh này". */
  confirmedAngles?: AngleCode[]
}

/** Mirrors `CheckOutRequest` (sent as the `data` part of a multipart request). */
export interface CheckOutRequest {
  bookingId: UUID
  /** Angles whose AI warning the staff member accepted with "Giữ ảnh này". */
  confirmedAngles?: AngleCode[]
}

/** Mirrors `OverrideDamageRequest`. The reason is required (400 when blank). */
export interface OverrideDamageRequest {
  overrideReason: string
}

/** Mirrors `InspectionResponseDto`. */
export interface InspectionResponse {
  sessionId: UUID
  bookingId: UUID
  vehicleId: UUID
  sessionType: SessionType
  bookingStatus: BookingStatus
  vehicleStatus: VehicleStatus
  imageCount: number
  createdAt: LocalDateTime
  message: string
}

/** Mirrors `DamageDto`. `boundingBox` is a raw JSON string from the AI module. */
export interface Damage {
  detectionId: UUID
  damageType: string
  partName: string | null
  confidenceScore: number
  boundingBox: string
  isOverridden: boolean
  overrideReason: string | null
  /** Staff who rejected the detection; null when not overridden or overridden before V7. */
  overriddenByName: string | null
  /** When it was rejected; null when not overridden or overridden before V7. */
  overriddenAt: LocalDateTime | null
}

/** Mirrors `ImageResultDto`. `checkIn*` fields pair a check-out image with its check-in counterpart. */
export interface ImageResult {
  imageId: UUID
  /** Null once an ID card photo (CCCD_FRONT/BACK) was deleted under the retention policy. */
  imageUrl: string | null
  checkInImageId: UUID | null
  checkInImageUrl: string | null
  angleCode: AngleCode
  damages: Damage[]
  /** AI warning kept on this (check-out) photo; null when it passed. */
  warning: ImageWarning | null
  /** Same for the check-in photo of this angle. */
  checkInWarning: ImageWarning | null
}

/** Mirrors `ImageWarningDto`: AI pre-validation warning stored with a saved photo. */
export interface ImageWarning {
  errorCode: string | null
  detectedAngle: AngleCode | string | null
  /** true: staff pressed "Giữ ảnh này"; false: the warning only came up on the re-check at submit. */
  staffConfirmed: boolean
}

/** Mirrors `SessionResultResponseDto`. Self-contained so result screens survive a reload. */
export interface SessionResultResponse {
  sessionId: UUID
  sessionType: SessionType
  /** Null for CHECK_IN sessions. */
  aiStatus: AiStatus | null
  /** Session time (the check-out time for a CHECK_OUT session). */
  createdAt: LocalDateTime
  bookingId: UUID
  bookingStatus: BookingStatus
  expectedReturnAt: LocalDateTime | null
  checkInSessionId: UUID | null
  checkInAt: LocalDateTime | null
  vehicleId: UUID
  /** Vehicle fields only; its rental fields are null. `status` is the vehicle's current status. */
  vehicle: VehicleResponse
  renterName: string | null
  renterPhone: string | null
  /** Staff who created this session (the check-out staff for a CHECK_OUT session). */
  staffName: string | null
  /** Staff who created the booking's CHECK_IN session (handed the vehicle over). */
  checkInStaffName: string | null
  handoverNotes: string | null
  /** Set when the vehicle came back from maintenance with notes. */
  maintenanceNotes: string | null
  /** When the booking's ID card photos were deleted for good; their `imageUrl` is then null. */
  cccdPurgedAt: LocalDateTime | null
  /** Admin "Giữ hồ sơ CCCD": the ID card photos are kept past the retention period. */
  cccdHold: boolean
  cccdHoldReason: string | null
  cccdHoldByName: string | null
  /** Check-out time + retention; null while held, while the rental is ongoing or once purged. */
  cccdScheduledPurgeAt: LocalDateTime | null
  /** Sorted ANGLE_1..8 (CCCD_FRONT/BACK first for CHECK_IN); damages sorted by confidence, highest first. */
  images: ImageResult[]
}

/** Mirrors `AiProgressDto` (`GET /api/inspections/{sessionId}/ai-progress`). */
export interface AiProgress {
  sessionId: UUID
  status: AiStatus
  /** 0..100. */
  progress: number
  /** Angle being analysed, e.g. `ANGLE_5`; null when idle or finished. */
  currentAngle: AngleCode | null
  /** Angles already analysed. Empty when `live` is false. */
  completedAngles: AngleCode[]
  totalAngles: number | null
  /** Only set when `status` is `DONE` and `live` is true. */
  newDamages: number | null
  error: string | null
  /** False when the AI service lost the session (restart) or is unreachable: only `status` is reliable. */
  live: boolean
}

/** Mirrors `CccdStatusDto` (`POST`/`DELETE /api/admin/bookings/{bookingId}/cccd-hold`). */
export interface CccdStatus {
  bookingId: UUID
  cccdPurgedAt: LocalDateTime | null
  cccdHold: boolean
  cccdHoldReason: string | null
  cccdHoldByName: string | null
  cccdHoldAt: LocalDateTime | null
  cccdScheduledPurgeAt: LocalDateTime | null
}

/** Mirrors `CccdPurgeResultDto` (`POST /api/admin/cccd-retention/run`). */
export interface CccdPurgeResult {
  /** Expired bookings selected in this run. */
  checked: number
  /** Bookings whose ID card photos are now all deleted. */
  purgedBookings: number
  /** Photos deleted (and verified gone) in this run. */
  purgedImages: number
  /** Bookings with a photo that could not be deleted; retried on the next run. */
  failed: number
}
