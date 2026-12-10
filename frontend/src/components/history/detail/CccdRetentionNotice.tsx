import { Clock, ShieldCheck, ShieldOff } from 'lucide-react'
import { formatDate, formatDateTimeInline } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { SessionResultResponse } from '@/types'

/** ID card retention fields shared by `SessionResultResponse` and `CccdStatus`. */
export type CccdRetentionState = Pick<
  SessionResultResponse,
  'cccdPurgedAt' | 'cccdHold' | 'cccdHoldReason' | 'cccdHoldByName' | 'cccdScheduledPurgeAt'
>

/** Grey box shown in place of the ID card photos once they were deleted under the retention policy. */
export function CccdPurgedBox({ purgedAt, className }: { purgedAt: string; className?: string }) {
  return (
    <div
      className={cn(
        'flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-100 px-3.5 py-3 text-sm text-slate-600',
        className,
      )}
    >
      <ShieldOff className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
      <span>Ảnh CCCD đã được xoá vĩnh viễn ngày {formatDate(purgedAt)} theo chính sách lưu trữ.</span>
    </div>
  )
}

/**
 * One small line about what happens to the ID card photos: kept on hold by an admin, or deleted automatically at a
 * given time. Renders nothing while the rental is ongoing (no deletion scheduled) or once purged.
 */
export function CccdRetentionLine({ state, className }: { state: CccdRetentionState; className?: string }) {
  if (state.cccdPurgedAt) return null
  if (state.cccdHold) {
    const by = state.cccdHoldByName ? ` · ${state.cccdHoldByName}` : ''
    return (
      <p className={cn('flex items-start gap-1.5 text-xs font-medium text-amber-700', className)}>
        <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0" />
        <span>
          Đang giữ hồ sơ: {state.cccdHoldReason ?? '—'}
          {by}
        </span>
      </p>
    )
  }
  if (state.cccdScheduledPurgeAt) {
    return (
      <p className={cn('flex items-center gap-1.5 text-xs text-muted-foreground', className)}>
        <Clock className="h-3.5 w-3.5 shrink-0" />
        Tự động xoá lúc {formatDateTimeInline(state.cccdScheduledPurgeAt)}
      </p>
    )
  }
  return null
}
