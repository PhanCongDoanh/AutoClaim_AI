import { Check, Eye, Loader2, Trash2, Upload } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react'
import { ANGLE_LABELS, VEHICLE_PHOTO_KEYS } from '@/components/inspection/photoAngles'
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
import { normalizePlate, PLATE_PATTERN } from './licensePlate'

const SEAT_OPTIONS = [4, 5, 7, 9, 16] as const
const ACCEPTED_TYPES = ['image/jpeg', 'image/png']
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
/** AdminService rejects duplicates with "Vehicle with license plate '…' already exists". */
const DUPLICATE_PLATE_MESSAGE = /already exists/i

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
  const [errors, setErrors] = useState<FormErrors>({})
  const seatsId = useId()

  // 8 Angle Reference Photos state
  const [existingRefs, setExistingRefs] = useState<Partial<Record<AngleCode, string>>>({})
  const [isLoadingRefs, setIsLoadingRefs] = useState(Boolean(vehicle?.vehicleId))
  const [referenceFiles, setReferenceFiles] = useState<Partial<Record<AngleCode, File>>>({})
  const [referencePreviews, setReferencePreviews] = useState<Partial<Record<AngleCode, string>>>({})
  const [deletedAngles, setDeletedAngles] = useState<Set<AngleCode>>(new Set())
  const [compressingAngle, setCompressingAngle] = useState<AngleCode | null>(null)
  const [enlargedImage, setEnlargedImage] = useState<{ url: string; label: string } | null>(null)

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

  async function handleFile(file: File) {
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setErrors((prev) => ({ ...prev, image: 'Chỉ hỗ trợ ảnh JPG hoặc PNG.' }))
      return
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrors((prev) => ({ ...prev, image: 'Ảnh vượt quá 5MB.' }))
      return
    }
    setErrors((prev) => ({ ...prev, image: undefined }))
    setIsCompressing(true)
    try {
      const compressed = await compressImage(file, 1280)
      setImage(compressed)
      replacePreview(URL.createObjectURL(compressed))
    } catch {
      setErrors((prev) => ({ ...prev, image: 'Không xử lý được ảnh. Vui lòng chọn ảnh khác.' }))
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

  async function handleAngleFile(angle: AngleCode, file: File) {
    if (!ACCEPTED_TYPES.includes(file.type)) {
      toast.error('Chỉ hỗ trợ ảnh JPG hoặc PNG.')
      return
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error('Ảnh vượt quá 5MB.')
      return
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
    } catch {
      toast.error(`Không thể xử lý ảnh góc ${ANGLE_LABELS[angle]}. Vui lòng thử lại.`)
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
    const plate = normalizePlate(licensePlate)
    if (!model.trim()) next.model = 'Vui lòng nhập tên xe.'
    if (!plate) next.licensePlate = 'Vui lòng nhập biển số.'
    else if (!PLATE_PATTERN.test(plate)) next.licensePlate = 'Biển số không hợp lệ, ví dụ 43A-123.45.'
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
      licensePlate: normalizePlate(licensePlate),
      seats: Number(seats),
      avatar: image,
      referenceImages: referenceFiles,
      deletedAngles: Array.from(deletedAngles),
    }

    setIsSubmitting(true)
    try {
      const saved = vehicle
        ? await adminService.updateVehicle(vehicle.vehicleId, payload)
        : await adminService.createVehicle(payload)
      onSaved(saved)
    } catch (err) {
      const message = getErrorMessage(err)
      if (DUPLICATE_PLATE_MESSAGE.test(message)) {
        setErrors((prev) => ({ ...prev, licensePlate: 'Biển số này đã được dùng, kể cả cho xe đã xóa.' }))
      } else {
        toast.error(vehicle ? 'Không lưu được thay đổi' : 'Không thêm được xe', { description: message })
      }
      setIsSubmitting(false)
    }
  }

  return (
    <>
      <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
        <SheetBody className="space-y-6">
          {/* Avatar upload (Device upload only, no camera) */}
          <div className="space-y-2">
            <Label className="font-semibold text-slate-900">Ảnh đại diện xe</Label>
            <ImageDropzone
              previewUrl={previewUrl}
              isCompressing={isCompressing}
              disabled={isSubmitting}
              onFile={handleFile}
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
                  {SEAT_OPTIONS.map((option) => (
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
            <div className="flex flex-col gap-1 border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between">
                <Label className="text-[15px] font-bold text-slate-900">
                  8 ảnh ngoại thất gốc (Ảnh chuẩn tham chiếu)
                </Label>
                {isLoadingRefs && (
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Đang tải ảnh gốc…
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Tải lên 8 ảnh theo thứ tự từ góc 1 đến góc 8. Ảnh này được lưu theo xe để hướng dẫn nhân viên căn góc lúc
                Check-in và Check-out.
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
                    onFileSelected={(file) => handleAngleFile(angleCode, file)}
                    onDelete={() => handleDeleteAngle(angleCode)}
                    onView={() => currentUrl && setEnlargedImage({ url: currentUrl, label: `${angleIndex}. ${label}` })}
                  />
                )
              })}
            </div>
          </div>
        </SheetBody>

        <SheetFooter>
          <SheetClose asChild>
            <Button type="button" variant="secondary" disabled={isSubmitting}>
              Hủy
            </Button>
          </SheetClose>
          <Button type="submit" disabled={isCompressing || isSubmitting || compressingAngle !== null}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <Check />}
            {isSubmitting ? 'Đang lưu…' : vehicle ? 'Lưu thay đổi' : 'Lưu xe'}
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
    </>
  )
}

interface ImageDropzoneProps {
  previewUrl: string | null
  isCompressing: boolean
  disabled: boolean
  onFile: (file: File) => void
  /** Shown as the undo action for a newly picked photo; hidden when undefined. */
  discardLabel?: string
  onDiscard: () => void
}

/** Avatar Dropzone: device upload only, no camera. */
function ImageDropzone({ previewUrl, isCompressing, disabled, onFile, discardLabel, onDiscard }: ImageDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)
  const isBusy = isCompressing || disabled

  function openPicker() {
    if (!isBusy) inputRef.current?.click()
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) onFile(file)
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
        onClick={openPicker}
        disabled={isBusy}
        aria-label={previewUrl ? 'Đổi ảnh đại diện xe' : 'Chọn ảnh đại diện xe từ thiết bị'}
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
          <button type="button" onClick={openPicker} className="font-medium text-primary hover:underline">
            {previewUrl ? 'đổi ảnh' : 'tải ảnh từ thiết bị'}
          </button>
        </p>
        <p>JPG, PNG · tối đa 5MB</p>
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

      <input ref={inputRef} type="file" accept="image/jpeg,image/png" hidden onChange={handleChange} />
    </div>
  )
}

interface AngleReferenceCardProps {
  index: number
  label: string
  imageUrl: string | null
  isBusy: boolean
  disabled: boolean
  onFileSelected: (file: File) => void
  onDelete: () => void
  onView: () => void
}

/** Single angle reference photo slot (1 of 8): preview, replace, delete. Device upload only. */
function AngleReferenceCard({
  index,
  label,
  imageUrl,
  isBusy,
  disabled,
  onFileSelected,
  onDelete,
  onView,
}: AngleReferenceCardProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)

  function openFilePicker() {
    if (!disabled && !isBusy) {
      fileInputRef.current?.click()
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) onFileSelected(file)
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
            <img src={imageUrl} alt={`${index}. ${label}`} className="h-full w-full object-cover" />
            {/* Action buttons on hover / overlay */}
            <div className="absolute inset-0 flex items-center justify-center gap-1.5 bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
              <Button
                type="button"
                size="icon"
                variant="secondary"
                className="h-7 w-7 rounded-full bg-white/90 text-slate-800 hover:bg-white shadow"
                title="Xem ảnh phóng to"
                onClick={onView}
              >
                <Eye className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="secondary"
                className="h-7 w-7 rounded-full bg-white/90 text-slate-800 hover:bg-white shadow"
                title="Thay thế ảnh từ thiết bị"
                onClick={openFilePicker}
                disabled={disabled || isBusy}
              >
                <Upload className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="destructive"
                className="h-7 w-7 rounded-full shadow"
                title="Xóa ảnh này"
                onClick={onDelete}
                disabled={disabled || isBusy}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={openFilePicker}
            disabled={disabled || isBusy}
            className="flex h-full w-full flex-col items-center justify-center gap-1 text-slate-400 hover:text-brand-600 transition-colors focus-visible:outline-none"
            title={`Tải ảnh góc ${index}: ${label} từ thiết bị`}
          >
            <Upload className="h-5 w-5" />
            <span className="text-[10px] font-medium text-slate-500">Tải ảnh lên</span>
          </button>
        )}

        {isBusy && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50 backdrop-blur-[1px]">
            <Loader2 className="h-5 w-5 animate-spin text-white" />
          </div>
        )}
      </div>

      {/* Hidden file input: only device file picker, NO capture attribute */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png"
        hidden
        onChange={handleFileChange}
      />
    </div>
  )
}
