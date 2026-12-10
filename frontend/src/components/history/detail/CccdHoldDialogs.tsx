import { Loader2, ShieldCheck, ShieldOff, X } from 'lucide-react'
import { useState, type ChangeEvent, type FormEvent } from 'react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { adminService } from '@/services/adminService'
import { getErrorMessage } from '@/services/apiClient'
import type { CccdStatus, UUID } from '@/types'

const MAX_REASON_LENGTH = 255

interface HoldCccdDialogProps {
  bookingId: UUID
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged: (status: CccdStatus) => void
}

/** "Giữ hồ sơ CCCD": the retention job skips the booking until the hold is released. Reason required. */
export function HoldCccdDialog({ bookingId, open, onOpenChange, onChanged }: HoldCccdDialogProps) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  function handleOpenChange(next: boolean) {
    if (isSubmitting) return
    if (next) {
      setReason('')
      setError(null)
    }
    onOpenChange(next)
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (isSubmitting) return
    const trimmed = reason.trim()
    if (!trimmed) {
      setError('Vui lòng nhập lý do giữ hồ sơ CCCD.')
      return
    }
    if (trimmed.length > MAX_REASON_LENGTH) {
      setError(`Lý do tối đa ${MAX_REASON_LENGTH} ký tự.`)
      return
    }
    setIsSubmitting(true)
    try {
      const status = await adminService.holdCccd(bookingId, trimmed)
      setIsSubmitting(false)
      toast.success('Đã giữ hồ sơ CCCD', { description: 'Ảnh CCCD sẽ không bị tự động xoá cho tới khi bỏ giữ.' })
      onChanged(status)
      onOpenChange(false)
    } catch (err) {
      setIsSubmitting(false)
      const message = getErrorMessage(err)
      setError(message)
      toast.error('Không giữ được hồ sơ CCCD', { description: message })
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <div className="space-y-1.5 text-left">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <ShieldCheck className="h-5 w-5 text-brand-600" />
            Giữ hồ sơ CCCD
          </DialogTitle>
          <DialogDescription>
            Ảnh CCCD của lượt thuê này sẽ không bị tự động xoá khi hết thời hạn lưu trữ, cho tới khi bỏ giữ.
          </DialogDescription>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          <FormField
            label="Lý do giữ hồ sơ"
            required
            error={error ?? undefined}
            hint={`${reason.trim().length}/${MAX_REASON_LENGTH} ký tự`}
          >
            {(fieldProps) => (
              <textarea
                {...fieldProps}
                placeholder="Ví dụ: Đang tranh chấp hư hại, đang xử lý phạt nguội…"
                value={reason}
                onChange={(e: ChangeEvent<HTMLTextAreaElement>) => {
                  setReason(e.target.value)
                  if (error) setError(null)
                }}
                disabled={isSubmitting}
                rows={3}
                maxLength={MAX_REASON_LENGTH + 20}
                className="flex min-h-[80px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              />
            )}
          </FormField>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={() => handleOpenChange(false)} disabled={isSubmitting}>
              Huỷ
            </Button>
            <Button type="submit" variant="primary" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
              {isSubmitting ? 'Đang lưu…' : 'Giữ hồ sơ'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

interface ReleaseCccdHoldDialogProps {
  bookingId: UUID
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged: (status: CccdStatus) => void
}

/** Confirms "Bỏ giữ hồ sơ": an expired booking is then purged on the next run. */
export function ReleaseCccdHoldDialog({ bookingId, open, onOpenChange, onChanged }: ReleaseCccdHoldDialogProps) {
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function handleRelease() {
    if (isSubmitting) return
    setIsSubmitting(true)
    try {
      const status = await adminService.releaseCccdHold(bookingId)
      setIsSubmitting(false)
      toast.success('Đã bỏ giữ hồ sơ CCCD')
      onChanged(status)
      onOpenChange(false)
    } catch (err) {
      setIsSubmitting(false)
      toast.error('Không bỏ giữ được hồ sơ CCCD', { description: getErrorMessage(err) })
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <AlertDialogContent>
        <div className="flex gap-4 p-5 pr-12">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
            <ShieldOff className="h-5 w-5" />
          </span>
          <div className="space-y-1">
            <AlertDialogTitle>Bỏ giữ hồ sơ CCCD?</AlertDialogTitle>
            <AlertDialogDescription>
              Nếu đã quá thời hạn lưu trữ, ảnh CCCD sẽ bị xoá vĩnh viễn ở lần dọn dữ liệu kế tiếp và không thể khôi
              phục.
            </AlertDialogDescription>
          </div>
        </div>

        <AlertDialogCancel
          disabled={isSubmitting}
          aria-label="Đóng"
          className="absolute right-3 top-3 h-8 w-8 border-0 p-0 text-muted-foreground shadow-none"
        >
          <X className="h-4 w-4" />
        </AlertDialogCancel>

        <div className="flex justify-end gap-2 border-t px-5 py-4">
          <AlertDialogCancel disabled={isSubmitting}>Huỷ</AlertDialogCancel>
          {/* Plain Button, not AlertDialogAction: the dialog must stay open until DELETE resolves. */}
          <Button variant="primary" onClick={handleRelease} disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <ShieldOff />}
            {isSubmitting ? 'Đang lưu…' : 'Bỏ giữ hồ sơ'}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
