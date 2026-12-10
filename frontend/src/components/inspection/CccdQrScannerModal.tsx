import { AlertTriangle, Camera, Image as ImageIcon, Loader2, QrCode, RefreshCw, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { createPortal } from 'react-dom'
import { outsideLayerProps } from '@/lib/dialogLayers'
import { acquireCameraStream, stopStreamTracks, type CameraDeviceOption } from '@/utils/cameraStream'
import type { ParsedCccdInfo } from '@/utils/cccdQrParser'
import { decodeCccdQrFromFile, decodeHighDensityCccdQr } from '@/utils/cccdValidator'

async function captureVideoFrameAsFile(video: HTMLVideoElement | null): Promise<File | null> {
  if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.94),
    )
    if (!blob) return null
    return new File([blob], 'CCCD_FRONT.jpg', {
      type: 'image/jpeg',
      lastModified: Date.now(),
    })
  } catch {
    return null
  }
}

export interface CccdQrScannerModalProps {
  open: boolean
  onDecoded: (info: ParsedCccdInfo, frontImageFile: File | null) => void
  /** Alias callback invoked alongside `onDecoded` when a QR code is successfully parsed. */
  onScanSuccess?: (info: ParsedCccdInfo, frontImageFile: File | null) => void
  onClose: () => void
}

const WEBKIT_PLAYSINLINE_ATTR = { 'webkit-playsinline': 'true' } as Record<string, string>
const SCAN_INTERVAL_MS = 120

export function CccdQrScannerModal({
  open,
  onDecoded,
  onScanSuccess,
  onClose,
}: CccdQrScannerModalProps) {
  const [statusText, setStatusText] = useState('Đang khởi động camera quét QR…')
  const [errorText, setErrorText] = useState<string | null>(null)
  const [isReady, setIsReady] = useState(false)
  const [isTrackLive, setIsTrackLive] = useState(true)
  const [isDecodingFile, setIsDecodingFile] = useState(false)
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment')
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null)
  const [availableDevices, setAvailableDevices] = useState<CameraDeviceOption[]>([])

  // Callback ref ensures MediaStream attaches strictly AFTER <video> is mounted in DOM
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const galleryInputRef = useRef<HTMLInputElement | null>(null)
  const systemCameraInputRef = useRef<HTMLInputElement | null>(null)
  const hasDecodedRef = useRef(false)

  const handleVideoRef = useCallback((node: HTMLVideoElement | null) => {
    videoRef.current = node
    setVideoEl(node)
  }, [])

  const stopHardware = useCallback(() => {
    stopStreamTracks(streamRef.current)
    streamRef.current = null
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  const handleClose = useCallback(() => {
    stopHardware()
    onClose()
  }, [onClose, stopHardware])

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

  const handleDecodedFromVideo = useCallback(
    async (parsed: ParsedCccdInfo) => {
      if (hasDecodedRef.current) return
      hasDecodedRef.current = true

      // Snapshot current video frame into CCCD_FRONT BEFORE releasing MediaStream
      const frontFile = await captureVideoFrameAsFile(videoRef.current)
      stopHardware()
      onScanSuccess?.(parsed, frontFile)
      onDecoded(parsed, frontFile)
    },
    [onDecoded, onScanSuccess, stopHardware],
  )

  const handlePickImageForQr = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return

      setErrorText(null)
      setIsDecodingFile(true)
      try {
        const parsed = await Promise.race([
          decodeCccdQrFromFile(file),
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 6000)),
        ])
        if (!parsed) {
          console.error('[CccdQrScannerModal] No valid CCCD QR found in selected file:', file.name)
          setErrorText(
            'Không tìm thấy mã QR rõ nét trong ảnh này — vui lòng chọn ảnh rõ hơn hoặc nhập tay họ tên',
          )
          return
        }
        hasDecodedRef.current = true
        stopHardware()
        onScanSuccess?.(parsed, file)
        onDecoded(parsed, file)
      } catch (err) {
        console.error('[CccdQrScannerModal] Failed to decode QR from image file:', err)
        setErrorText(
          'Không tìm thấy mã QR rõ nét trong ảnh này — vui lòng chọn ảnh rõ hơn hoặc nhập tay họ tên',
        )
      } finally {
        setIsDecodingFile(false)
      }
    },
    [onDecoded, onScanSuccess, stopHardware],
  )

  useEffect(() => {
    if (!open || !videoEl) return

    const abortController = new AbortController()
    let rafId = 0
    let activeTrack: MediaStreamTrack | null = null
    hasDecodedRef.current = false

    // Reusable hidden canvas for live high-density QR decoding (Tier 1 BarcodeDetector + Tier 2 enhanced jsQR)
    const frameCanvas = document.createElement('canvas')
    const frameCtx = frameCanvas.getContext('2d', { willReadFrequently: true })

    async function startScanner(targetVideo: HTMLVideoElement) {
      setErrorText(null)
      setStatusText('Đang khởi động camera quét QR…')
      setIsReady(false)
      setIsTrackLive(true)

      const hasGetUserMedia =
        typeof navigator !== 'undefined' &&
        'mediaDevices' in navigator &&
        typeof navigator.mediaDevices.getUserMedia === 'function'

      if (!hasGetUserMedia) {
        setIsTrackLive(false)
        setErrorText(
          'Trình duyệt không hỗ trợ mở camera trực tiếp. Hãy dùng camera hệ thống hoặc chọn ảnh CCCD từ thư viện.',
        )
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

        const track = result.stream.getVideoTracks()[0]
        activeTrack = track ?? null

        if (track) {
          track.onended = () => {
            if (!abortController.signal.aborted && !hasDecodedRef.current) {
              setIsTrackLive(false)
              setIsReady(false)
              setErrorText(
                'Luồng camera đã bị ngắt. Bạn có thể chụp bằng camera hệ thống hoặc chọn ảnh CCCD từ thư viện.',
              )
            }
          }
        }

        if (!result.isLive || track?.readyState !== 'live' || !result.hasFrame) {
          setIsTrackLive(false)
          setIsReady(false)
          setErrorText(
            'Camera không trả về hình ảnh trực tiếp. Vui lòng chuyển sang camera hệ thống hoặc chọn ảnh CCCD từ thư viện.',
          )
          return
        }

        setIsTrackLive(true)
        setIsReady(true)
        setStatusText('Đặt mặt trước thẻ CCCD gọn trong khung để quét QR & tự chụp')

        let lastScanTime = 0
        let isDecodingFrame = false

        const scanFrame = (now: number) => {
          if (abortController.signal.aborted || hasDecodedRef.current) return

          if (
            !isDecodingFrame &&
            now - lastScanTime >= SCAN_INTERVAL_MS &&
            targetVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
            targetVideo.videoWidth > 0 &&
            targetVideo.videoHeight > 0 &&
            frameCtx
          ) {
            lastScanTime = now
            isDecodingFrame = true
            const vw = targetVideo.videoWidth
            const vh = targetVideo.videoHeight
            if (frameCanvas.width !== vw || frameCanvas.height !== vh) {
              frameCanvas.width = vw
              frameCanvas.height = vh
            }
            frameCtx.drawImage(targetVideo, 0, 0, vw, vh)

            void decodeHighDensityCccdQr(frameCanvas)
              .then((parsed) => {
                if (abortController.signal.aborted || hasDecodedRef.current) return
                if (parsed) {
                  void handleDecodedFromVideo(parsed)
                }
              })
              .finally(() => {
                isDecodingFrame = false
              })
          }

          rafId = window.requestAnimationFrame(scanFrame)
        }

        rafId = window.requestAnimationFrame(scanFrame)
      } catch (err: unknown) {
        if (abortController.signal.aborted) return
        const domErr = err as { name?: string }
        if (domErr?.name === 'AbortError') return
        setIsTrackLive(false)
        if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
          setErrorText(
            'Bạn đã từ chối quyền camera. Vui lòng cấp quyền hoặc chọn ảnh CCCD từ thư viện.',
          )
        } else {
          setErrorText(
            'Không thể mở camera trực tiếp để quét QR. Hãy dùng camera hệ thống hoặc chọn ảnh CCCD từ thư viện.',
          )
        }
      }
    }

    void startScanner(videoEl)

    return () => {
      abortController.abort()
      if (rafId) window.cancelAnimationFrame(rafId)
      if (activeTrack) {
        activeTrack.onended = null
      }
      stopHardware()
    }
  }, [open, videoEl, facingMode, selectedDeviceId, handleDecodedFromVideo, stopHardware])

  // Escape key & scroll lock
  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDecodingFile) handleClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, isDecodingFile, handleClose])

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quét QR và chụp mặt trước CCCD"
      {...outsideLayerProps}
      className="pointer-events-auto fixed inset-0 z-[9999] flex h-[100dvh] w-full flex-col items-center justify-center bg-black/90 p-0 backdrop-blur-sm sm:p-4"
      onClick={() => {
        if (!isDecodingFile) handleClose()
      }}
    >
      <div
        className="relative flex h-full w-full flex-col overflow-hidden bg-slate-950 text-white shadow-2xl ring-1 ring-white/15 sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:max-w-md sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Hidden inputs live INSIDE the stopPropagation container so .click() never bubbles to backdrop onClick */}
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*,.jfif"
          hidden
          onClick={(e) => e.stopPropagation()}
          onChange={handlePickImageForQr}
        />
        <input
          ref={systemCameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onClick={(e) => e.stopPropagation()}
          onChange={handlePickImageForQr}
        />
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600/20 text-brand-400">
              <QrCode className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-white">Quét QR / Chụp chip CCCD</h3>
              <p className="text-[11px] text-slate-400">Tự động điền họ tên &amp; lưu ảnh mặt trước CCCD</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {isReady && isTrackLive && (
              <button
                type="button"
                onClick={handleSwitchCamera}
                aria-label="Đổi camera"
                title="Đổi camera"
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              aria-label="Đóng quét QR"
              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scanner Viewport */}
        <div className="relative flex-1 w-full overflow-hidden bg-black sm:flex-none sm:aspect-[4/3]">
          <video
            ref={handleVideoRef}
            autoPlay
            playsInline
            muted
            {...WEBKIT_PLAYSINLINE_ATTR}
            className="h-full w-full object-cover"
          />

          {/* CCCD 85.6:54 framing overlay so the auto-captured front photo is cleanly framed */}
          {isReady && isTrackLive && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div
                className="relative w-full max-w-[340px] aspect-[85.6/54] rounded-xl border-2 border-brand-400"
                style={{ boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.5)' }}
              >
                <span className="absolute -left-0.5 -top-0.5 h-5 w-5 rounded-tl-xl border-l-4 border-t-4 border-white" />
                <span className="absolute -right-0.5 -top-0.5 h-5 w-5 rounded-tr-xl border-r-4 border-t-4 border-white" />
                <span className="absolute -bottom-0.5 -left-0.5 h-5 w-5 rounded-bl-xl border-b-4 border-l-4 border-white" />
                <span className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-br-xl border-b-4 border-r-4 border-white" />
                {/* Indicator at top-right corner where Vietnam CCCD QR code sits */}
                <span className="absolute right-2.5 top-2.5 h-10 w-10 rounded-md border border-dashed border-amber-300/90 bg-amber-400/10" />
              </div>
            </div>
          )}

          {!isReady && isTrackLive && !errorText && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80">
              <Loader2 className="h-7 w-7 animate-spin text-brand-400" />
              <p className="text-xs text-slate-300">{statusText}</p>
            </div>
          )}

          {!isTrackLive && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/90 px-5 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <p className="text-xs leading-relaxed text-slate-200">
                {errorText || 'Camera trực tiếp không khả dụng. Hãy mở camera hệ thống hoặc chọn ảnh CCCD từ thư viện.'}
              </p>
              <button
                type="button"
                onClick={() => systemCameraInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow transition hover:bg-brand-500"
              >
                <Camera className="h-3.5 w-3.5" />
                Mở camera hệ thống
              </button>
            </div>
          )}

          {isDecodingFile && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-slate-950/85">
              <Loader2 className="h-7 w-7 animate-spin text-brand-400" />
              <p className="text-xs font-medium text-slate-200">Đang quét mã QR từ ảnh…</p>
            </div>
          )}

          {errorText && isTrackLive && (
            <div className="absolute inset-x-3 bottom-3 z-10 flex items-start gap-2 rounded-xl border border-amber-400/60 bg-amber-950/95 px-3.5 py-2.5 text-xs text-amber-100 shadow-lg">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <p className="leading-snug">{errorText}</p>
            </div>
          )}
        </div>

        {/* Footer with Gallery QR button */}
        <div className="flex shrink-0 flex-col gap-2.5 bg-slate-900/95 px-4 pt-3 pb-[env(safe-area-inset-bottom,16px)] text-xs text-slate-300">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Camera className="h-3.5 w-3.5 shrink-0 text-brand-400" />
              <span className="truncate">{isReady ? statusText : 'Chờ camera hoặc chọn ảnh có sẵn'}</span>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isDecodingFile}
              onClick={() => galleryInputRef.current?.click()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20 disabled:opacity-50"
            >
              <ImageIcon className="h-3.5 w-3.5 text-brand-300" />
              Chọn ảnh CCCD từ thư viện
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="shrink-0 rounded-xl bg-white/10 px-3.5 py-2.5 font-semibold text-slate-200 transition hover:bg-white/20"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
