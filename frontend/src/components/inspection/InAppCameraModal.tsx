import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Flashlight,
  FlashlightOff,
  ImagePlus,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { createPortal } from 'react-dom'
import { outsideLayerProps } from '@/lib/dialogLayers'
import { ANGLE_LABELS, DEMO_ANGLE_IMAGES, VEHICLE_PHOTO_KEYS } from '@/components/inspection/photoAngles'
import type { CaptureOutcome, PhotoSlot } from '@/hooks/usePhotoCapture'
import { isSlotReady } from '@/hooks/usePhotoCapture'
import { cn } from '@/lib/utils'
import type { AngleCode } from '@/types'
import {
  acquireCameraStream,
  stopStreamTracks,
  type CameraDeviceOption,
} from '@/utils/cameraStream'
import { analyzeCanvasQuality, type ClientPrecheckResult } from '@/utils/imagePrecheck'

interface TorchCapabilities extends MediaTrackCapabilities {
  torch?: boolean
}

interface TorchConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean
}

export interface InAppCameraModalProps {
  open: boolean
  initialAngle: AngleCode
  sessionType: 'CHECK_IN' | 'CHECK_OUT'
  /** Optional override title (e.g. "Ảnh đại diện xe" when capturing a vehicle avatar). */
  customTitle?: string
  /** Hide the SVG/ID-card guide overlay (used for vehicle avatar capture). */
  hideGuideOverlay?: boolean
  /** Enables Guided Auto-Advance across the 8 vehicle angles. */
  guidedMode?: boolean
  /** Lookup current slot state (needed in guided mode to find the next incomplete angle). */
  getSlot?: (key: AngleCode) => PhotoSlot
  /** Reference photos per angle (Check-in photos during Check-out for Ghost Overlay). */
  referenceUrls?: Partial<Record<AngleCode, string>>
  /** Called when the user confirms a captured or gallery-picked photo. */
  onAcceptPhoto: (angle: AngleCode, file: File) => Promise<CaptureOutcome> | void
  /** "Giữ ảnh này" on a photo the AI warned about (outcome `WARNING`); without it the warning is shown only. */
  onConfirmWarning?: (angle: AngleCode) => void
  onClose: () => void
}

type Feedback =
  | { type: 'error' | 'success'; text: string }
  /** AI warned about the photo just sent for `angle`: staff keeps it or retakes. */
  | { type: 'warning'; text: string; angle: AngleCode }

interface CapturedPreview {
  file: File
  objectUrl: string
  precheck: ClientPrecheckResult
}

function isIdCardAngle(angle: AngleCode): boolean {
  return angle === 'CCCD_FRONT' || angle === 'CCCD_BACK'
}

function getAngleOrderNumber(angle: AngleCode): number | null {
  const idx = VEHICLE_PHOTO_KEYS.indexOf(angle as (typeof VEHICLE_PHOTO_KEYS)[number])
  return idx >= 0 ? idx + 1 : null
}

function findNextIncompleteAngle(
  current: AngleCode,
  getSlot: ((key: AngleCode) => PhotoSlot) | undefined,
  justValidatedAngle: AngleCode,
): AngleCode | null {
  const currentIdx = VEHICLE_PHOTO_KEYS.indexOf(current as (typeof VEHICLE_PHOTO_KEYS)[number])
  const start = currentIdx >= 0 ? currentIdx : 0
  for (let offset = 1; offset < VEHICLE_PHOTO_KEYS.length; offset++) {
    const candidate = VEHICLE_PHOTO_KEYS[(start + offset) % VEHICLE_PHOTO_KEYS.length]
    if (candidate === justValidatedAngle) continue
    if (!getSlot || !isSlotReady(getSlot(candidate))) {
      return candidate
    }
  }
  return null
}

const WEBKIT_PLAYSINLINE_ATTR = { 'webkit-playsinline': 'true' } as Record<string, string>

export function InAppCameraModal({
  open,
  initialAngle,
  sessionType,
  customTitle,
  hideGuideOverlay = false,
  guidedMode = false,
  getSlot,
  referenceUrls,
  onAcceptPhoto,
  onConfirmWarning,
  onClose,
}: InAppCameraModalProps) {
  const [activeAngle, setActiveAngle] = useState<AngleCode>(initialAngle)
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment')
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null)
  const [availableDevices, setAvailableDevices] = useState<CameraDeviceOption[]>([])
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [showGhostOverlay, setShowGhostOverlay] = useState(true)
  const [showGuideOverlay, setShowGuideOverlay] = useState(true)
  const [autoAdvance, setAutoAdvance] = useState(() => guidedMode && !isIdCardAngle(initialAngle))

  const [cameraError, setCameraError] = useState<string | null>(null)
  const [isCameraReady, setIsCameraReady] = useState(false)
  const [isTrackLive, setIsTrackLive] = useState(true)
  const [preview, setPreview] = useState<CapturedPreview | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)

  // Callback ref state ensures stream attaches strictly AFTER <video> is mounted in DOM
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const galleryInputRef = useRef<HTMLInputElement | null>(null)
  const systemCameraInputRef = useRef<HTMLInputElement | null>(null)

  const handleVideoRef = useCallback((node: HTMLVideoElement | null) => {
    videoRef.current = node
    setVideoEl(node)
  }, [])

  const stopMediaTracks = useCallback(() => {
    stopStreamTracks(streamRef.current)
    streamRef.current = null
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  // Manage camera stream lifecycle once modal & <video> element are mounted
  useEffect(() => {
    if (!open || preview || !videoEl) {
      stopMediaTracks()
      return
    }

    const abortController = new AbortController()
    let activeTrack: MediaStreamTrack | null = null

    async function startCamera(targetVideo: HTMLVideoElement) {
      setCameraError(null)
      setIsCameraReady(false)
      setIsTrackLive(true)
      setTorchOn(false)
      setTorchSupported(false)

      const hasGetUserMedia =
        typeof navigator !== 'undefined' &&
        'mediaDevices' in navigator &&
        typeof navigator.mediaDevices.getUserMedia === 'function'

      if (!hasGetUserMedia) {
        setIsTrackLive(false)
        setCameraError('Trình duyệt không hỗ trợ mở camera trực tiếp. Hãy dùng camera hệ thống hoặc chọn ảnh từ thư viện.')
        return
      }

      try {
        const result = await acquireCameraStream({
          video: targetVideo,
          facingMode,
          deviceId: selectedDeviceId,
          signal: abortController.signal,
        })

        if (abortController.signal.aborted) {
          stopStreamTracks(result.stream)
          return
        }

        streamRef.current = result.stream
        setAvailableDevices(result.devices)

        const videoTrack = result.stream.getVideoTracks()[0]
        activeTrack = videoTrack ?? null

        if (videoTrack) {
          videoTrack.onended = () => {
            if (!abortController.signal.aborted) {
              setIsTrackLive(false)
              setIsCameraReady(false)
              setCameraError('Luồng camera đã bị ngắt. Bạn có thể chuyển ngay sang camera hệ thống để chụp.')
            }
          }
        }

        if (!result.isLive || videoTrack?.readyState !== 'live' || !result.hasFrame) {
          setIsTrackLive(false)
          setIsCameraReady(false)
          setCameraError(
            'Camera không trả về hình ảnh trực tiếp (luồng video chưa sẵn sàng). Vui lòng chuyển sang camera hệ thống.',
          )
          return
        }

        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          try {
            const caps = videoTrack.getCapabilities() as TorchCapabilities
            setTorchSupported(Boolean(caps.torch))
          } catch {
            setTorchSupported(false)
          }
        } else {
          setTorchSupported(false)
        }

        setIsTrackLive(true)
        setIsCameraReady(true)
      } catch (err: unknown) {
        if (abortController.signal.aborted) return
        const domErr = err as { name?: string }
        if (domErr?.name === 'AbortError') return
        setIsTrackLive(false)
        if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
          setCameraError('Bạn đã từ chối quyền truy cập camera. Hãy cấp quyền hoặc chuyển sang camera hệ thống.')
        } else if (domErr?.name === 'NotFoundError' || domErr?.name === 'DevicesNotFoundError') {
          setCameraError('Không tìm thấy camera trên thiết bị. Bạn có thể chọn ảnh từ thư viện hoặc camera hệ thống.')
        } else {
          setCameraError('Không thể khởi động camera trực tiếp. Hãy chuyển sang camera hệ thống hoặc chọn ảnh từ thư viện.')
        }
      }
    }

    void startCamera(videoEl)

    return () => {
      abortController.abort()
      if (activeTrack) {
        activeTrack.onended = null
      }
      stopMediaTracks()
    }
  }, [open, facingMode, selectedDeviceId, preview, videoEl, stopMediaTracks])

  // Ensure tracks stop on unmount
  useEffect(() => {
    return () => {
      stopMediaTracks()
    }
  }, [stopMediaTracks])

  // Lock body scroll & handle Escape key while modal is open
  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        stopMediaTracks()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, isSubmitting, onClose, stopMediaTracks])

  const clearPreview = useCallback(() => {
    setPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev.objectUrl)
      return null
    })
  }, [])

  const handleClose = useCallback(() => {
    if (isSubmitting) return
    clearPreview()
    stopMediaTracks()
    onClose()
  }, [clearPreview, isSubmitting, onClose, stopMediaTracks])

  const handleSwitchCamera = useCallback(() => {
    if (availableDevices.length > 1) {
      const currentTrackDeviceId =
        streamRef.current?.getVideoTracks()[0]?.getSettings?.().deviceId ?? selectedDeviceId
      const currentIdx = availableDevices.findIndex((d) => d.deviceId === currentTrackDeviceId)
      const nextIdx = (currentIdx + 1) % availableDevices.length
      setSelectedDeviceId(availableDevices[nextIdx].deviceId)
    } else {
      setSelectedDeviceId(null)
      setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
    }
  }, [availableDevices, selectedDeviceId])

  const handleToggleTorch = useCallback(async () => {
    const stream = streamRef.current
    const track = stream?.getVideoTracks()[0]
    if (!track || !torchSupported) return
    const next = !torchOn
    try {
      const constraint: TorchConstraintSet = { torch: next }
      await track.applyConstraints({ advanced: [constraint] })
      setTorchOn(next)
    } catch {
      setTorchSupported(false)
      setTorchOn(false)
    }
  }, [torchOn, torchSupported])

  const handleCaptureFrame = useCallback(async () => {
    const video = videoRef.current
    const track = streamRef.current?.getVideoTracks()[0]
    if (!video || !isCameraReady || track?.readyState !== 'live' || video.videoWidth === 0 || video.videoHeight === 0) {
      setIsTrackLive(false)
      setCameraError('Luồng camera chưa sẵn sàng. Hãy thử lại hoặc dùng camera hệ thống.')
      return
    }

    setFeedback(null)
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // Mirror selfie preview if using front camera
    if (facingMode === 'user' && !selectedDeviceId) {
      ctx.translate(canvas.width, 0)
      ctx.scale(-1, 1)
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)

    // Fast (< 50ms) client-side blur & brightness pre-check
    const precheck = analyzeCanvasQuality(canvas)

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.94),
    )
    if (!blob) return

    const file = new File([blob], `${activeAngle}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    })
    const objectUrl = URL.createObjectURL(file)
    setPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev.objectUrl)
      return { file, objectUrl, precheck }
    })
  }, [activeAngle, facingMode, isCameraReady, selectedDeviceId])

  const handleGalleryPick = useCallback(async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setFeedback(null)
    const objectUrl = URL.createObjectURL(file)
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        el.onload = () => resolve(el)
        el.onerror = reject
        el.src = objectUrl
      })
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth || img.width
      canvas.height = img.naturalHeight || img.height
      const ctx = canvas.getContext('2d')
      let precheck: ClientPrecheckResult = {
        hasWarning: false,
        warnings: [],
        message: null,
        brightness: 128,
        blurScore: 100,
        durationMs: 0,
      }
      if (ctx && canvas.width > 0 && canvas.height > 0) {
        ctx.drawImage(img, 0, 0)
        precheck = analyzeCanvasQuality(canvas)
      }
      setPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.objectUrl)
        return { file, objectUrl, precheck }
      })
    } catch {
      setPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.objectUrl)
        return {
          file,
          objectUrl,
          precheck: {
            hasWarning: false,
            warnings: [],
            message: null,
            brightness: 128,
            blurScore: 100,
            durationMs: 0,
          },
        }
      })
    }
  }, [])

  const handleConfirmPreview = useCallback(async () => {
    if (!preview || isSubmitting) return

    const fileToSend = preview.file
    const currentAngle = activeAngle
    setIsSubmitting(true)
    setFeedback(null)

    try {
      const outcome = await onAcceptPhoto(currentAngle, fileToSend)

      if (!outcome || outcome.status === 'VALID') {
        clearPreview()
        if (guidedMode && autoAdvance && !isIdCardAngle(currentAngle)) {
          const nextAngle = findNextIncompleteAngle(currentAngle, getSlot, currentAngle)
          if (nextAngle) {
            const curNum = getAngleOrderNumber(currentAngle)
            const nextNum = getAngleOrderNumber(nextAngle)
            setActiveAngle(nextAngle)
            setFeedback({
              type: 'success',
              text: `Góc ${curNum ?? ''} (${ANGLE_LABELS[currentAngle]}) đạt chuẩn! Đã chuyển sang góc ${nextNum ?? ''}: ${ANGLE_LABELS[nextAngle]}.`,
            })
            setIsSubmitting(false)
            return
          }
        }
        stopMediaTracks()
        setIsSubmitting(false)
        onClose()
        return
      }

      if (outcome.status === 'CANCELLED') {
        setIsSubmitting(false)
        return
      }

      if (outcome.status === 'WARNING') {
        // Stay on this angle: staff decides between "Giữ ảnh này" and a retake
        clearPreview()
        setFeedback({
          type: 'warning',
          angle: currentAngle,
          text: outcome.message || 'AI chưa chắc chắn về ảnh này.',
        })
        setIsSubmitting(false)
        return
      }

      // INVALID or ERROR -> stay on current angle, return to live camera with feedback
      clearPreview()
      setFeedback({
        type: 'error',
        text: outcome.message || 'Ảnh chưa đạt chuẩn kiểm định. Vui lòng căn chỉnh lại và chụp lại.',
      })
      setIsSubmitting(false)
    } catch {
      clearPreview()
      setFeedback({
        type: 'error',
        text: 'Có lỗi xảy ra khi thẩm định ảnh. Vui lòng thử chụp lại.',
      })
      setIsSubmitting(false)
    }
  }, [
    activeAngle,
    autoAdvance,
    clearPreview,
    getSlot,
    guidedMode,
    isSubmitting,
    onAcceptPhoto,
    onClose,
    preview,
    stopMediaTracks,
  ])

  /** "Giữ ảnh này" in the warning banner: confirm the slot, then move on like an accepted photo. */
  function handleKeepWarnedPhoto(angle: AngleCode) {
    onConfirmWarning?.(angle)
    if (guidedMode && autoAdvance && !isIdCardAngle(angle)) {
      const nextAngle = findNextIncompleteAngle(angle, getSlot, angle)
      if (nextAngle) {
        setActiveAngle(nextAngle)
        setFeedback({
          type: 'success',
          text: `Đã giữ ảnh góc ${getAngleOrderNumber(angle) ?? ''} (${ANGLE_LABELS[angle]}). Chuyển sang góc ${
            getAngleOrderNumber(nextAngle) ?? ''
          }: ${ANGLE_LABELS[nextAngle]}.`,
        })
        return
      }
    }
    setFeedback(null)
    stopMediaTracks()
    onClose()
  }

  if (!open || typeof document === 'undefined') return null

  const isDoc = isIdCardAngle(activeAngle)
  const angleNum = hideGuideOverlay ? null : getAngleOrderNumber(activeAngle)
  const angleLabel = customTitle ?? ANGLE_LABELS[activeAngle]
  const demoSvgUrl = hideGuideOverlay ? undefined : DEMO_ANGLE_IMAGES[activeAngle]
  const ghostUrl = !hideGuideOverlay && sessionType === 'CHECK_OUT' ? referenceUrls?.[activeAngle] : undefined
  const showFallbackWarning = Boolean(cameraError) || !isTrackLive

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Camera chụp ${angleLabel}`}
      {...outsideLayerProps}
      className="pointer-events-auto fixed inset-0 z-[9999] flex h-[100dvh] w-full flex-col bg-black/90 text-white select-none"
    >
      {/* Hidden gallery input */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={handleGalleryPick}
      />
      {/* Hidden native system camera fallback input */}
      <input
        ref={systemCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={handleGalleryPick}
      />

      {/* Top Bar */}
      <div className="relative z-20 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 via-black/50 to-transparent px-3 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            aria-label="Đóng camera"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition hover:bg-white/25 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {angleNum !== null && (
                <span className="inline-flex h-5 items-center rounded bg-brand-600 px-1.5 text-[11px] font-bold text-white">
                  Góc {angleNum}/8
                </span>
              )}
              <h2 className="truncate text-sm font-bold sm:text-base">{angleLabel}</h2>
            </div>
            <p className="truncate text-[11px] text-slate-300">
              {hideGuideOverlay
                ? 'Chụp ảnh rõ nét, đủ sáng'
                : isDoc
                  ? 'Chụp giấy tờ tùy thân nằm ngang'
                  : sessionType === 'CHECK_OUT'
                    ? 'Căn trùng góc với bóng mờ lúc giao xe'
                    : 'Căn thân xe nằm gọn trong đường viền hướng dẫn'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {/* Ghost overlay toggle (Check-out) */}
          {!isDoc && !hideGuideOverlay && sessionType === 'CHECK_OUT' && ghostUrl && !preview && (
            <button
              type="button"
              onClick={() => setShowGhostOverlay((v) => !v)}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold backdrop-blur-md transition',
                showGhostOverlay
                  ? 'bg-brand-600/90 text-white ring-1 ring-white/30'
                  : 'bg-white/15 text-slate-200 hover:bg-white/25',
              )}
            >
              {showGhostOverlay ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">Bóng mờ đối chứng</span>
              <span className="sm:hidden">Bóng mờ</span>
            </button>
          )}

          {/* SVG guide toggle (Check-in) */}
          {!isDoc && !hideGuideOverlay && sessionType === 'CHECK_IN' && demoSvgUrl && !preview && (
            <button
              type="button"
              onClick={() => setShowGuideOverlay((v) => !v)}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold backdrop-blur-md transition',
                showGuideOverlay
                  ? 'bg-brand-600/90 text-white ring-1 ring-white/30'
                  : 'bg-white/15 text-slate-200 hover:bg-white/25',
              )}
            >
              {showGuideOverlay ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">Khung hướng dẫn</span>
              <span className="sm:hidden">Khung</span>
            </button>
          )}

          {/* Torch button */}
          {torchSupported && !preview && (
            <button
              type="button"
              onClick={handleToggleTorch}
              aria-label={torchOn ? 'Tắt đèn flash' : 'Bật đèn flash'}
              className={cn(
                'flex h-9 w-9 items-center justify-center rounded-full backdrop-blur-md transition',
                torchOn ? 'bg-amber-400 text-slate-950' : 'bg-white/15 text-white hover:bg-white/25',
              )}
            >
              {torchOn ? <Flashlight className="h-4 w-4" /> : <FlashlightOff className="h-4 w-4" />}
            </button>
          )}
        </div>
      </div>

      {/* Guided Auto-Advance Strip (8 vehicle angles) */}
      {guidedMode && !isDoc && !hideGuideOverlay && (
        <div className="relative z-20 flex items-center justify-between gap-3 border-y border-white/10 bg-black/55 px-4 py-2 text-xs backdrop-blur-md">
          <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-100">
            <input
              type="checkbox"
              checked={autoAdvance}
              onChange={(e) => setAutoAdvance(e.target.checked)}
              disabled={isSubmitting}
              className="h-4 w-4 rounded border-white/40 accent-brand-500"
            />
            <span>Tự động chuyển góc tiếp theo</span>
          </label>

          {/* Mini 8-angle progress dots */}
          <div className="flex items-center gap-1">
            {VEHICLE_PHOTO_KEYS.map((key, idx) => {
              const ready = getSlot ? isSlotReady(getSlot(key)) : false
              const isCurrent = key === activeAngle
              return (
                <button
                  key={key}
                  type="button"
                  disabled={isSubmitting || Boolean(preview)}
                  onClick={() => {
                    setActiveAngle(key)
                    setFeedback(null)
                  }}
                  title={`Góc ${idx + 1}: ${ANGLE_LABELS[key]}`}
                  className={cn(
                    'flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold transition',
                    isCurrent
                      ? 'bg-brand-500 text-white ring-2 ring-white'
                      : ready
                        ? 'bg-emerald-500/90 text-white'
                        : 'bg-white/15 text-slate-300 hover:bg-white/25',
                  )}
                >
                  {ready && !isCurrent ? <Check className="h-3 w-3" strokeWidth={3} /> : idx + 1}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Main Viewfinder / Preview Area */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-black">
        {preview ? (
          <img
            src={preview.objectUrl}
            alt={`Xem trước ${angleLabel}`}
            className="h-full w-full object-contain"
          />
        ) : showFallbackWarning ? (
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-400/30">
              <AlertTriangle className="h-8 w-8" />
            </div>
            <div className="space-y-1.5">
              <p className="text-base font-semibold text-white">Camera trực tiếp chưa sẵn sàng</p>
              <p className="text-sm leading-relaxed text-slate-300">
                {cameraError || 'Luồng camera không hoạt động. Hãy chuyển sang camera hệ thống để chụp.'}
              </p>
            </div>
            <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={() => systemCameraInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-lg transition hover:bg-brand-500"
              >
                <Camera className="h-4 w-4" />
                Mở camera hệ thống
              </button>
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/20"
              >
                <ImagePlus className="h-4 w-4" />
                Chọn từ thư viện
              </button>
            </div>
          </div>
        ) : (
          <>
            <video
              ref={handleVideoRef}
              autoPlay
              playsInline
              muted
              {...WEBKIT_PLAYSINLINE_ATTR}
              className={cn(
                'h-full w-full object-cover',
                facingMode === 'user' && !selectedDeviceId && '-scale-x-100',
              )}
            />

            {!isCameraReady && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/75">
                <Loader2 className="h-8 w-8 animate-spin text-brand-400" />
                <span className="text-xs font-medium text-slate-200">Đang khởi động camera…</span>
              </div>
            )}

            {/* SMART OVERLAYS */}
            {isCameraReady && isDoc && !hideGuideOverlay && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6">
                <div
                  className="relative w-full max-w-[440px] aspect-[85.6/54] rounded-2xl border-2 border-white/95"
                  style={{ boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.58)' }}
                >
                  {/* Corner accents */}
                  <span className="absolute -left-0.5 -top-0.5 h-6 w-6 rounded-tl-2xl border-l-4 border-t-4 border-brand-400" />
                  <span className="absolute -right-0.5 -top-0.5 h-6 w-6 rounded-tr-2xl border-r-4 border-t-4 border-brand-400" />
                  <span className="absolute -bottom-0.5 -left-0.5 h-6 w-6 rounded-bl-2xl border-b-4 border-l-4 border-brand-400" />
                  <span className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-br-2xl border-b-4 border-r-4 border-brand-400" />
                </div>
                <p className="relative z-10 mt-5 rounded-full bg-black/70 px-4 py-1.5 text-center text-xs font-medium text-white backdrop-blur-sm">
                  Đặt thẻ CCCD nằm ngang gọn trong khung, tránh lóa sáng
                </p>
              </div>
            )}

            {/* Check-in Vehicle SVG Guide Overlay */}
            {isCameraReady && !isDoc && !hideGuideOverlay && sessionType === 'CHECK_IN' && demoSvgUrl && showGuideOverlay && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 sm:p-10">
                <div className="relative flex h-full max-h-[72%] w-full max-w-[82%] items-center justify-center rounded-2xl border border-dashed border-white/40">
                  <img
                    src={demoSvgUrl}
                    alt={`Hướng dẫn góc ${angleLabel}`}
                    className="max-h-full max-w-full object-contain opacity-45 drop-shadow-[0_0_6px_rgba(0,0,0,0.9)]"
                  />
                  <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/65 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
                    Căn xe vừa khung trung cảnh ({angleLabel})
                  </span>
                </div>
              </div>
            )}

            {/* Check-out Ghost Reference Overlay (opacity 0.25) */}
            {isCameraReady && !isDoc && !hideGuideOverlay && sessionType === 'CHECK_OUT' && ghostUrl && showGhostOverlay && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <img
                  src={ghostUrl}
                  alt={`Bóng mờ đối chứng ${angleLabel}`}
                  className="h-full w-full object-cover opacity-25"
                />
                <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/65 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
                  Bóng mờ đối chứng đang bật (độ lệch cho phép &lt; 20%)
                </span>
              </div>
            )}
          </>
        )}

        {/* Submitting / Validating overlay bar */}
        {isSubmitting && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-slate-950/75 px-6 text-center backdrop-blur-sm">
            <div className="flex items-center gap-2.5 rounded-full bg-brand-600/95 px-5 py-2.5 text-sm font-semibold text-white shadow-xl">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>
                {angleNum !== null
                  ? `Đang thẩm định góc ${angleNum} (${angleLabel})…`
                  : `Đang xử lý ảnh ${angleLabel}…`}
              </span>
            </div>
            <p className="text-xs text-slate-300">Đang đóng dấu xác thực, nén ảnh và kiểm tra chuẩn AI…</p>
          </div>
        )}

        {/* Client-side Pre-check Yellow Warning on Preview */}
        {preview && preview.precheck.hasWarning && !isSubmitting && (
          <div className="absolute bottom-3 left-3 right-3 z-20 mx-auto max-w-lg rounded-xl border border-amber-400/70 bg-amber-950/90 px-4 py-3 text-amber-100 shadow-lg backdrop-blur-md">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div className="space-y-0.5 text-xs">
                <p className="font-semibold text-amber-200">
                  {preview.precheck.message ||
                    'Ảnh có dấu hiệu mờ hoặc thiếu sáng, nên chụp lại để tránh bị AI từ chối.'}
                </p>
                <p className="text-[11px] text-amber-300/80">
                  Độ sáng: {preview.precheck.brightness} · Độ nét: {preview.precheck.blurScore} (bạn vẫn có thể tiếp tục gửi nếu muốn)
                </p>
              </div>
            </div>
          </div>
        )}

        {/* AI / Validation Feedback Banner */}
        {feedback && !preview && !isSubmitting && (
          <div
            className={cn(
              'absolute left-3 right-3 top-3 z-20 mx-auto flex max-w-lg items-start gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-lg backdrop-blur-md',
              feedback.type === 'error'
                ? 'border-red-400/70 bg-red-950/90 text-red-100'
                : feedback.type === 'warning'
                  ? 'border-amber-400/70 bg-amber-950/90 text-amber-100'
                  : 'border-emerald-400/70 bg-emerald-950/90 text-emerald-100',
            )}
          >
            {feedback.type === 'error' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            ) : feedback.type === 'warning' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            )}
            {feedback.type === 'warning' ? (
              <div className="flex-1 space-y-2">
                <p className="leading-snug">
                  <span className="font-semibold">AI cảnh báo:</span> {feedback.text}
                </p>
                {onConfirmWarning && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleKeepWarnedPhoto(feedback.angle)}
                      className="rounded-md bg-amber-500 px-2.5 py-1 font-semibold text-white hover:bg-amber-600"
                    >
                      Giữ ảnh này
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeedback(null)}
                      className="rounded-md border border-amber-300/60 px-2.5 py-1 font-semibold text-amber-100 hover:bg-amber-900/60"
                    >
                      Chụp lại
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="flex-1 leading-snug">{feedback.text}</p>
            )}
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Ẩn thông báo"
              className="rounded p-0.5 opacity-75 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Bottom Controls Bar */}
      <div className="relative z-20 shrink-0 bg-slate-950/95 px-4 pt-4 pb-[env(safe-area-inset-bottom,16px)] sm:px-8">
        {preview ? (
          <div className="mx-auto flex max-w-md items-center justify-center gap-3">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={clearPreview}
              className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              Chụp lại
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleConfirmPreview}
              className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white shadow-lg transition hover:bg-brand-500 disabled:opacity-50"
            >
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              Sử dụng ảnh này
            </button>
          </div>
        ) : (
          <div className="mx-auto flex max-w-md items-center justify-between">
            {/* Gallery Button */}
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => galleryInputRef.current?.click()}
              className="flex flex-col items-center gap-1 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15">
                <ImagePlus className="h-5 w-5" />
              </span>
              <span>Thư viện</span>
            </button>

            {/* Big Shutter Button */}
            <button
              type="button"
              disabled={!isCameraReady || showFallbackWarning || isSubmitting}
              onClick={handleCaptureFrame}
              aria-label={`Chụp ${angleLabel}`}
              className="group relative flex h-[74px] w-[74px] items-center justify-center rounded-full border-4 border-white bg-white/20 p-1.5 shadow-xl transition active:scale-95 disabled:opacity-40"
            >
              <span className="h-full w-full rounded-full bg-white transition group-hover:bg-slate-100" />
            </button>

            {/* Flip / Switch Camera Button */}
            <button
              type="button"
              disabled={showFallbackWarning || isSubmitting}
              onClick={handleSwitchCamera}
              className="flex flex-col items-center gap-1 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15">
                <RefreshCw className="h-5 w-5" />
              </span>
              <span>Đổi cam</span>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
