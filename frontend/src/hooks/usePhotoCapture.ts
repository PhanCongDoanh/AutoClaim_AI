import { isAxiosError } from 'axios'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { AngleCode, SlotValidationResult, SlotValidationStatus } from '@/types'
import { compressImage } from '@/utils/imageCompression'
import { applyEvidenceWatermark } from '@/utils/evidenceWatermark'
import { inspectionService } from '@/services/inspectionService'
import { ANGLE_LABELS } from '@/components/inspection/photoAngles'
import {
  AI_UNAVAILABLE_CODES,
  AI_UNAVAILABLE_TOAST,
  resolveSeverity,
  slotWarningSentence,
} from '@/components/inspection/slotWarning'
import type { ParsedCccdInfo } from '@/utils/cccdQrParser'
import {
  CCCD_INVALID_CARD_MESSAGE,
  CCCD_NEEDS_CONFIRMATION_MESSAGE,
  validateCccdImage,
  type CccdValidationResult,
} from '@/utils/cccdValidator'

const MAX_DIMENSION_PX = 1280
const STEP_TIMEOUT_MS = 4000
const OCR_TIMEOUT_MS = 8000
const DIRECT_FALLBACK_MAX_BYTES = 5 * 1024 * 1024

const EXTENSION_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true
        resolve(fallback)
      }
    }, timeoutMs)

    promise
      .then((value) => {
        if (!settled) {
          settled = true
          window.clearTimeout(timer)
          resolve(value)
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true
          window.clearTimeout(timer)
          resolve(fallback)
        }
      })
  })
}

/**
 * Normalizes `.jfif` or unknown/empty MIME image files into standard `image/jpeg`
 * using HTMLImageElement + Canvas.toBlob('image/jpeg', 0.9) so browser-image-compression
 * and backend upload never hang or reject `.jfif` uploads.
 */
async function normalizeImageFile(file: File): Promise<File> {
  const lowerName = file.name.toLowerCase()
  const needsConversion =
    !file.type ||
    file.type === 'image/jfif' ||
    file.type === 'application/octet-stream' ||
    lowerName.endsWith('.jfif')

  if (!needsConversion) return file

  const converted = await withTimeout<File | null>(
    new Promise<File | null>((resolve) => {
      const url = URL.createObjectURL(file)
      const img = new Image()
      img.onload = () => {
        try {
          const natW = img.naturalWidth || img.width
          const natH = img.naturalHeight || img.height
          if (natW <= 0 || natH <= 0) {
            URL.revokeObjectURL(url)
            resolve(null)
            return
          }
          const scale = Math.min(1, 2000 / Math.max(natW, natH))
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(natW * scale))
          canvas.height = Math.max(1, Math.round(natH * scale))
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            URL.revokeObjectURL(url)
            resolve(null)
            return
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
          URL.revokeObjectURL(url)
          canvas.toBlob(
            (blob) => {
              if (!blob) {
                resolve(null)
                return
              }
              const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo'
              resolve(
                new File([blob], `${baseName}.jpg`, {
                  type: 'image/jpeg',
                  lastModified: Date.now(),
                }),
              )
            },
            'image/jpeg',
            0.9,
          )
        } catch {
          URL.revokeObjectURL(url)
          resolve(null)
        }
      }
      img.onerror = () => {
        URL.revokeObjectURL(url)
        resolve(null)
      }
      img.src = url
    }),
    STEP_TIMEOUT_MS,
    null,
  )

  return converted ?? file
}

async function computeFileSha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
}

export interface CapturedPhoto {
  /** Compressed file, renamed to `<ANGLE_CODE>.<ext>`. */
  file: File
  previewUrl: string
  capturedAt: Date
  sha256?: string
  /** SHA-256 of the raw input file before watermarking, to still catch gallery duplicates. */
  rawSha256?: string
  /** Origin of capture (`QR_CODE` when auto-captured from CCCD QR scan). */
  source?: 'CAMERA' | 'QR_CODE'
}

export interface PhotoSlot {
  /** Last successfully processed photo; kept while a retake is being processed. */
  photo: CapturedPhoto | null
  isCompressing: boolean
  status: SlotValidationStatus
  validationResult: SlotValidationResult | null
  error: string | null
  /** Non-blocking soft warning (QR not detected on CCCD_FRONT, or the AI warning of a `WARNING`/`CONFIRMED` angle). */
  warning?: string | null
}

export interface CaptureOutcome {
  /** `WARNING`: AI warned (severity WARN); the slot waits for "Giữ ảnh này" or a retake. */
  status: 'VALID' | 'WARNING' | 'INVALID' | 'ERROR' | 'CANCELLED'
  message?: string | null
  warning?: string | null
  qrInfo?: ParsedCccdInfo | null
  /** Decoded CCCD QR info returned when `CCCD_FRONT` contains a valid chip QR code. */
  cccdData?: ParsedCccdInfo | null
  /** CCCD photo was accepted (`status: 'VALID'`) but the slot is `NEEDS_CONFIRMATION`. */
  needsConfirmation?: boolean
}

export const EMPTY_PHOTO_SLOT: PhotoSlot = {
  photo: null,
  isCompressing: false,
  status: 'EMPTY',
  validationResult: null,
  error: null,
  warning: null,
}

export function isSlotReady(slot: PhotoSlot | undefined, isIdCard = false): boolean {
  if (!slot?.photo || slot.isCompressing) return false
  if (isIdCard) {
    return (
      Boolean(slot.photo) &&
      !slot.isCompressing &&
      !slot.error &&
      (slot.status === 'VALID' || slot.status === 'NEEDS_CONFIRMATION')
    )
  }
  // Vehicle angles: passed AI pre-validation, or AI warned and staff chose "Giữ ảnh này"
  return slot.status === 'VALID' || slot.status === 'CONFIRMED'
}

/** Slots whose photo is kept (or awaiting a keep/retake decision): a new photo must not duplicate them. */
function holdsPhoto(slot: PhotoSlot | undefined): boolean {
  return slot?.status === 'VALID' || slot?.status === 'WARNING' || slot?.status === 'CONFIRMED'
}

/** Backend unreachable, timed out or failed (5xx): our infrastructure, so warn instead of blocking. */
function isInfrastructureError(err: unknown): boolean {
  if (!isAxiosError(err)) return false
  return !err.response || err.response.status >= 500
}

/** Shown once even when several slots hit the outage at the same time. */
function notifyAiUnavailable() {
  toast.warning(AI_UNAVAILABLE_TOAST, { id: 'ai-validate-unavailable' })
}

export interface CaptureContext {
  vehicleId?: string
  bookingId?: string
  sessionType?: 'CHECK_IN' | 'CHECK_OUT'
  licensePlate?: string
  source?: 'CAMERA' | 'QR_CODE'
  onCccdQrDecoded?: (info: ParsedCccdInfo) => void
}

/** Compresses captured photos per angle, calls AI pre-validation, and owns preview object URLs. */
export function usePhotoCapture() {
  const [slots, setSlots] = useState<Partial<Record<AngleCode, PhotoSlot>>>({})
  const slotsRef = useRef(slots)
  useEffect(() => {
    slotsRef.current = slots
  }, [slots])

  const previewUrlsRef = useRef(new Map<AngleCode, string>())
  const latestRequestRef = useRef(new Map<AngleCode, number>())
  const abortControllersRef = useRef(new Map<AngleCode, AbortController>())

  useEffect(() => {
    const previewUrls = previewUrlsRef.current
    const controllers = abortControllersRef.current
    return () => {
      previewUrls.forEach((url) => URL.revokeObjectURL(url))
      previewUrls.clear()
      controllers.forEach((ctrl) => ctrl.abort())
      controllers.clear()
    }
  }, [])

  const updateSlot = useCallback((key: AngleCode, patch: Partial<PhotoSlot>) => {
    setSlots((prev) => ({ ...prev, [key]: { ...EMPTY_PHOTO_SLOT, ...prev[key], ...patch } }))
  }, [])

  const capture = useCallback(
    async (key: AngleCode, file: File, context?: CaptureContext): Promise<CaptureOutcome> => {
      // Abort any ongoing validation for this slot
      const existingCtrl = abortControllersRef.current.get(key)
      if (existingCtrl) {
        existingCtrl.abort()
      }
      const abortController = new AbortController()
      abortControllersRef.current.set(key, abortController)

      const requestId = (latestRequestRef.current.get(key) ?? 0) + 1
      latestRequestRef.current.set(key, requestId)

      // Start compression & validation
      updateSlot(key, {
        isCompressing: true,
        status: 'VALIDATING',
        error: null,
        warning: null,
        validationResult: null,
      })

      let finalized = false

      try {
        // 1. Normalize `.jfif` or empty MIME type to standard `image/jpeg`
        const normalizedFile = await normalizeImageFile(file)
        if (latestRequestRef.current.get(key) !== requestId) {
          finalized = true
          return { status: 'CANCELLED' }
        }

        // 2. CCCD validation (zxing-wasm QR + Tesseract OCR) with 8000ms Promise.race timeout
        let decodedQrInfo: ParsedCccdInfo | null = null
        let cccdSoftWarning: string | null = null
        let cccdNeedsConfirmation = false
        if (key === 'CCCD_FRONT' || key === 'CCCD_BACK') {
          if (context?.source !== 'QR_CODE') {
            // A timeout means OCR did not finish (load/size checks run first), so treat it like an OCR error.
            const timeoutFallback: CccdValidationResult = {
              valid: true,
              needsConfirmation: true,
              message: null,
              warning: CCCD_NEEDS_CONFIRMATION_MESSAGE,
              qrInfo: null,
              qrVerified: false,
            }
            const cccdCheck = await withTimeout(
              validateCccdImage(normalizedFile, key),
              OCR_TIMEOUT_MS,
              timeoutFallback,
            )
            if (latestRequestRef.current.get(key) !== requestId) {
              finalized = true
              return { status: 'CANCELLED' }
            }

            if (!cccdCheck.valid) {
              const msg = cccdCheck.message || CCCD_INVALID_CARD_MESSAGE
              finalized = true
              updateSlot(key, {
                isCompressing: false,
                status: 'INVALID',
                error: msg,
                warning: null,
                validationResult: null,
              })
              return { status: 'INVALID', message: msg }
            }

            if (key === 'CCCD_FRONT' && cccdCheck.qrInfo) {
              decodedQrInfo = cccdCheck.qrInfo
            }
            cccdSoftWarning = cccdCheck.warning
            cccdNeedsConfirmation = Boolean(cccdCheck.needsConfirmation)
          }
        }

        const rawSha256 = await computeFileSha256(normalizedFile)
        if (latestRequestRef.current.get(key) !== requestId) {
          finalized = true
          return { status: 'CANCELLED' }
        }

        // 3. Watermark + Compression with 4000ms Promise.race timeout
        //    If timed out and original file < 5MB, use original normalized file directly.
        const capturedAt = new Date()
        const angleLabel = ANGLE_LABELS[key] || key

        const compressPipeline = async (): Promise<File> => {
          const watermarked = await applyEvidenceWatermark(normalizedFile, {
            licensePlate: context?.licensePlate,
            angleLabel,
            capturedAt,
          })
          return compressImage(watermarked, MAX_DIMENSION_PX)
        }

        const directFallback =
          normalizedFile.size < DIRECT_FALLBACK_MAX_BYTES ? normalizedFile : null
        const processedFile = await withTimeout<File | null>(
          compressPipeline(),
          STEP_TIMEOUT_MS,
          directFallback,
        )
        if (latestRequestRef.current.get(key) !== requestId) {
          finalized = true
          return { status: 'CANCELLED' }
        }

        const finalSource = processedFile ?? normalizedFile
        const extension = EXTENSION_BY_TYPE[finalSource.type] ?? 'jpg'
        const renamed = new File([finalSource], `${key}.${extension}`, {
          type: finalSource.type || 'image/jpeg',
        })
        const previewUrl = URL.createObjectURL(renamed)
        const sha256 = await computeFileSha256(renamed)

        const previousUrl = previewUrlsRef.current.get(key)
        if (previousUrl) URL.revokeObjectURL(previousUrl)
        previewUrlsRef.current.set(key, previewUrl)

        const photoObj: CapturedPhoto = {
          file: renamed,
          previewUrl,
          capturedAt,
          sha256,
          rawSha256,
          source: decodedQrInfo ? 'QR_CODE' : (context?.source ?? 'CAMERA'),
        }

        // CCCD cards duplicate check & completion
        if (key === 'CCCD_FRONT' || key === 'CCCD_BACK') {
          const otherIdKey: AngleCode = key === 'CCCD_FRONT' ? 'CCCD_BACK' : 'CCCD_FRONT'
          const otherSlot = slotsRef.current[otherIdKey]
          const isDup =
            (otherSlot?.photo?.sha256 && otherSlot.photo.sha256 === sha256) ||
            (otherSlot?.photo?.rawSha256 && otherSlot.photo.rawSha256 === rawSha256)
          if (isDup) {
            const msg = 'Ảnh CCCD mặt sau bị trùng lặp với mặt trước. Vui lòng chụp rõ hai mặt thẻ riêng biệt.'
            finalized = true
            updateSlot(key, {
              photo: photoObj,
              isCompressing: false,
              status: 'INVALID',
              error: msg,
              validationResult: null,
            })
            return { status: 'INVALID', message: msg }
          }

          finalized = true
          updateSlot(key, {
            photo: photoObj,
            isCompressing: false,
            status: cccdNeedsConfirmation ? 'NEEDS_CONFIRMATION' : 'VALID',
            error: null,
            warning: cccdSoftWarning,
            validationResult: null,
          })
          if (decodedQrInfo) {
            context?.onCccdQrDecoded?.(decodedQrInfo)
          }
          return {
            status: 'VALID',
            warning: cccdSoftWarning,
            qrInfo: decodedQrInfo,
            cccdData: decodedQrInfo,
            needsConfirmation: cccdNeedsConfirmation,
          }
        }

        // Vehicle angles: Check client-side duplicate across all other slots holding a photo
        const duplicateEntry = Object.entries(slotsRef.current).find(
          ([k, s]) =>
            k !== key &&
            holdsPhoto(s) &&
            ((s?.photo?.sha256 && s.photo.sha256 === sha256) ||
              (s?.photo?.rawSha256 && s.photo.rawSha256 === rawSha256)),
        )
        if (duplicateEntry) {
          const dupKey = duplicateEntry[0] as AngleCode
          const dupName = ANGLE_LABELS[dupKey] || dupKey
          const msg = `Ảnh này đã được sử dụng tại ${dupName}. Vui lòng chụp ảnh khác.`
          finalized = true
          updateSlot(key, {
            photo: photoObj,
            isCompressing: false,
            status: 'INVALID',
            error: msg,
            validationResult: null,
          })
          return { status: 'INVALID', message: msg }
        }

        // Vehicle angles (ANGLE_1..ANGLE_8): Call backend pre-validation API
        updateSlot(key, {
          photo: photoObj,
          isCompressing: false,
          status: 'VALIDATING',
          error: null,
        })

        const clientHashes = Object.entries(slotsRef.current)
          .filter(([k, s]) => k !== key && holdsPhoto(s) && (s?.photo?.sha256 || s?.validationResult?.imageHash))
          .map(([, s]) => s!.photo?.sha256 || s!.validationResult!.imageHash!)

        try {
          const result = await inspectionService.validateSlot(
            {
              vehicleId: context?.vehicleId,
              bookingId: context?.bookingId,
              angleCode: key,
              sessionType: context?.sessionType || 'CHECK_IN',
              image: renamed,
              clientHashes,
            },
            abortController.signal,
          )

          if (latestRequestRef.current.get(key) !== requestId) {
            finalized = true
            return { status: 'CANCELLED' }
          }

          const severity = resolveSeverity(result)
          if (severity === 'PASS') {
            finalized = true
            updateSlot(key, {
              photo: photoObj,
              isCompressing: false,
              status: 'VALID',
              validationResult: result,
              error: null,
              warning: null,
            })
            return { status: 'VALID', message: result.message }
          } else if (severity === 'WARN') {
            const sentence = slotWarningSentence(result)
            if (result.errorCode && AI_UNAVAILABLE_CODES.has(result.errorCode)) notifyAiUnavailable()
            finalized = true
            updateSlot(key, {
              photo: photoObj,
              isCompressing: false,
              status: 'WARNING',
              validationResult: result,
              error: null,
              warning: sentence,
            })
            return { status: 'WARNING', message: sentence, warning: sentence }
          } else {
            const msg = result.message || 'Ảnh không đạt chuẩn kiểm định góc chụp.'
            finalized = true
            updateSlot(key, {
              photo: photoObj,
              isCompressing: false,
              status: 'INVALID',
              validationResult: result,
              error: msg,
              warning: null,
            })
            return { status: 'INVALID', message: msg }
          }
        } catch (err: unknown) {
          if (latestRequestRef.current.get(key) !== requestId) {
            finalized = true
            return { status: 'CANCELLED' }
          }
          const anyErr = err as { name?: string; response?: { data?: { message?: string } } }
          if (anyErr?.name === 'CanceledError' || anyErr?.name === 'AbortError') {
            finalized = true
            return { status: 'CANCELLED' }
          }
          if (isInfrastructureError(err)) {
            const unavailable: SlotValidationResult = {
              valid: false,
              severity: 'WARN',
              errorCode: 'AI_SERVICE_UNAVAILABLE',
              message: AI_UNAVAILABLE_TOAST,
              imageHash: sha256,
            }
            const sentence = slotWarningSentence(unavailable)
            notifyAiUnavailable()
            finalized = true
            updateSlot(key, {
              photo: photoObj,
              isCompressing: false,
              status: 'WARNING',
              validationResult: unavailable,
              error: null,
              warning: sentence,
            })
            return { status: 'WARNING', message: sentence, warning: sentence }
          }
          const msg = anyErr?.response?.data?.message || 'Không thể kiểm tra ảnh. Vui lòng thử lại.'
          finalized = true
          updateSlot(key, {
            photo: photoObj,
            isCompressing: false,
            status: 'ERROR',
            validationResult: null,
            error: msg,
          })
          return { status: 'ERROR', message: msg }
        }
      } catch {
        if (latestRequestRef.current.get(key) !== requestId) {
          finalized = true
          return { status: 'CANCELLED' }
        }
        const msg = 'Không thể xử lý ảnh. Vui lòng thử lại.'
        finalized = true
        updateSlot(key, {
          isCompressing: false,
          status: 'ERROR',
          error: msg,
        })
        return { status: 'ERROR', message: msg }
      } finally {
        // Safety net: never leave a slot stuck in compressing/validating state
        if (!finalized && latestRequestRef.current.get(key) === requestId) {
          updateSlot(key, {
            isCompressing: false,
            status: 'ERROR',
            error: 'Quá trình xử lý ảnh bị gián đoạn. Vui lòng thử lại.',
          })
        }
      }
    },
    [updateSlot],
  )

  const invalidateSlots = useCallback(
    (invalidAnglesMap?: Record<string, { errorCode?: string; message?: string }>) => {
      if (!invalidAnglesMap) return
      setSlots((prev) => {
        const next = { ...prev }
        for (const [angle, info] of Object.entries(invalidAnglesMap)) {
          const slotKey = angle as AngleCode
          if (next[slotKey]) {
            next[slotKey] = {
              ...next[slotKey]!,
              status: 'INVALID',
              error: info?.message || 'Ảnh không đạt chuẩn kiểm định.',
              warning: null,
            }
          }
        }
        return next
      })
    },
    [],
  )

  /** Staff accepted the AI warning on this angle ("Giữ ảnh này"). */
  const confirmSlot = useCallback((key: AngleCode) => {
    setSlots((prev) => {
      const slot = prev[key]
      if (slot?.status !== 'WARNING') return prev
      return { ...prev, [key]: { ...slot, status: 'CONFIRMED' } }
    })
  }, [])

  /** Angles kept despite an AI warning, sent as `confirmedAngles` with check-in / check-out. */
  const getConfirmedAngles = useCallback(
    (keys: readonly AngleCode[]): AngleCode[] => keys.filter((key) => slots[key]?.status === 'CONFIRMED'),
    [slots],
  )

  const countReady = useCallback(
    (keys: readonly AngleCode[]) =>
      keys.filter((key) => {
        const isId = key === 'CCCD_FRONT' || key === 'CCCD_BACK'
        return isSlotReady(slots[key], isId)
      }).length,
    [slots],
  )

  /** Files in the given key order, or `null` while any photo is missing or still compressing/validating. */
  const getOrderedFiles = useCallback(
    (keys: readonly AngleCode[]): File[] | null => {
      const files = keys.map((key) => {
        const isId = key === 'CCCD_FRONT' || key === 'CCCD_BACK'
        return isSlotReady(slots[key], isId) ? slots[key]?.photo?.file : null
      })
      return files.every((file): file is File => file instanceof File) ? files : null
    },
    [slots],
  )

  const getSlot = useCallback((key: AngleCode) => slots[key] ?? EMPTY_PHOTO_SLOT, [slots])

  return { getSlot, capture, confirmSlot, countReady, getOrderedFiles, getConfirmedAngles, invalidateSlots }
}
