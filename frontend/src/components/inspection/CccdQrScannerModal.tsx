import { AlertTriangle, Camera, Loader2, QrCode, X } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { parseCccdQrPayload, type ParsedCccdInfo } from '@/utils/cccdQrParser'

interface NativeBarcodeResult {
  rawValue?: string
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<NativeBarcodeResult[]>
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector
  getSupportedFormats?: () => Promise<string[]>
}

function getNativeBarcodeDetector(): NativeBarcodeDetectorConstructor | null {
  if (typeof window === 'undefined') return null
  const ctor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorConstructor }).BarcodeDetector
  return typeof ctor === 'function' ? ctor : null
}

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
  onClose: () => void
}

export function CccdQrScannerModal({ open, onDecoded, onClose }: CccdQrScannerModalProps) {
  const containerId = `cccd-qr-reader-${useId().replace(/:/g, '')}`
  const [statusText, setStatusText] = useState('Đang khởi động camera quét QR…')
  const [errorText, setErrorText] = useState<string | null>(null)
  const [usingNative, setUsingNative] = useState<boolean | null>(null)
  const [isReady, setIsReady] = useState(false)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const html5QrRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null)
  const hasDecodedRef = useRef(false)

  const stopHardware = useCallback(async () => {
    const stream = streamRef.current
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop()
        } catch {
          // Ignore track stop errors
        }
      })
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }

    const qrInstance = html5QrRef.current
    if (qrInstance) {
      html5QrRef.current = null
      try {
        await qrInstance.stop()
      } catch {
        // Already stopped
      }
      try {
        qrInstance.clear()
      } catch {
        // Ignore clear errors
      }
    }
  }, [])

  const handleClose = useCallback(() => {
    void stopHardware()
    onClose()
  }, [onClose, stopHardware])

  const handleRawPayload = useCallback(
    async (rawValue: string) => {
      if (hasDecodedRef.current) return
      const parsed = parseCccdQrPayload(rawValue)
      if (!parsed) {
        setErrorText('Mã QR không đúng định dạng CCCD gắn chip Việt Nam. Vui lòng đưa mặt trước thẻ CCCD vào khung.')
        return
      }
      hasDecodedRef.current = true

      // Snapshot current video frame (native videoRef or html5-qrcode inner <video>) BEFORE stopping stream
      const activeVideo =
        videoRef.current ??
        (document.querySelector(`#${containerId} video`) as HTMLVideoElement | null)
      const frontFile = await captureVideoFrameAsFile(activeVideo)

      // Release MediaStream tracks immediately after capturing the frame
      await stopHardware()
      onDecoded(parsed, frontFile)
    },
    [containerId, onDecoded, stopHardware],
  )

  useEffect(() => {
    if (!open) return

    let cancelled = false
    let scanTimer: number | undefined
    hasDecodedRef.current = false

    async function startScanner() {
      setErrorText(null)
      setStatusText('Đang khởi động camera quét QR…')
      setIsReady(false)

      // 1. Prefer native BarcodeDetector API when available and supports qr_code
      const NativeDetector = getNativeBarcodeDetector()
      const hasGetUserMedia =
        typeof navigator !== 'undefined' &&
        'mediaDevices' in navigator &&
        typeof navigator.mediaDevices.getUserMedia === 'function'

      let canUseNative = false
      if (NativeDetector && hasGetUserMedia) {
        try {
          if (typeof NativeDetector.getSupportedFormats === 'function') {
            const formats = await NativeDetector.getSupportedFormats()
            canUseNative = formats.includes('qr_code')
          } else {
            canUseNative = true
          }
        } catch {
          canUseNative = false
        }
      }

      if (cancelled) return

      if (canUseNative && NativeDetector) {
        setUsingNative(true)
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            audio: false,
          })

          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop())
            return
          }

          streamRef.current = stream
          const video = videoRef.current
          if (!video) return
          video.srcObject = stream
          await video.play().catch(() => {})

          if (cancelled) return
          setIsReady(true)
          setStatusText('Đặt mặt trước thẻ CCCD gọn trong khung để quét QR & tự chụp')

          const detector = new NativeDetector({ formats: ['qr_code'] })
          const scanLoop = async () => {
            if (cancelled || hasDecodedRef.current) return
            if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
              try {
                const barcodes = await detector.detect(video)
                for (const code of barcodes) {
                  if (code.rawValue) {
                    await handleRawPayload(code.rawValue)
                    if (hasDecodedRef.current) return
                  }
                }
              } catch {
                // Ignore transient frame decode errors
              }
            }
            if (!cancelled && !hasDecodedRef.current) {
              scanTimer = window.setTimeout(scanLoop, 180)
            }
          }
          scanTimer = window.setTimeout(scanLoop, 250)
          return
        } catch (err: unknown) {
          if (cancelled) return
          const domErr = err as { name?: string }
          if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
            setErrorText('Bạn đã từ chối quyền camera. Vui lòng cấp quyền camera để quét mã QR CCCD.')
            return
          }
          // Otherwise fall through to html5-qrcode
        }
      }

      // 2. Fallback to html5-qrcode
      setUsingNative(false)
      try {
        const { Html5Qrcode } = await import('html5-qrcode')
        if (cancelled) return

        await new Promise((r) => window.setTimeout(r, 50))
        if (cancelled) return

        const qr = new Html5Qrcode(containerId, { verbose: false })
        html5QrRef.current = qr

        await qr.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 260, height: 180 },
          },
          (decodedText) => {
            void handleRawPayload(decodedText)
          },
          () => {
            // Ignore per-frame "not found" errors
          },
        )

        if (!cancelled) {
          setIsReady(true)
          setStatusText('Đặt mặt trước thẻ CCCD gọn trong khung để quét QR & tự chụp')
        }
      } catch (err: unknown) {
        if (cancelled) return
        const msg = err instanceof Error ? err.message : String(err)
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
          setErrorText('Bạn đã từ chối quyền camera. Vui lòng cấp quyền camera để quét mã QR CCCD.')
        } else {
          setErrorText('Không thể mở camera để quét mã QR trên thiết bị này.')
        }
      }
    }

    void startScanner()

    return () => {
      cancelled = true
      if (scanTimer !== undefined) window.clearTimeout(scanTimer)
      void stopHardware()
    }
  }, [open, containerId, handleRawPayload, stopHardware])

  // Escape key & scroll lock
  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, handleClose])

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quét QR và chụp mặt trước CCCD"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={handleClose}
    >
      <div
        className="relative flex w-full max-w-md flex-col overflow-hidden rounded-2xl bg-slate-950 text-white shadow-2xl ring-1 ring-white/15"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600/20 text-brand-400">
              <QrCode className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-white">Quét QR / Chụp chip CCCD</h3>
              <p className="text-[11px] text-slate-400">Tự động điền họ tên &amp; lưu ảnh mặt trước CCCD</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Đóng quét QR"
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scanner Viewport */}
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-black">
          {usingNative !== false && (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover"
            />
          )}

          {usingNative === false && (
            <div id={containerId} className="h-full w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover" />
          )}

          {/* CCCD 85.6:54 framing overlay for native mode so the auto-captured front photo is cleanly framed */}
          {usingNative === true && isReady && !errorText && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div
                className="relative w-full max-w-[340px] aspect-[85.6/54] rounded-xl border-2 border-brand-400"
                style={{ boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.5)' }}
              >
                <span className="absolute -left-0.5 -top-0.5 h-5 w-5 rounded-tl-xl border-l-4 border-t-4 border-white" />
                <span className="absolute -right-0.5 -top-0.5 h-5 w-5 rounded-tr-xl border-r-4 border-t-4 border-white" />
                <span className="absolute -bottom-0.5 -left-0.5 h-5 w-5 rounded-bl-xl border-b-4 border-l-4 border-white" />
                <span className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-br-xl border-b-4 border-r-4 border-white" />
                {/* Subtle indicator at top-right corner where Vietnam CCCD QR code sits */}
                <span className="absolute right-2.5 top-2.5 h-10 w-10 rounded-md border border-dashed border-amber-300/90 bg-amber-400/10" />
              </div>
            </div>
          )}

          {!isReady && !errorText && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80">
              <Loader2 className="h-7 w-7 animate-spin text-brand-400" />
              <p className="text-xs text-slate-300">{statusText}</p>
            </div>
          )}

          {errorText && (
            <div className="absolute inset-x-3 bottom-3 z-10 flex items-start gap-2 rounded-xl border border-amber-400/60 bg-amber-950/95 px-3.5 py-2.5 text-xs text-amber-100 shadow-lg">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <p className="leading-snug">{errorText}</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 bg-slate-900/90 px-4 py-3 text-xs text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <Camera className="h-3.5 w-3.5 shrink-0 text-brand-400" />
            <span>{isReady ? statusText : 'Chờ cấp quyền camera…'}</span>
          </span>
          <button
            type="button"
            onClick={handleClose}
            className="shrink-0 rounded-lg bg-white/10 px-3 py-1.5 font-semibold text-white transition hover:bg-white/20"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  )
}
