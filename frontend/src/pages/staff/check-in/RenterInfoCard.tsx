import { CalendarClock, Check, Phone, QrCode, User } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { CccdQrScannerModal } from '@/components/inspection/CccdQrScannerModal'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input, Textarea } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { maskCccd, type ParsedCccdInfo } from '@/utils/cccdQrParser'
import { toDateTimeLocal, type RenterFormErrors, type RenterFormValues } from './renterForm'
import { CHECK_IN_CARD_CLASS, CHECK_IN_INPUT_CLASS, SectionCardHeader } from './SectionCardHeader'

interface RenterInfoCardProps {
  values: RenterFormValues
  errors: RenterFormErrors
  onChange: <K extends keyof RenterFormValues>(field: K, value: RenterFormValues[K]) => void
  /** Validates the expected return time when the field loses focus. */
  onExpectedReturnBlur?: () => void
  /** Decoded CCCD info (from QR scanner modal OR auto-decoded when uploading CCCD_FRONT). */
  scannedCccd?: ParsedCccdInfo | null
  /** Called whenever QR scanner decodes CCCD info. */
  onCccdInfoDecoded?: (info: ParsedCccdInfo) => void
  /** Auto-saves the captured front CCCD frame into the `CCCD_FRONT` slot when QR scan succeeds. */
  onCccdFrontCaptured?: (file: File) => void
}

/** Bold labels with a red required asterisk. */
const LABEL_CLASS = 'text-[14px] font-semibold text-slate-800 [&>span]:text-red-500'

export function RenterInfoCard({
  values,
  errors,
  onChange,
  onExpectedReturnBlur,
  scannedCccd: controlledScannedCccd,
  onCccdInfoDecoded,
  onCccdFrontCaptured,
}: RenterInfoCardProps) {
  const [minReturnAt, setMinReturnAt] = useState(() => toDateTimeLocal(new Date()))
  const [isQrOpen, setIsQrOpen] = useState(false)
  const [localScannedCccd, setLocalScannedCccd] = useState<ParsedCccdInfo | null>(null)
  const scannedCccd = controlledScannedCccd ?? localScannedCccd

  function handleQrDecoded(info: ParsedCccdInfo, frontImageFile: File | null) {
    setIsQrOpen(false)
    setLocalScannedCccd(info)
    onCccdInfoDecoded?.(info)
    onChange('renterName', info.fullName)
    if (frontImageFile && onCccdFrontCaptured) {
      onCccdFrontCaptured(frontImageFile)
    }
    toast.success('Đã quét CCCD thành công', {
      description: frontImageFile
        ? `${info.fullName} — Đã tự động lưu ảnh mặt trước CCCD.`
        : `${info.fullName} · CCCD ${maskCccd(info.cccdNumber)}`,
    })
  }

  return (
    <div className={CHECK_IN_CARD_CLASS}>
      <SectionCardHeader
        icon={<User />}
        title="Thông tin người thuê"
        description="Nhập họ tên, số điện thoại và thời hạn thuê."
        action={
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => setIsQrOpen(true)}
            className="h-9 shrink-0 gap-1.5 rounded-lg px-3 text-xs font-semibold shadow-sm"
          >
            <QrCode className="h-4 w-4" />
            Quét QR / Chụp chip CCCD
          </Button>
        }
      />

      <div className="grid gap-x-4 gap-y-4 p-5 sm:grid-cols-2">
        <div className="space-y-2">
          <FormField label="Họ và tên" required error={errors.renterName} labelClassName={LABEL_CLASS}>
            {(fieldProps) => (
              <Input
                {...fieldProps}
                autoComplete="name"
                placeholder="Nguyễn Văn A"
                className={CHECK_IN_INPUT_CLASS}
                value={values.renterName}
                onChange={(event) => onChange('renterName', event.target.value)}
              />
            )}
          </FormField>
          {scannedCccd && (
            <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" strokeWidth={3} />
              <span>
                Đã quét QR: <strong>{maskCccd(scannedCccd.cccdNumber)}</strong>
              </span>
            </div>
          )}
        </div>

        <FormField
          label="Số điện thoại"
          required
          error={errors.renterPhone}
          icon={<Phone />}
          labelClassName={LABEL_CLASS}
        >
          {(fieldProps) => (
            <Input
              {...fieldProps}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="0901 234 567"
              className={cn(CHECK_IN_INPUT_CLASS, 'pl-10')}
              value={values.renterPhone}
              onChange={(event) => onChange('renterPhone', event.target.value)}
            />
          )}
        </FormField>

        <FormField
          label="Ngày giờ trả dự kiến"
          required
          error={errors.expectedReturnAt}
          icon={<CalendarClock />}
          className="sm:col-span-2"
          labelClassName={LABEL_CLASS}
        >
          {(fieldProps) => (
            <Input
              {...fieldProps}
              type="datetime-local"
              min={minReturnAt}
              className={cn(CHECK_IN_INPUT_CLASS, 'pl-10')}
              value={values.expectedReturnAt}
              onFocus={() => setMinReturnAt(toDateTimeLocal(new Date()))}
              onChange={(event) => onChange('expectedReturnAt', event.target.value)}
              onBlur={onExpectedReturnBlur}
            />
          )}
        </FormField>

        <FormField label="Ghi chú bàn giao" className="sm:col-span-2" labelClassName={LABEL_CLASS}>
          {(fieldProps) => (
            <Textarea
              {...fieldProps}
              rows={2}
              placeholder="Ví dụ: Xe đầy bình xăng, 1 chìa khóa dự phòng..."
              className={cn(CHECK_IN_INPUT_CLASS, 'h-auto min-h-[76px] resize-y py-2.5')}
              value={values.handoverNotes}
              onChange={(event) => onChange('handoverNotes', event.target.value)}
            />
          )}
        </FormField>
      </div>

      {isQrOpen && (
        <CccdQrScannerModal
          open
          onDecoded={handleQrDecoded}
          onClose={() => setIsQrOpen(false)}
        />
      )}
    </div>
  )
}
