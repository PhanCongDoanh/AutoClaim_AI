import type { AngleCode, SlotSeverity, SlotValidationResult } from '@/types'
import { ANGLE_LABELS } from './photoAngles'

/** validate-slot codes meaning the AI could not check the photo at all (our infrastructure, not the photo). */
export const AI_UNAVAILABLE_CODES: ReadonlySet<string> = new Set(['AI_SERVICE_UNAVAILABLE', 'AI_VALIDATION_ERROR'])

export const AI_UNAVAILABLE_TOAST = 'Không kiểm tra được ảnh do AI tạm ngưng'

function angleLabel(angle: AngleCode | string | null | undefined): string | null {
  if (!angle) return null
  return ANGLE_LABELS[angle as AngleCode] ?? null
}

/**
 * Lower-case reason for an AI warning, read after "AI cảnh báo:" (e.g. in the rental history).
 * Unknown codes fall back to the server message, then to the raw code.
 */
export function slotWarningReason(
  errorCode: string | null | undefined,
  detectedAngle?: AngleCode | string | null,
  fallbackMessage?: string | null,
): string {
  switch (errorCode) {
    case 'WRONG_VIEWPOINT': {
      const label = angleLabel(detectedAngle)
      return label ? `ảnh có thể là ${label}` : 'ảnh có thể chụp sai góc'
    }
    case 'VIEWPOINT_UNCERTAIN':
      return 'không xác định được góc chụp'
    case 'EXCESSIVE_DEVIATION':
      return 'ảnh lệch nhiều so với ảnh lúc giao xe'
    case 'ALIGNMENT_FAILED':
    case 'ALIGNMENT_UNRELIABLE':
      return 'không căn chỉnh được với ảnh lúc giao xe'
    case 'IMAGE_TOO_BLURRY':
      return 'ảnh bị mờ'
    case 'IMAGE_TOO_DARK':
      return 'ảnh quá tối'
    case 'IMAGE_TOO_BRIGHT':
      return 'ảnh quá sáng hoặc bị chói'
    case 'REFERENCE_IMAGE_MISSING':
    case 'MISSING_REFERENCE_IMAGE':
      return 'không có ảnh lúc giao xe để đối chiếu'
    case 'AI_SERVICE_UNAVAILABLE':
    case 'AI_VALIDATION_ERROR':
      return 'không kiểm tra được ảnh do AI tạm ngưng'
    default:
      return fallbackMessage?.trim() || errorCode || 'ảnh chưa đạt chuẩn kiểm định'
  }
}

/** Stand-alone sentence for the yellow box on a capture slot, e.g. "AI cho rằng đây là Góc trước trái". */
export function slotWarningSentence(result: Pick<SlotValidationResult, 'errorCode' | 'detectedAngle' | 'message'>): string {
  if (result.errorCode === 'WRONG_VIEWPOINT') {
    const label = angleLabel(result.detectedAngle)
    if (label) return `AI cho rằng đây là ${label}`
  }
  const reason = slotWarningReason(result.errorCode, result.detectedAngle, result.message)
  return reason.charAt(0).toUpperCase() + reason.slice(1)
}

/** Severity of a validate-slot result; an outdated backend without `severity` is treated fail-closed. */
export function resolveSeverity(result: Pick<SlotValidationResult, 'valid' | 'severity'>): SlotSeverity {
  return result.severity ?? (result.valid ? 'PASS' : 'BLOCK')
}
