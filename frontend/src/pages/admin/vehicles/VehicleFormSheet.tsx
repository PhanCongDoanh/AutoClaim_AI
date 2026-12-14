import { Camera, Check, Eye, Loader2, RotateCcw, Trash2, Upload } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { ImageSourceActionMenu } from '@/components/inspection/ImageSourceActionMenu'
import { InAppCameraModal } from '@/components/inspection/InAppCameraModal'
import { ANGLE_LABELS, VEHICLE_PHOTO_KEYS } from '@/components/inspection/photoAngles'
import { EMPTY_PHOTO_SLOT, type CaptureOutcome, type PhotoSlot } from '@/hooks/usePhotoCapture'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { adminService } from '@/services/adminService'
import { getErrorMessage } from '@/services/apiClient'
import { vehicleService } from '@/services/vehicleService'
import type { AngleCode, UUID, VehicleResponse } from '@/types'
import { compressImage } from '@/utils/imageCompression'
import { formatPlate, PLATE_INVALID_MESSAGE, PLATE_PATTERN } from './licensePlate'

const SEAT_OPTIONS = [4, 5, 7, 9, 16] as const
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
/** Backend 409 for a plate already used by a non-deleted vehicle (AdminService / unique index V13). */
const DUPLICATE_PLATE_MESSAGE = /^Biển số đã tồn tại/
const MODEL_MAX_LENGTH = 100

/** Preset values plus the vehicle's current one (e.g. 6), so editing never shows an empty select. */
function seatOptionsFor(current: number | null | undefined): number[] {
  const options = new Set<number>(SEAT_OPTIONS)
  if (current) options.add(current)
  return [...options].sort((a, b) => a - b)
}

interface VehicleFormSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Vehicle being edited; omit to add a new one. */
  vehicle?: VehicleResponse | null
  isPlateTaken: (plate: string, exceptVehicleId?: UUID) => boolean
  /** Called with the backend's response once POST / PUT succeeds. */
  onSaved: (vehicle: VehicleResponse) => void
}

export function VehicleFormSheet({ open, onOpenChange, vehicle, isPlateTaken, onSaved }: VehicleFormSheetProps) {
  const isEdit = Boolean(vehicle)

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-xl md:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{isEdit ? 'Sửa thông tin xe' : 'Thêm xe mới'}</SheetTitle>
          <SheetDescription>
            {vehicle
              ? `Cập nhật thông tin và 8 ảnh tham chiếu cho xe ${vehicle.licensePlate}.`
              : 'Xe mới xuất hiện ở tab Sẵn sàng sau khi lưu.'}
          </SheetDescription>
        </SheetHeader>
        {/* Content unmounts when the sheet closes, so the form re-initialises from `vehicle` on every open. */}
        <VehicleForm vehicle={vehicle ?? null} isPlateTaken={isPlateTaken} onSaved={onSaved} />
      </SheetContent>
    </Sheet>
  )
}

interface FormErrors {
  model?: string
  licensePlate?: string
  image?: string
}

interface VehicleFormProps {
  vehicle: VehicleResponse | null
  isPlateTaken: VehicleFormSheetProps['isPlateTaken']
  onSaved: VehicleFormSheetProps['onSaved']
}

function VehicleForm({ vehicle, isPlateTaken, onSaved }: VehicleFormProps) {
  const currentAvatarUrl = vehicle?.avatarUrl ?? null
  const [model, setModel] = useState(vehicle?.model ?? '')
  const [licensePlate, setLicensePlate] = useState(vehicle?.licensePlate ?? '')
  const [seats, setSeats] = useState(String(vehicle?.seats ?? 5))
  /** Newly picked photo; `null` keeps the current one (or none when adding). */
  const [image, setImage] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(currentAvatarUrl)
  const [isCompressing, setIsCompressing] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [uploadPercent, setUploadPercent] = useState<number | null>(null)
  const [errors, setErrors] = useState<FormErrors>({})
  const seatsId = useId()
  const seatOptions = seatOptionsFor(vehicle?.seats)

  // 8 Angle Reference Photos state
  const [existingRefs, setExistingRefs] = useState<Partial<Record<AngleCode, string>>>({})
  const [isLoadingRefs, setIsLoadingRefs] = useState(Boolean(vehicle?.vehicleId))
  const [referenceFiles, setReferenceFiles] = useState<Partial<Record<AngleCode, File>>>({})
  const [referencePreviews, setReferencePreviews] = useState<Partial<Record<AngleCode, string>>>({})
  const [deletedAngles, setDeletedAngles] = useState<Set<AngleCode>>(new Set())
  const [compressingAngle, setCompressingAngle] = useState<AngleCode | null>(null)
  const [enlargedImage, setEnlargedImage] = useState<{ url: string; label: string } | null>(null)
  const [cameraAngle, setCameraAngle] = useState<AngleCode | null>(null)
  const [isAvatarCameraOpen, setIsAvatarCameraOpen] = useState(false)

  const ownedPreviewRef = useRef<string | null>(null)
  const ownedAnglePreviewsRef = useRef<Partial<Record<AngleCode, string>>>({})

  // Fetch existing reference images when editing
  useEffect(() => {
    const vId = vehicle?.vehicleId
    if (!vId) return

    let isMounted = true
    vehicleService
      .getReferences(vId)
      .then((refs) => {
        if (isMounted) {
          setExistingRefs(refs as Partial<Record<AngleCode, string>>)
        }
      })
      .catch((err) => {
        console.warn('Failed to load reference images:', err)
      })
      .finally(() => {
        if (isMounted) setIsLoadingRefs(false)
      })

    return () => {
      isMounted = false
    }
  }, [vehicle?.vehicleId])

  // Cleanup object URLs on unmount
  useEffect(() => {
    const anglePreviews = ownedAnglePreviewsRef.current
    const preview = ownedPreviewRef.current
    return () => {
      if (preview) URL.revokeObjectURL(preview)
      Object.values(anglePreviews).forEach((url) => {
        if (url) URL.revokeObjectURL(url)
      })
    }
  }, [])

  function replacePreview(url: string | null) {
    if (ownedPreviewRef.current) URL.revokeObjectURL(ownedPreviewRef.current)
    ownedPreviewRef.current = url
    setPreviewUrl(url)
  }

  async function handleFile(file: File): Promise<CaptureOutcome> {
    if (!ACCEPTED_TYPES.includes(file.type)) {
      const msg = 'Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.'
      setErrors((prev) => ({ ...prev, image: msg }))
      return { status: 'INVALID', message: msg }
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      const msg = 'Ảnh vượt quá 5MB.'
      setErrors((prev) => ({ ...prev, image: msg }))
      return { status: 'INVALID', message: msg }
    }
    setErrors((prev) => ({ ...prev, image: undefined }))
    setIsCompressing(true)
    try {
      const compressed = await compressImage(file, 1280)
      setImage(compressed)
      replacePreview(URL.createObjectURL(compressed))
      return { status: 'VALID' }
    } catch {
      const msg = 'Không xử lý được ảnh. Vui lòng chọn ảnh khác.'
      setErrors((prev) => ({ ...prev, image: msg }))
      return { status: 'ERROR', message: msg }
    } finally {
      setIsCompressing(false)
    }
  }

  function discardNewImage() {
    setImage(null)
    if (ownedPreviewRef.current) URL.revokeObjectURL(ownedPreviewRef.current)
    ownedPreviewRef.current = null
    setPreviewUrl(currentAvatarUrl)
  }

  const getReferenceSlot = useCallback(
    (angle: AngleCode): PhotoSlot => {
      const preview = referencePreviews[angle]
      const existing = !deletedAngles.has(angle) ? existingRefs[angle] : undefined
      const url = preview || existing
      if (!url) return EMPTY_PHOTO_SLOT
      return {
        photo: {
          file: referenceFiles[angle] ?? new File([], `${angle}.jpg`, { type: 'image/jpeg' }),
          previewUrl: url,
          capturedAt: new Date(),
        },
        isCompressing: compressingAngle === angle,
        status: 'VALID',
        validationResult: null,
        error: null,
      }
    },
    [compressingAngle, deletedAngles, existingRefs, referenceFiles, referencePreviews],
  )

  const openGuidedCameraFromFirstMissing = useCallback(() => {
    const firstMissing = VEHICLE_PHOTO_KEYS.find((angle) => {
      const preview = referencePreviews[angle]
      const existing = !deletedAngles.has(angle) ? existingRefs[angle] : undefined
      return !preview && !existing
    })
    setCameraAngle(firstMissing ?? VEHICLE_PHOTO_KEYS[0])
  }, [deletedAngles, existingRefs, referencePreviews, setCameraAngle])

  async function handleAngleFile(angle: AngleCode, file: File): Promise<CaptureOutcome> {
    if (!ACCEPTED_TYPES.includes(file.type)) {
      const msg = 'Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.'
      toast.error(msg)
      return { status: 'INVALID', message: msg }
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      const msg = 'Ảnh vượt quá 5MB.'
      toast.error(msg)
      return { status: 'INVALID', message: msg }
    }

    setCompressingAngle(angle)
    try {
      const compressed = await compressImage(file, 1280)
      // Revoke previous blob url if exists
      const oldUrl = ownedAnglePreviewsRef.current[angle]
      if (oldUrl) URL.revokeObjectURL(oldUrl)

      const objectUrl = URL.createObjectURL(compressed)
      ownedAnglePreviewsRef.current[angle] = objectUrl

      setReferenceFiles((prev) => ({ ...prev, [angle]: compressed }))
      setReferencePreviews((prev) => ({ ...prev, [angle]: objectUrl }))
      setDeletedAngles((prev) => {
        const next = new Set(prev)
        next.delete(angle)
        return next
      })
      return { status: 'VALID' }
    } catch {
      const msg = `Không thể xử lý ảnh góc ${ANGLE_LABELS[angle]}. Vui lòng thử lại.`
      toast.error(msg)
      return { status: 'ERROR', message: msg }
    } finally {
      setCompressingAngle(null)
    }
  }

  function handleDeleteAngle(angle: AngleCode) {
    const oldUrl = ownedAnglePreviewsRef.current[angle]
    if (oldUrl) {
      URL.revokeObjectURL(oldUrl)
      delete ownedAnglePreviewsRef.current[angle]
    }
    setReferenceFiles((prev) => {
      const next = { ...prev }
      delete next[angle]
      return next
    })
    setReferencePreviews((prev) => {
      const next = { ...prev }
      delete next[angle]
      return next
    })
    setDeletedAngles((prev) => new Set(prev).add(angle))
  }

  function validate(): FormErrors {
    const next: FormErrors = {}
    const plate = formatPlate(licensePlate)
    if (!model.trim()) next.model = 'Vui lòng nhập tên xe.'
    else if (model.trim().length > MODEL_MAX_LENGTH) next.model = `Tên xe tối đa ${MODEL_MAX_LENGTH} ký tự.`
    if (!licensePlate.trim()) next.licensePlate = 'Vui lòng nhập biển số.'
    else if (!plate || !PLATE_PATTERN.test(plate)) next.licensePlate = PLATE_INVALID_MESSAGE
    else if (isPlateTaken(plate, vehicle?.vehicleId)) next.licensePlate = 'Biển số này đã tồn tại.'
    return next
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isCompressing || isSubmitting || compressingAngle !== null) return
    const nextErrors = validate()
    setErrors(nextErrors)
    if (nextErrors.model || nextErrors.licensePlate) return

    const payload = {
      model: model.trim(),
      licensePlate: formatPlate(licensePlate) ?? licensePlate.trim(),
      seats: Number(seats),
      avatar: image,
      referenceImages: referenceFiles,
      deletedAngles: Array.from(deletedAngles),
    }

    setIsSubmitting(true)
    setUploadPercent(0)
    try {
      const saved = vehicle
        ? await adminService.updateVehicle(vehicle.vehicleId, payload, (percent) => setUploadPercent(percent))
        : await adminService.createVehicle(payload, (percent) => setUploadPercent(percent))
      onSaved(saved)
    } catch (err) {
      const message = getErrorMessage(err)
      if (DUPLICATE_PLATE_MESSAGE.test(message)) {
        setErrors((prev) => ({ ...prev, licensePlate: 'Biển số này đã tồn tại.' }))
      } else {
        toast.error(vehicle ? 'Không lưu được thay đổi' : 'Không thêm được xe', { description: message })
      }
      setIsSubmitting(false)
      setUploadPercent(null)
    }
  }

  return (
    <>
      <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
        <SheetBody className="space-y-6">
          {/* Avatar upload with unified 3-option ImageSourceActionMenu */}
          <div className="space-y-2">
            <Label className="font-semibold text-slate-900">Ảnh đại diện xe</Label>
            <ImageDropzone
              previewUrl={previewUrl}
              isCompressing={isCompressing}
              disabled={isSubmitting}
              onFile={(file) => void handleFile(file)}
              onOpenCamera={() => setIsAvatarCameraOpen(true)}
              discardLabel={image ? (currentAvatarUrl ? 'Giữ ảnh cũ' : 'Xóa ảnh') : undefined}
              onDiscard={discardNewImage}
            />
            {errors.image && <p className="text-xs text-destructive">{errors.image}</p>}
          </div>

          <FormField label="Tên xe" required error={errors.model}>
            {(fieldProps) => (
              <Input
                {...fieldProps}
                autoFocus
                placeholder="Ví dụ: Kia Sonet Premium"
                maxLength={MODEL_MAX_LENGTH}
                value={model}
                onChange={(event) => {
                  setModel(event.target.value)
                  if (errors.model) setErrors((prev) => ({ ...prev, model: undefined }))
                }}
              />
            )}
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Biển số" required error={errors.licensePlate}>
              {(fieldProps) => (
                <Input
                  {...fieldProps}
                  placeholder="43A-123.45"
                  autoCapitalize="characters"
                  className="font-mono uppercase placeholder:normal-case"
                  value={licensePlate}
                  onChange={(event) => {
                    setLicensePlate(event.target.value)
                    if (errors.licensePlate) setErrors((prev) => ({ ...prev, licensePlate: undefined }))
                  }}
                  onBlur={() => {
                    // Show the canonical form as soon as the field is left ("92a 11234" → "92A-112.34")
                    const formatted = formatPlate(licensePlate)
                    if (formatted) setLicensePlate(formatted)
                  }}
                />
              )}
            </FormField>

            <div className="space-y-2">
              <Label htmlFor={seatsId} className="font-semibold text-slate-900">
                Số chỗ ngồi
              </Label>
              <Select value={seats} onValueChange={setSeats}>
                <SelectTrigger id={seatsId}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {seatOptions.map((option) => (
                    <SelectItem key={option} value={String(option)}>
                      {option} chỗ
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* 8 Reference Angles Section */}
          <div className="space-y-3 pt-2">
            <div className="flex flex-col gap-2 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-[15px] font-bold text-slate-900">
                  8 ảnh ngoại thất gốc{' '}
                  <span className="text-[13px] font-medium text-muted-foreground">(tuỳ chọn)</span>
                </Label>
                <div className="flex items-center gap-2">
                  {isLoadingRefs && (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Đang tải…
                    </span>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={isSubmitting}
                    onClick={openGuidedCameraFromFirstMissing}
                    className="h-8 gap-1.5 rounded-lg border-brand-200 bg-brand-50/70 px-2.5 text-xs font-semibold text-brand-700 hover:bg-brand-100"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    Chụp liên hoàn 8 góc
                  </Button>
                </div>
              </div>
              <p className="text-xs font-medium text-brand-700">
                Nên thêm ảnh gốc để nhân viên chụp đúng góc. Góc nào không có ảnh gốc sẽ hiện sơ đồ vị trí chụp.
              </p>
              <p className="text-xs text-muted-foreground">
                Chụp trực tiếp bằng camera có khung hướng dẫn hoặc tải lên từ thư viện theo thứ tự từ góc 1 đến góc 8.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {VEHICLE_PHOTO_KEYS.map((angleCode, index) => {
                const angleIndex = index + 1
                const label = ANGLE_LABELS[angleCode]
                const preview = referencePreviews[angleCode]
                const existing = !deletedAngles.has(angleCode) ? existingRefs[angleCode] : null
                const currentUrl = preview || existing || null
                const isBusy = compressingAngle === angleCode || isSubmitting

                return (
                  <AngleReferenceCard
                    key={angleCode}
                    index={angleIndex}
                    label={label}
                    imageUrl={currentUrl}
                    isBusy={isBusy}
                    disabled={isSubmitting}
                    onOpenCamera={() => setCameraAngle(angleCode)}
                    onFileSelected={(file) => void handleAngleFile(angleCode, file)}
                    onDelete={() => handleDeleteAngle(angleCode)}
                    onView={() => currentUrl && setEnlargedImage({ url: currentUrl, label: `${angleIndex}. ${label}` })}
                  />
                )
              })}
            </div>
          </div>
        </SheetBody>

        {isSubmitting && uploadPercent !== null && (
          <div className="space-y-1.5 px-6 pb-2 pt-1">
            <div className="flex justify-between text-xs font-medium text-slate-600">
              <span>{uploadPercent < 100 ? `Đang tải ảnh lên (${uploadPercent}%)…` : 'Đang xử lý & lưu dữ liệu xe…'}</span>
              <span>{uploadPercent}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-brand-600 transition-all duration-200"
                style={{ width: `${uploadPercent}%` }}
              />
            </div>
          </div>
        )}

        <SheetFooter>
          <SheetClose asChild>
            <Button type="button" variant="secondary" disabled={isSubmitting}>
              Hủy
            </Button>
          </SheetClose>
          <Button type="submit" disabled={isCompressing || isSubmitting || compressingAngle !== null}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <Check />}
            {isSubmitting
              ? uploadPercent !== null && uploadPercent < 100
                ? `Đang tải ${uploadPercent}%…`
                : 'Đang lưu…'
              : vehicle
                ? 'Lưu thay đổi'
                : 'Lưu xe'}
          </Button>
        </SheetFooter>
      </form>

      {/* Lightbox dialog for viewing reference photo in detail */}
      {enlargedImage && (
        <Dialog open onOpenChange={(open) => !open && setEnlargedImage(null)}>
          <DialogContent className="max-w-2xl p-0 overflow-hidden">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <DialogTitle className="text-sm font-semibold">{enlargedImage.label}</DialogTitle>
              <DialogDescription className="sr-only">Xem ảnh tham chiếu kích thước lớn</DialogDescription>
            </div>
            <div className="relative aspect-[4/3] w-full bg-slate-950 flex items-center justify-center">
              <img src={enlargedImage.url} alt={enlargedImage.label} className="h-full w-full object-contain" />
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Vehicle Avatar Camera Modal */}
      {isAvatarCameraOpen && (
        <InAppCameraModal
          open
          initialAngle="ANGLE_1"
          sessionType="CHECK_IN"
          customTitle="Ảnh đại diện xe"
          hideGuideOverlay
          guidedMode={false}
          onAcceptPhoto={(_angle, file) => handleFile(file)}
          onClose={() => setIsAvatarCameraOpen(false)}
        />
      )}

      {/* Guided 8-angle WebRTC Camera Modal */}
      {cameraAngle && (
        <InAppCameraModal
          open
          initialAngle={cameraAngle}
          sessionType="CHECK_IN"
          guidedMode
          getSlot={getReferenceSlot}
          onAcceptPhoto={(angle, file) => handleAngleFile(angle, file)}
          onClose={() => setCameraAngle(null)}
        />
      )}
    </>
  )
}

interface ImageDropzoneProps {
  previewUrl: string | null
  isCompressing: boolean
  disabled: boolean
  onFile: (file: File) => void
  onOpenCamera: () => void
  /** Shown as the undo action for a newly picked photo; hidden when undefined. */
  discardLabel?: string
  onDiscard: () => void
}

/** Avatar Dropzone: supports drag-and-drop + unified 3-option ImageSourceActionMenu. */
function ImageDropzone({
  previewUrl,
  isCompressing,
  disabled,
  onFile,
  onOpenCamera,
  discardLabel,
  onDiscard,
}: ImageDropzoneProps) {
  const [isDragging, setIsDragging] = useState(false)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const isBusy = isCompressing || disabled

  function openMenu() {
    if (!isBusy) setIsMenuOpen(true)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setIsDragging(false)
    const file = event.dataTransfer.files[0]
    if (file && !isBusy) onFile(file)
  }

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault()
        setIsDragging(true)
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={cn(
        'flex items-center gap-4 rounded-lg p-1 transition-colors',
        isDragging && 'bg-brand-50 ring-2 ring-primary/40',
      )}
    >
      <button
        type="button"
        onClick={openMenu}
        disabled={isBusy}
        aria-label={previewUrl ? 'Đổi ảnh đại diện xe' : 'Chạm để chụp hoặc chọn ảnh đại diện xe'}
        className={cn(
          'relative flex h-24 w-32 shrink-0 items-center justify-center overflow-hidden rounded-lg text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          previewUrl
            ? 'border'
            : 'border border-dashed border-slate-300 bg-slate-50 hover:border-primary/50 hover:bg-accent',
        )}
      >
        {previewUrl ? (
          <img src={previewUrl} alt="Ảnh xe" className="h-full w-full object-cover" />
        ) : (
          <Upload className="h-5 w-5 text-slate-400" />
        )}
        {isCompressing && (
          <span className="absolute inset-0 flex items-center justify-center bg-card/80">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          </span>
        )}
      </button>

      <div className="space-y-1 text-xs text-muted-foreground">
        <p>
          Kéo thả hoặc{' '}
          <button type="button" onClick={openMenu} className="font-medium text-primary hover:underline">
            {previewUrl ? 'chụp lại / đổi ảnh' : 'chọn hoặc chụp ảnh'}
          </button>
        </p>
        <p>JPG, PNG, WebP · tối đa 5MB</p>
        {discardLabel && !isBusy && (
          <button
            type="button"
            onClick={onDiscard}
            className="inline-flex items-center gap-1 font-medium text-destructive hover:underline"
          >
            <Trash2 className="h-3 w-3" />
            {discardLabel}
          </button>
        )}
      </div>

      <ImageSourceActionMenu
        open={isMenuOpen}
        onOpenChange={setIsMenuOpen}
        title="Ảnh đại diện xe"
        onSelectFile={onFile}
        onOpenCamera={onOpenCamera}
      />
    </div>
  )
}

interface AngleReferenceCardProps {
  index: number
  label: string
  imageUrl: string | null
  isBusy: boolean
  disabled: boolean
  onOpenCamera: () => void
  onFileSelected: (file: File) => void
  onDelete: () => void
  onView: () => void
}

/** Single angle reference photo slot (1 of 8) using unified 3-option ImageSourceActionMenu. */
function AngleReferenceCard({
  index,
  label,
  imageUrl,
  isBusy,
  disabled,
  onOpenCamera,
  onFileSelected,
  onDelete,
  onView,
}: AngleReferenceCardProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false)

  function openMenu() {
    if (!disabled && !isBusy) {
      setIsMenuOpen(true)
    }
  }

  return (
    <div className="group relative flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-slate-50/60 p-2 transition-all hover:border-slate-300">
      {/* Slot header */}
      <div className="mb-1.5 flex items-center justify-between text-[11px]">
        <span className="flex h-4 min-w-4 items-center justify-center rounded bg-slate-800 px-1 font-bold text-white">
          {index}
        </span>
        <span className="truncate pl-1 font-medium text-slate-700" title={label}>
          {label}
        </span>
      </div>

      {/* Photo frame */}
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-md bg-white border border-slate-100 flex items-center justify-center">
        {imageUrl ? (
          <>
            <img
              src={imageUrl}
              alt={`${index}. ${label}`}
              className="h-full w-full cursor-pointer object-cover"
              onClick={openMenu}
            />
            {/* Action buttons on hover / overlay */}
            <div className="absolute inset-0 flex items-center justify-center gap-1.5 bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
              <Button
                type="button"
                size="icon"
                variant="secondary"
                className="h-7 w-7 rounded-full bg-white/90 text-slate-800 hover:bg-white shadow"
                title="Xem ảnh phóng to"
                onClick={(e) => {
                  e.stopPropagation()
                  onView()
                }}
              >
                <Eye className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="secondary"
                className="h-7 w-7 rounded-full bg-white/90 text-brand-700 hover:bg-white shadow"
                title="Chụp lại / Thay ảnh"
                onClick={(e) => {
                  e.stopPropagation()
                  openMenu()
                }}
                disabled={disabled || isBusy}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="destructive"
                className="h-7 w-7 rounded-full shadow"
                title="Xóa ảnh này"
                onClick={(e) => {
                  e.stopPropagation()
                  onDelete()
                }}
                disabled={disabled || isBusy}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={openMenu}
            disabled={disabled || isBusy}
            className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-2 text-brand-600 transition-colors hover:bg-brand-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
            title={`Chạm để chụp hoặc chọn ảnh góc ${index}: ${label}`}
          >
            <Camera className="h-5 w-5" />
            <span className="text-[11px] font-semibold">Chạm để chụp</span>
          </button>
        )}

        {isBusy && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50 backdrop-blur-[1px]">
            <Loader2 className="h-5 w-5 animate-spin text-white" />
          </div>
        )}
      </div>

      <ImageSourceActionMenu
        open={isMenuOpen}
        onOpenChange={setIsMenuOpen}
        title={`Góc ${index}: ${label}`}
        onSelectFile={onFileSelected}
        onOpenCamera={onOpenCamera}
      />
    </div>
  )
}
