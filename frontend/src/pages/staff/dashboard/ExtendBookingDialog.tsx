import { CalendarClock, History, Loader2, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { formatDateTime, parseLocalDateTime } from '@/lib/format'
import { getErrorMessage } from '@/services/apiClient'
import { bookingService, type BookingExtensionResponse } from '@/services/bookingService'
import type { VehicleResponse } from '@/types'

interface ExtendBookingDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  vehicle: VehicleResponse | null
  onExtended?: () => void
}

function toLocalInputString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function ExtendBookingDialog({
  open,
  onOpenChange,
  vehicle,
  onExtended,
}: ExtendBookingDialogProps) {
  const currentExpected = useMemo(
    () => (vehicle ? parseLocalDateTime(vehicle.expectedReturnAt) ?? new Date() : new Date()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vehicle?.expectedReturnAt, open],
  )

  const [newReturnAt, setNewReturnAt] = useState(() => {
    const next = new Date(currentExpected.getTime() + 24 * 60 * 60 * 1000)
    return toLocalInputString(next)
  })
  const [reason, setReason] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [extensions, setExtensions] = useState<BookingExtensionResponse[]>([])
  const [isLoadingHistory, setIsLoadingHistory] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const bookingId = vehicle?.activeBookingId

  useEffect(() => {
    if (open) {
      const next = new Date(currentExpected.getTime() + 24 * 60 * 60 * 1000)
      setNewReturnAt(toLocalInputString(next))
      setReason('')
      setError(null)
    }
  }, [open, currentExpected])

  useEffect(() => {
    if (!open || !bookingId) {
      setExtensions([])
      return
    }
    let active = true
    bookingService
      .getExtensions(bookingId)
      .then((data) => {
        if (active) setExtensions(data)
      })
      .catch((err) => console.warn('Failed to load extension history:', err))
      .finally(() => {
        if (active) setIsLoadingHistory(false)
      })
    return () => {
      active = false
    }
  }, [open, bookingId])

  const minInputDate = useMemo(() => {
    return toLocalInputString(new Date(Math.max(Date.now(), currentExpected.getTime())))
  }, [currentExpected])

  if (!vehicle) return null

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!bookingId || isSubmitting) return

    const selectedDate = new Date(newReturnAt)
    if (selectedDate <= currentExpected) {
      setError('Hạn trả mới phải sau thời hạn trả hiện tại.')
      return
    }

    setIsSubmitting(true)
    setError(null)

    try {
      // Backend expects LocalDateTime ISO: "YYYY-MM-DDTHH:mm:ss"
      const payloadDate = `${newReturnAt}:00`
      await bookingService.extendBooking(bookingId, {
        newExpectedReturnAt: payloadDate,
        reason: reason.trim() || undefined,
      })

      toast.success('Gia hạn thuê xe thành công', {
        description: `Xe ${vehicle.model} đã được gia hạn đến ${formatDateTime(payloadDate)}.`,
      })
      onOpenChange(false)
      onExtended?.()
    } catch (err) {
      const msg = getErrorMessage(err)
      setError(msg)
      toast.error('Gia hạn thuê xe thất bại', { description: msg })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <div className="space-y-1.5 text-left">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <CalendarClock className="h-5 w-5 text-brand-600" />
            Gia hạn thuê xe
          </DialogTitle>
          <DialogDescription>
            {vehicle.model} · <span className="font-mono font-semibold text-slate-800">{vehicle.licensePlate}</span>
          </DialogDescription>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-sm space-y-1.5">
            <div className="flex justify-between text-xs text-slate-500">
              <span>Khách thuê:</span>
              <span className="font-semibold text-slate-800">{vehicle.renterName ?? '—'}</span>
            </div>
            <div className="flex justify-between text-xs text-slate-500">
              <span>Hạn trả hiện tại:</span>
              <span className="font-semibold text-slate-800">{formatDateTime(vehicle.expectedReturnAt)}</span>
            </div>
          </div>

          <FormField label="Thời hạn trả xe mới" required error={error ?? undefined}>
            {() => (
              <Input
                type="datetime-local"
                min={minInputDate}
                value={newReturnAt}
                onChange={(e) => {
                  setNewReturnAt(e.target.value)
                  if (error) setError(null)
                }}
                disabled={isSubmitting}
                className="font-medium"
              />
            )}
          </FormField>

          <FormField label="Lý do gia hạn (tùy chọn)">
            {() => (
              <textarea
                placeholder="Ví dụ: Khách gọi điện xin gia hạn thêm 1 ngày công tác..."
                value={reason}
                onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setReason(e.target.value)}
                disabled={isSubmitting}
                rows={3}
                className="flex min-h-[80px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              />
            )}
          </FormField>

          {/* Extension history list */}
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <History className="h-3.5 w-3.5 text-slate-400" />
              <span>Lịch sử gia hạn ({extensions.length})</span>
            </div>

            {isLoadingHistory ? (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" />
                Đang tải lịch sử…
              </p>
            ) : extensions.length === 0 ? (
              <p className="text-xs text-slate-400 italic">Chưa có lần gia hạn nào cho đợt thuê này.</p>
            ) : (
              <div className="max-h-36 overflow-y-auto space-y-2 pr-1">
                {extensions.map((ext) => (
                  <div key={ext.extensionId} className="rounded-lg border bg-white p-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between text-slate-800 font-medium">
                      <span>Đến {formatDateTime(ext.newExpectedReturnAt)}</span>
                      <span className="text-[11px] text-slate-500">{ext.extendedByName ?? 'Nhân viên'}</span>
                    </div>
                    {ext.reason && <p className="text-[11px] text-slate-600 italic">"{ext.reason}"</p>}
                    <p className="text-[10px] text-slate-400">Thực hiện lúc {formatDateTime(ext.createdAt)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2 gap-2 sm:gap-0 pt-2">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              Đóng
            </Button>
            <Button type="submit" variant="primary" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {isSubmitting ? 'Đang lưu…' : 'Xác nhận gia hạn'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
