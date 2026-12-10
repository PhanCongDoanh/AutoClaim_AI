import { Eraser, Loader2, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { adminService } from '@/services/adminService'
import { getErrorMessage } from '@/services/apiClient'

/**
 * Admin "Dọn dữ liệu CCCD hết hạn ngay": runs the retention job now (it also runs daily and at startup) after a
 * confirmation, then reports the result in a toast.
 */
export function CccdPurgeButton() {
  const [open, setOpen] = useState(false)
  const [isRunning, setIsRunning] = useState(false)

  async function handleRun() {
    if (isRunning) return
    setIsRunning(true)
    try {
      const result = await adminService.runCccdPurge()
      setIsRunning(false)
      setOpen(false)
      const description =
        result.failed > 0
          ? `${result.failed} lượt thuê chưa xoá được (lỗi kho lưu trữ), sẽ thử lại ở lần dọn sau.`
          : undefined
      const message = `Đã xoá ảnh CCCD của ${result.purgedBookings} lượt thuê (${result.purgedImages} ảnh)`
      if (result.failed > 0) toast.warning(message, { description })
      else toast.success(message)
    } catch (err) {
      setIsRunning(false)
      toast.error('Không dọn được dữ liệu CCCD', { description: getErrorMessage(err) })
    }
  }

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Eraser />
        Dọn dữ liệu CCCD hết hạn ngay
      </Button>

      <AlertDialog open={open} onOpenChange={(next) => !isRunning && setOpen(next)}>
        <AlertDialogContent>
          <div className="flex gap-4 p-5 pr-12">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600">
              <Eraser className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <AlertDialogTitle>Dọn dữ liệu CCCD hết hạn?</AlertDialogTitle>
              <AlertDialogDescription>
                Ảnh CCCD của các lượt thuê đã trả xe quá thời hạn lưu trữ (trừ lượt đang giữ hồ sơ) sẽ bị xoá vĩnh
                viễn và không thể khôi phục. Hệ thống vẫn tự dọn theo lịch mỗi đêm.
              </AlertDialogDescription>
            </div>
          </div>

          <AlertDialogCancel
            disabled={isRunning}
            aria-label="Đóng"
            className="absolute right-3 top-3 h-8 w-8 border-0 p-0 text-muted-foreground shadow-none"
          >
            <X className="h-4 w-4" />
          </AlertDialogCancel>

          <div className="flex justify-end gap-2 border-t px-5 py-4">
            <AlertDialogCancel disabled={isRunning}>Huỷ</AlertDialogCancel>
            {/* Plain Button, not AlertDialogAction: the dialog must stay open until the run resolves. */}
            <Button variant="destructive" onClick={handleRun} disabled={isRunning}>
              {isRunning ? <Loader2 className="animate-spin" /> : <Eraser />}
              {isRunning ? 'Đang dọn…' : 'Xoá ngay'}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
