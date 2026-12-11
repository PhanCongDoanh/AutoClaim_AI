import { ArrowLeft, ArrowRight, Check, CircleCheck, Loader2, Lock, LogIn, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { PAGE_PRIMARY_ACTION_CLASS, PageHeader } from '@/components/layout/PageHeader'
import { StickyActionBar } from '@/components/layout/StickyActionBar'
import {
  CHECK_IN_PHOTO_KEYS,
  ID_CARD_PHOTO_KEYS,
  VEHICLE_PHOTO_KEYS,
} from '@/components/inspection/photoAngles'
import { SelectVehiclePrompt } from '@/components/inspection/SelectVehiclePrompt'
import { VehicleAnglesStep } from '@/components/inspection/VehicleAnglesStep'
import { VehicleSummaryCard } from '@/components/inspection/VehicleSummaryCard'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { usePhotoCapture } from '@/hooks/usePhotoCapture'
import { useVehicles } from '@/hooks/useVehicles'
import { cn } from '@/lib/utils'
import { getErrorMessage } from '@/services/apiClient'
import { inspectionService } from '@/services/inspectionService'
import { vehicleService } from '@/services/vehicleService'
import type { AngleCode } from '@/types'
import { maskCccd, type ParsedCccdInfo } from '@/utils/cccdQrParser'
import { IdCardPhotosCard } from './check-in/IdCardPhotosCard'
import { RenterInfoCard } from './check-in/RenterInfoCard'
import {
  INITIAL_RENTER_VALUES,
  toCheckInRequest,
  validateExpectedReturnAt,
  validateRenter,
  type RenterFormErrors,
  type RenterFormValues,
} from './check-in/renterForm'
import type { DashboardLocationState } from './dashboardState'

const CHECK_IN_STEPS = ['Thông tin khách & CCCD', 'Chụp 8 góc xe'] as const

const STEP_DESCRIPTIONS = {
  1: 'Bước 1/2 — Nhập thông tin người thuê và chụp CCCD 2 mặt.',
  2: 'Bước 2/2 — Chụp 8 góc xe làm ảnh gốc. Sau khi xác nhận, xe chuyển sang tab Đang thuê.',
} as const

export default function CheckIn() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const vehicleId = searchParams.get('vehicleId')
  const { vehicles, isLoading: isVehicleLoading } = useVehicles('AVAILABLE')
  const vehicle = vehicles.find((item) => item.vehicleId === vehicleId)

  const [step, setStep] = useState<1 | 2>(1)
  const [values, setValues] = useState<RenterFormValues>(INITIAL_RENTER_VALUES)
  const [scannedCccd, setScannedCccd] = useState<ParsedCccdInfo | null>(null)
  const [errors, setErrors] = useState<RenterFormErrors>({})
  const [showMissingIdCard, setShowMissingIdCard] = useState(false)
  const [idCardConfirmed, setIdCardConfirmed] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [referenceUrls, setReferenceUrls] = useState<Partial<Record<AngleCode, string>>>({})

  useEffect(() => {
    const vId = vehicle?.vehicleId
    if (!vId) return

    let isMounted = true
    vehicleService
      .getReferences(vId)
      .then((refs) => {
        if (isMounted) {
          setReferenceUrls(refs as Partial<Record<AngleCode, string>>)
        }
      })
      .catch((err) => {
        console.warn('Failed to load vehicle reference images for check-in:', err)
      })
    return () => {
      isMounted = false
    }
  }, [vehicle?.vehicleId])

  const { getSlot, capture, confirmSlot, countReady, getOrderedFiles, getConfirmedAngles, invalidateSlots } =
    usePhotoCapture()
  const frontSlot = getSlot('CCCD_FRONT')
  const backSlot = getSlot('CCCD_BACK')
  const idCardReady = countReady(ID_CARD_PHOTO_KEYS)
  const vehicleReady = countReady(VEHICLE_PHOTO_KEYS)
  const allPhotos = getOrderedFiles(CHECK_IN_PHOTO_KEYS)

  const needsIdCardConfirmation =
    frontSlot.status === 'NEEDS_CONFIRMATION' || backSlot.status === 'NEEDS_CONFIRMATION'

  const isStep1Valid = useMemo(() => {
    const fullNameOk = values.renterName.trim().length >= 2
    const phoneDigits = values.renterPhone.replace(/\D/g, '')
    const phoneOk = phoneDigits.length >= 9 && phoneDigits.length <= 11
    const expectedReturnOk = !validateExpectedReturnAt(values.expectedReturnAt)
    const isIdCardAccepted = (status: typeof frontSlot.status) =>
      status === 'VALID' || status === 'NEEDS_CONFIRMATION'
    const frontOk = isIdCardAccepted(frontSlot.status) && Boolean(frontSlot.photo?.file)
    const backOk = isIdCardAccepted(backSlot.status) && Boolean(backSlot.photo?.file)
    const confirmationOk = !needsIdCardConfirmation || idCardConfirmed
    return fullNameOk && phoneOk && expectedReturnOk && frontOk && backOk && confirmationOk
  }, [
    values.renterName,
    values.renterPhone,
    values.expectedReturnAt,
    frontSlot,
    backSlot,
    needsIdCardConfirmation,
    idCardConfirmed,
  ])

  function updateField<K extends keyof RenterFormValues>(field: K, value: RenterFormValues[K]) {
    setValues((prev) => ({ ...prev, [field]: value }))
    if (field === 'expectedReturnAt') {
      setErrors((prev) => ({ ...prev, expectedReturnAt: validateExpectedReturnAt(value as string) }))
      return
    }
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }))
  }

  function handleExpectedReturnBlur() {
    setErrors((prev) => ({ ...prev, expectedReturnAt: validateExpectedReturnAt(values.expectedReturnAt) }))
  }

  function goToStep(next: 1 | 2) {
    setStep(next)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handleContinue() {
    if (!isStep1Valid) return
    const nextErrors = validateRenter(values)
    const idCardComplete = idCardReady === ID_CARD_PHOTO_KEYS.length
    setErrors(nextErrors)
    setShowMissingIdCard(!idCardComplete)
    if (Object.keys(nextErrors).length === 0 && idCardComplete) goToStep(2)
  }

  async function handleSubmit() {
    if (!vehicle || !allPhotos || isSubmitting) return
    setIsSubmitting(true)
    setSubmitError(null)
    try {
      // Sends `data` as an application/json Blob plus the 10 images in CHECK_IN_PHOTO_KEYS order.
      await inspectionService.checkIn(
        {
          ...toCheckInRequest(vehicle.vehicleId, values),
          confirmedAngles: getConfirmedAngles(VEHICLE_PHOTO_KEYS),
        },
        allPhotos,
      )
      const state: DashboardLocationState = {
        checkedIn: { model: vehicle.model, licensePlate: vehicle.licensePlate },
      }
      navigate('/staff', { replace: true, state })
    } catch (err: unknown) {
      const anyErr = err as {
        response?: {
          data?: {
            message?: string
            details?: {
              invalidAngles?: Record<string, { errorCode?: string; message?: string }>
            }
          }
        }
      }
      const message = anyErr?.response?.data?.message || getErrorMessage(err)
      setSubmitError(message)
      const invalidAngles = anyErr?.response?.data?.details?.invalidAngles
      if (invalidAngles) {
        invalidateSlots(invalidAngles)
      }
      setIsSubmitting(false)
    }
  }

  return (
    <section className="mx-auto max-w-6xl space-y-5 pb-2">
      <div className="space-y-4">
        <Link
          to="/staff"
          className="inline-flex items-center gap-2 text-[14px] font-semibold text-slate-800 transition-colors hover:text-brand-600"
        >
          <ArrowLeft className="h-4 w-4" />
          Quay lại danh sách xe
        </Link>
        <PageHeader icon={LogIn} title="Check-in · Tạo phiên thuê xe" description={STEP_DESCRIPTIONS[step]} />
      </div>

      {!vehicleId || isVehicleLoading || !vehicle ? (
        <SelectVehiclePrompt
          isLoading={Boolean(vehicleId) && isVehicleLoading}
          reason={vehicleId ? 'Xe này không còn sẵn sàng cho thuê.' : 'Chưa chọn xe để check-in.'}
        />
      ) : (
        <>
          <VehicleSummaryCard vehicle={vehicle} steps={CHECK_IN_STEPS} step={step} stepsLabel="Các bước check-in" />

          {step === 1 ? (
            <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
              <RenterInfoCard
                values={values}
                errors={errors}
                onChange={updateField}
                onExpectedReturnBlur={handleExpectedReturnBlur}
                scannedCccd={scannedCccd}
                onCccdInfoDecoded={setScannedCccd}
                onCccdFrontCaptured={(file) =>
                  capture('CCCD_FRONT', file, {
                    vehicleId: vehicle.vehicleId,
                    sessionType: 'CHECK_IN',
                    licensePlate: vehicle.licensePlate,
                    source: 'QR_CODE',
                  })
                }
              />
              <IdCardPhotosCard
                getSlot={getSlot}
                onCapture={async (key, file) => {
                  setIdCardConfirmed(false)
                  const outcome = await capture(key, file, {
                    vehicleId: vehicle.vehicleId,
                    sessionType: 'CHECK_IN',
                    licensePlate: vehicle.licensePlate,
                  })
                  const decoded = outcome.cccdData ?? outcome.qrInfo
                  if (decoded) {
                    setScannedCccd(decoded)
                    updateField('renterName', decoded.fullName)
                    toast.success('Đã tự động đọc QR từ ảnh CCCD', {
                      description: `${decoded.fullName} · CCCD ${maskCccd(decoded.cccdNumber)}`,
                    })
                  }
                  if (outcome.status === 'INVALID' && outcome.message) {
                    toast.error(outcome.message)
                  }
                  return outcome
                }}
                readyCount={idCardReady}
                showMissing={showMissingIdCard}
                footer={
                  needsIdCardConfirmation && (
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-900">
                      <Checkbox
                        checked={idCardConfirmed}
                        onCheckedChange={(checked) => setIdCardConfirmed(checked === true)}
                        className="mt-0.5 border-amber-400 bg-white"
                        aria-required
                      />
                      <span>
                        Tôi đã đối chiếu CCCD bản gốc của khách <span className="text-red-500">*</span>
                      </span>
                    </label>
                  )
                }
              />
            </div>
          ) : (
            <VehicleAnglesStep
              title="Ảnh ngoại thất"
              getSlot={getSlot}
              onCapture={(key, file) =>
                capture(key, file, {
                  vehicleId: vehicle.vehicleId,
                  sessionType: 'CHECK_IN',
                  licensePlate: vehicle.licensePlate,
                })
              }
              onConfirm={confirmSlot}
              readyCount={vehicleReady}
              disabled={isSubmitting}
              referenceUrls={referenceUrls}
              sessionType="CHECK_IN"
              note={
                <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                  <p>
                    Khi bấm <strong>Xác nhận cho thuê</strong>, hệ thống kiểm tra lại 8 ảnh rồi lưu làm bộ ảnh gốc của
                    phiên thuê.
                  </p>
                </div>
              }
            />
          )}

          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <p>Check-in thất bại: {submitError}</p>
            </div>
          )}

          {step === 1 ? (
            <StickyActionBar
              info={
                needsIdCardConfirmation && !idCardConfirmed ? (
                  <span className="inline-flex items-center gap-2 text-amber-700">
                    <TriangleAlert className="h-4 w-4 shrink-0 text-amber-500" />
                    Cần xác nhận đã đối chiếu CCCD bản gốc để tiếp tục.
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <Lock className="h-4 w-4 text-slate-500" />
                    Ảnh CCCD chỉ dùng để lưu hồ sơ phiên thuê.
                  </span>
                )
              }
            >
              <Button asChild variant="ghost" className="h-11 rounded-xl px-5 font-semibold text-slate-800">
                <Link to="/staff">Hủy</Link>
              </Button>
              <Button
                type="button"
                onClick={handleContinue}
                disabled={!isStep1Valid}
                aria-disabled={!isStep1Valid}
                className={cn(
                  'h-11 rounded-xl px-5 font-semibold transition-colors [&_svg]:size-5',
                  isStep1Valid
                    ? 'bg-blue-600 text-white shadow-sm hover:bg-blue-700'
                    : 'bg-slate-200 text-slate-400 shadow-none cursor-not-allowed pointer-events-none hover:bg-slate-200',
                )}
              >
                Tiếp tục: Chụp 8 góc xe
                <ArrowRight />
              </Button>
            </StickyActionBar>
          ) : (
            <StickyActionBar
              info={
                <>
                  <ProgressTag done={idCardReady} total={ID_CARD_PHOTO_KEYS.length} label="ảnh CCCD" />
                  <ProgressTag done={vehicleReady} total={VEHICLE_PHOTO_KEYS.length} label="góc xe đạt" />
                </>
              }
            >
              <Button
                variant="secondary"
                className="h-11 rounded-xl border-slate-200 bg-white px-5 font-semibold text-slate-800 [&_svg]:size-5"
                onClick={() => goToStep(1)}
                disabled={isSubmitting}
              >
                <ArrowLeft />
                Quay lại
              </Button>
              <Button
                onClick={handleSubmit}
                disabled={!allPhotos || vehicleReady < VEHICLE_PHOTO_KEYS.length || isSubmitting}
                className={PAGE_PRIMARY_ACTION_CLASS}
              >
                {isSubmitting ? <Loader2 className="animate-spin" /> : <Check />}
                {isSubmitting ? 'Đang kiểm tra lại ảnh…' : 'Xác nhận cho thuê'}
              </Button>
            </StickyActionBar>
          )}
        </>
      )}
    </section>
  )
}

function ProgressTag({ done, total, label }: { done: number; total: number; label: string }) {
  const isComplete = done === total
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 font-medium',
        isComplete ? 'text-emerald-600' : 'text-slate-600',
      )}
    >
      <CircleCheck className="h-[18px] w-[18px]" />
      {done}/{total} {label}
    </span>
  )
}
