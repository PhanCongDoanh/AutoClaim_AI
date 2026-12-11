import { Camera, Check, Eye, Info, Loader2, RotateCcw, ShieldCheck, TriangleAlert, X } from 'lucide-react'
import { useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { AngleDiagram } from '@/components/inspection/AngleDiagram'
import { ImageSourceActionMenu } from '@/components/inspection/ImageSourceActionMenu'
import { Button } from '@/components/ui/button'
import type { PhotoSlot } from '@/hooks/usePhotoCapture'
import { cn } from '@/lib/utils'
import type { AngleCode } from '@/types'

interface PhotoCaptureBoxProps {
  label: string
  slot: PhotoSlot
  onSelect: (file: File) => void
  /** Vehicle angle of this box; without a reference photo the guide shows this angle on the diagram. */
  angleKey?: AngleCode
  /** "Giữ ảnh này": staff keeps a photo the AI warned about (`WARNING` → `CONFIRMED`). */
  onConfirm?: () => void
  /**
   * `document`: label row + ID-card shaped frame + retake link (CCCD).
   * `angle`: numbered card with label and capture time in the footer (vehicle angles).
   */
  variant?: 'document' | 'angle'
  /** 1-based angle number shown in the `angle` variant. */
  index?: number
  /** Placeholder art for the empty state. */
  placeholder?: ReactNode
  disabled?: boolean
  /**
   * Check-out: check-in photo of this angle, shown small in the bottom-right corner.
   * Check-in: the vehicle's reference photo (guide only); missing → angle diagram.
   */
  referenceUrl?: string
  /** Inspection session type */
  sessionType?: 'CHECK_IN' | 'CHECK_OUT'
  /** Optional custom handler to open the in-app camera modal instead of raw file input. */
  onOpenCamera?: () => void
}

/** Phones / tablets: where picking from the gallery or the system camera can leave a copy on the device. */
function isTouchDevice(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
}

export function PhotoCaptureBox({
  label,
  slot,
  onSelect,
  angleKey,
  onConfirm,
  variant = 'angle',
  index,
  placeholder,
  disabled = false,
  referenceUrl,
  sessionType = 'CHECK_IN',
  onOpenCamera,
}: PhotoCaptureBoxProps) {
  const fallbackCameraInputRef = useRef<HTMLInputElement>(null)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isEnlarged, setIsEnlarged] = useState(false)
  /** Last photo came from the gallery or the system camera app (which may keep a copy in the phone's gallery). */
  const [isFromOutsideApp, setIsFromOutsideApp] = useState(false)
  /** The reference photo URL failed to load: fall back to the angle diagram. */
  const [failedReferenceUrl, setFailedReferenceUrl] = useState<string | null>(null)
  const { photo, isCompressing, status, validationResult, error, warning } = slot

  const isValidating = isCompressing || status === 'VALIDATING'
  const isValid = status === 'VALID'
  const isInvalid = status === 'INVALID'
  const isError = status === 'ERROR'
  /** AI warned; waiting for "Giữ ảnh này" or a retake. */
  const isWarning = variant === 'angle' && status === 'WARNING'
  /** AI warned and staff kept the photo. */
  const isConfirmed = variant === 'angle' && status === 'CONFIRMED'
  const needsConfirmation = variant === 'document' && status === 'NEEDS_CONFIRMATION'
  const isReady =
    variant === 'document'
      ? Boolean(photo) && !isValidating && !error && (isValid || needsConfirmation)
      : isValid || isConfirmed
  const guideImageUrl = referenceUrl && referenceUrl !== failedReferenceUrl ? referenceUrl : null

  function openSourceMenu() {
    if (disabled || isValidating) return
    setIsMenuOpen(true)
  }

  function handleCameraChoice() {
    if (onOpenCamera) {
      setIsFromOutsideApp(false)
      onOpenCamera()
      return
    }
    fallbackCameraInputRef.current?.click()
  }

  function handleFallbackCameraChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) {
      setIsFromOutsideApp(true)
      onSelect(file)
    }
  }

  function handleSelectFromLibrary(file: File) {
    setIsFromOutsideApp(true)
    onSelect(file)
  }

  const isCheckIn = sessionType === 'CHECK_IN'

  const frame = (
    <button
      type="button"
      onClick={openSourceMenu}
      disabled={disabled || isValidating}
      aria-label={photo ? `Chụp lại ${label}` : `Chụp ${label}`}
      className={cn(
        'group relative flex w-full items-center justify-center overflow-hidden transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 disabled:cursor-not-allowed',
        variant === 'document'
          ? 'aspect-[1.6] rounded-xl border-2 bg-[#f5f7fb] p-3'
          : 'aspect-[16/10] bg-[#f4f6fa]',
        variant === 'document' &&
          (photo
            ? cn('border-solid p-1.5', needsConfirmation ? 'border-amber-400' : 'border-emerald-200')
            : 'border-dashed border-slate-200'),
        !photo && 'enabled:hover:bg-[#edf2fc]',
        !photo && variant === 'document' && 'enabled:hover:border-brand-500/40',
        error && !photo && 'border-red-300 bg-red-50/60',
      )}
    >
      {photo ? (
        <img
          src={photo.previewUrl}
          alt={label}
          className={cn('h-full w-full object-cover', variant === 'document' && 'rounded-lg')}
        />
      ) : isCheckIn && variant === 'angle' && (guideImageUrl || angleKey) ? (
        <div className="relative h-full w-full">
          {guideImageUrl ? (
            <img
              src={guideImageUrl}
              alt={`Góc chụp hướng dẫn: ${label}`}
              className="h-full w-full object-cover opacity-85 transition-opacity group-hover:opacity-95"
              loading="lazy"
              decoding="async"
              onError={() => setFailedReferenceUrl(guideImageUrl)}
            />
          ) : (
            // No reference photo for this vehicle/angle: show where to stand instead of another car's photo
            <div className="flex h-full w-full items-center justify-center p-2 pb-10">
              <AngleDiagram isCaptured={() => false} currentKey={angleKey} compact />
            </div>
          )}
          <span className="absolute right-2 top-2 rounded bg-slate-900/80 px-2 py-0.5 text-[10px] font-semibold text-white shadow backdrop-blur-sm">
            Góc chụp hướng dẫn
          </span>
          <div className="absolute inset-0 flex items-center justify-center bg-black/20 transition-colors group-hover:bg-black/10">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-md backdrop-blur-sm group-hover:scale-105 transition-transform">
              <Camera className="h-4 w-4 text-brand-600" />
              Chọn hoặc Chụp ảnh
            </span>
          </div>
        </div>
      ) : (
        <span className="flex flex-col items-center gap-3 text-slate-400">
          {placeholder ?? (
            <Camera className="h-7 w-7 text-slate-500 transition-transform group-hover:scale-110" strokeWidth={1.75} />
          )}
          <span
            className={cn(
              'inline-flex items-center gap-1.5 font-semibold text-brand-600',
              variant === 'document' ? 'text-[13px]' : 'text-xs',
            )}
          >
            <Camera className={variant === 'document' ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
            Chạm để chụp
          </span>
        </span>
      )}

      {isValidating && (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900/65 p-2 text-center text-xs font-semibold text-white backdrop-blur-[2px]">
          <Loader2 className="h-6 w-6 animate-spin text-white" />
          <span>
            {variant === 'document'
              ? 'Đang xác thực CCCD…'
              : isCompressing
                ? 'Đang nén ảnh…'
                : 'Đang kiểm tra góc chụp…'}
          </span>
        </span>
      )}

      {variant === 'angle' && index !== undefined && (
        <span className="absolute left-2 top-2 flex h-6 min-w-6 items-center justify-center rounded-md bg-slate-800/90 px-1.5 text-xs font-bold text-white shadow-sm backdrop-blur-sm">
          {index}
        </span>
      )}

      {/* Reference thumbnail: Confirmed Check-in reference image or vehicle standard reference */}
      {variant === 'angle' && referenceUrl && (!isCheckIn || photo) && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            setIsEnlarged(true)
          }}
          title={isCheckIn ? 'Bấm để xem góc chụp hướng dẫn' : 'Bấm để xem ảnh phóng to lúc giao xe'}
          aria-label={isCheckIn ? `Xem góc chụp hướng dẫn: ${label}` : `Xem ảnh lúc giao xe: ${label}`}
          className="group/thumb absolute bottom-2 right-2 w-1/4 min-w-16 overflow-hidden rounded-md border-2 border-white bg-slate-900 shadow-md transition-transform hover:scale-105 cursor-pointer"
        >
          <img
            src={referenceUrl}
            alt={isCheckIn ? `Góc chụp hướng dẫn: ${label}` : `Ảnh lúc giao xe: ${label}`}
            className="aspect-[4/3] w-full object-cover"
            loading="lazy"
            decoding="async"
          />
          <span className="absolute inset-x-0 bottom-0 bg-black/70 py-0.5 text-center text-[9px] font-medium text-white flex items-center justify-center gap-0.5">
            <Eye className="h-2.5 w-2.5" />
            {isCheckIn ? 'Hướng dẫn' : 'Ảnh giao xe'}
          </span>
        </button>
      )}

      {variant === 'angle' && !isValidating && (
        <>
          {isValid && (
            <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm ring-2 ring-white">
              <Check className="h-3.5 w-3.5" strokeWidth={3} />
            </span>
          )}
          {isInvalid && (
            <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-white shadow-sm ring-2 ring-white">
              <TriangleAlert className="h-3.5 w-3.5 text-white" />
            </span>
          )}
          {(isError || isWarning) && (
            <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-amber-500 text-white shadow-sm ring-2 ring-white">
              <TriangleAlert className="h-3.5 w-3.5 text-white" />
            </span>
          )}
          {isConfirmed && (
            <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-amber-500 text-white shadow-sm ring-2 ring-white">
              <ShieldCheck className="h-3.5 w-3.5 text-white" />
            </span>
          )}
        </>
      )}
    </button>
  )

  const sourceMenu = (
    <>
      <ImageSourceActionMenu
        open={isMenuOpen}
        onOpenChange={setIsMenuOpen}
        title={label}
        onSelectFile={handleSelectFromLibrary}
        onOpenCamera={handleCameraChoice}
      />
      <input
        ref={fallbackCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={handleFallbackCameraChange}
      />
    </>
  )

  if (variant === 'document') {
    const isFromQr = photo?.source === 'QR_CODE'
    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[14px] font-semibold text-slate-800">{label}</p>
          {isReady && (
            <CapturedBadge
              label={needsConfirmation ? 'Cần đối chiếu' : isFromQr ? 'Đã chụp (Từ QR Code)' : 'Đã chụp'}
              tone={needsConfirmation ? 'warning' : 'success'}
            />
          )}
        </div>
        {frame}
        {sourceMenu}
        {photo && isFromOutsideApp && isTouchDevice() && (
          <p className="flex items-start gap-1.5 text-[11px] leading-snug text-slate-500">
            <Info className="mt-px h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>Nên dùng camera trong ứng dụng để ảnh CCCD không lưu vào thư viện ảnh của máy.</span>
          </p>
        )}
        {(error || warning || photo) && (
          <div className="space-y-1.5">
            <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">{error && <ErrorText message={error} />}</div>
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-7 shrink-0 px-0 font-semibold text-brand-600"
                onClick={openSourceMenu}
                disabled={disabled || isValidating}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Chụp lại
              </Button>
            </div>
            {!error && warning && (
              <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-snug font-medium text-amber-800">
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                <span>{warning}</span>
              </p>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      <div
        className={cn(
          'overflow-hidden rounded-xl border transition-all',
          photo && isValid && 'border-emerald-300 ring-1 ring-emerald-400/20 shadow-sm',
          photo && isInvalid && 'border-red-300 ring-1 ring-red-400/30 bg-red-50/10',
          photo && isError && 'border-amber-300 bg-amber-50/10',
          photo && isWarning && 'border-amber-400 ring-2 ring-amber-300/60 bg-amber-50/20',
          photo && isConfirmed && 'border-amber-300 ring-1 ring-amber-300/40 shadow-sm',
          photo && isValidating && 'border-blue-300',
          !photo && 'border-dashed border-slate-300 bg-white',
        )}
      >
        {frame}
        {sourceMenu}

        {/* Footer Info */}
        {isValid && (
          <div className="flex items-center justify-between border-t border-slate-100 bg-white px-3 py-2">
            <p className="truncate text-[13px] font-semibold text-slate-800">{label}</p>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <Check className="h-3 w-3" strokeWidth={2.5} />
                Đạt chuẩn
              </span>
              <time className="text-[11px] text-slate-400">{photo && formatTime(photo.capturedAt)}</time>
            </div>
          </div>
        )}

        {isWarning && (
          <div className="flex flex-col gap-1.5 border-t border-amber-200 bg-amber-50 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-[13px] font-semibold text-amber-950">{label}</p>
              <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                <TriangleAlert className="h-3 w-3" />
                AI cảnh báo
              </span>
            </div>
            <p className="text-[11px] leading-snug text-amber-800">
              {warning || validationResult?.message || 'AI chưa chắc chắn về ảnh này.'}
            </p>
            <div className="mt-0.5 flex flex-wrap justify-end gap-1.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-6 gap-1 border-amber-200 px-2 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                onClick={openSourceMenu}
                disabled={disabled || isValidating}
              >
                <RotateCcw className="h-3 w-3" />
                Chụp lại
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-6 gap-1 bg-amber-500 px-2 text-[11px] font-semibold text-white hover:bg-amber-600"
                onClick={onConfirm}
                disabled={disabled || isValidating || !onConfirm}
              >
                <ShieldCheck className="h-3 w-3" />
                Giữ ảnh này
              </Button>
            </div>
          </div>
        )}

        {isConfirmed && (
          <div className="flex flex-col gap-1 border-t border-amber-100 bg-white px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-[13px] font-semibold text-slate-800">{label}</p>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700">
                  <ShieldCheck className="h-3 w-3" />
                  Đã xác nhận giữ
                </span>
                <time className="text-[11px] text-slate-400">{photo && formatTime(photo.capturedAt)}</time>
              </div>
            </div>
            {warning && <p className="text-[11px] leading-snug text-amber-700">AI cảnh báo: {warning}</p>}
          </div>
        )}

        {(isInvalid || isError) && (
          <div className="flex flex-col gap-1.5 border-t border-red-100 bg-red-50/60 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-[13px] font-semibold text-red-900">{label}</p>
              <span className="inline-flex items-center gap-1 rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-700">
                <TriangleAlert className="h-3 w-3" />
                {isInvalid ? 'Chưa đạt' : 'Lỗi'}
              </span>
            </div>
            <p className="text-[11px] leading-snug text-red-600">
              {error || validationResult?.message || 'Ảnh chưa đạt yêu cầu kiểm định.'}
            </p>
            <div className="mt-0.5 flex justify-end">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-6 gap-1 px-2 text-[11px] font-semibold text-red-700 border-red-200 hover:bg-red-100"
                onClick={openSourceMenu}
                disabled={disabled || isValidating}
              >
                <RotateCcw className="h-3 w-3" />
                Chụp lại
              </Button>
            </div>
          </div>
        )}

        {!isValid && !isInvalid && !isError && !isWarning && !isConfirmed && (
          <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-white px-3 py-2.5">
            <p className="truncate text-[13px] font-semibold text-slate-800">{label}</p>
            <span className="text-[11px] text-slate-400">
              {isValidating ? 'Đang kiểm tra góc chụp…' : 'Chưa chụp'}
            </span>
          </div>
        )}
      </div>

      {/* Reference Image Enlarge Modal */}
      {isEnlarged && referenceUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm animate-in fade-in"
          onClick={() => setIsEnlarged(false)}
        >
          <div
            className="relative max-h-[90vh] max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b px-4 py-3 bg-slate-900 text-white">
              <h3 className="font-semibold text-sm">
                {isCheckIn ? `Góc chụp hướng dẫn: ${label}` : `Ảnh đối chứng lúc giao xe: ${label}`}
              </h3>
              <button
                type="button"
                onClick={() => setIsEnlarged(false)}
                className="rounded-full p-1 text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-2 bg-slate-950 flex items-center justify-center">
              <img
                src={referenceUrl}
                alt={`Ảnh đối chứng: ${label}`}
                className="max-h-[75vh] w-auto max-w-full object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function CapturedBadge({ label = 'Đã chụp', tone = 'success' }: { label?: string; tone?: 'success' | 'warning' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold',
        tone === 'warning' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700',
      )}
    >
      {tone === 'warning' ? (
        <TriangleAlert className="h-3 w-3 shrink-0" />
      ) : (
        <Check className="h-3 w-3 shrink-0" strokeWidth={3} />
      )}
      {label}
    </span>
  )
}

function ErrorText({ message }: { message: string }) {
  return (
    <p className="inline-flex items-center gap-1 text-xs text-destructive">
      <TriangleAlert className="h-3.5 w-3.5" />
      {message}
    </p>
  )
}
