import { ShieldCheck, TriangleAlert } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { slotWarningReason } from '@/components/inspection/slotWarning'
import { angleNumber } from '@/lib/damage'
import type { AngleCode, ImageWarning, SessionResultResponse } from '@/types'

interface WarningRow {
  key: string
  angleCode: AngleCode
  /** Lúc giao xe (check-in) or lúc nhận lại (check-out). */
  phase: string
  warning: ImageWarning
}

function collectRows(session: SessionResultResponse): WarningRow[] {
  const rows: WarningRow[] = []
  const images = [...session.images].sort(
    (a, b) => (angleNumber(a.angleCode) ?? 99) - (angleNumber(b.angleCode) ?? 99),
  )
  for (const image of images) {
    if (angleNumber(image.angleCode) === null) continue
    if (image.checkInWarning) {
      rows.push({ key: `${image.angleCode}-in`, angleCode: image.angleCode, phase: 'lúc giao xe', warning: image.checkInWarning })
    }
    if (image.warning) {
      rows.push({ key: `${image.angleCode}-out`, angleCode: image.angleCode, phase: 'lúc nhận lại', warning: image.warning })
    }
  }
  return rows
}

/**
 * Photos saved although the AI pre-check warned about them: either kept on purpose by staff ("Giữ ảnh này") or
 * only flagged by the re-check at submit time. Hidden when every photo passed.
 */
export function PhotoWarningsCard({ session }: { session: SessionResultResponse }) {
  const rows = collectRows(session)
  if (rows.length === 0) return null

  return (
    <Card className="space-y-3 p-5">
      <div className="space-y-1">
        <h2 className="font-semibold text-foreground">Cảnh báo ảnh chụp</h2>
        <p className="text-sm text-muted-foreground">Ảnh vẫn được lưu dù AI kiểm tra góc chụp / chất lượng có cảnh báo.</p>
      </div>
      <ul className="space-y-2">
        {rows.map(({ key, angleCode, phase, warning }) => {
          const reason = slotWarningReason(warning.errorCode, warning.detectedAngle)
          return (
            <li
              key={key}
              className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950"
            >
              {warning.staffConfirmed ? (
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              ) : (
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              )}
              <p className="leading-snug">
                <span className="font-semibold">
                  Góc {angleNumber(angleCode)} ({phase}):
                </span>{' '}
                {warning.staffConfirmed
                  ? `nhân viên xác nhận giữ ảnh dù AI cảnh báo ${reason}.`
                  : `AI cảnh báo khi gửi, nhân viên chưa xác nhận: ${reason}.`}
              </p>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
