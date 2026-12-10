import { Camera, Folder, Image as ImageIcon } from 'lucide-react'
import { useEffect, useRef, type ChangeEvent } from 'react'
import { createPortal } from 'react-dom'
import { outsideLayerProps } from '@/lib/dialogLayers'

export interface ImageSourceActionMenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Optional header label shown at top of the menu, e.g. "Mặt trước" or "Đầu xe". */
  title?: string
  /** Called when the user selects a photo from "Thư viện ảnh" or "Chọn tệp". */
  onSelectFile: (file: File) => void
  /** Called when the user chooses "Chụp ảnh" to launch InAppCameraModal. */
  onOpenCamera: () => void
}

/**
 * Unified 3-option image source menu (Popover on desktop / Bottom Action Sheet on mobile):
 * 1. Thư viện ảnh -> `<input type="file" accept="image/*" />`
 * 2. Chụp ảnh -> opens `InAppCameraModal`
 * 3. Chọn tệp -> `<input type="file" accept="image/jpeg,image/png,image/webp" />`
 */
export function ImageSourceActionMenu({
  open,
  onOpenChange,
  title,
  onSelectFile,
  onOpenCamera,
}: ImageSourceActionMenuProps) {
  const galleryInputRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onOpenChange(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // Reset so picking the same file again still triggers change.
    event.target.value = ''
    if (file) {
      onSelectFile(file)
    }
  }

  function handleGalleryClick() {
    onOpenChange(false)
    galleryInputRef.current?.click()
  }

  function handleCameraClick() {
    onOpenChange(false)
    onOpenCamera()
  }

  function handleFilePickerClick() {
    onOpenChange(false)
    fileInputRef.current?.click()
  }

  return (
    <>
      {/* Hidden inputs stay mounted so iOS Safari / Mobile Chrome reliably fire onChange after menu closes */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*,.jfif"
        hidden
        onChange={handleFileChange}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,.jfif"
        hidden
        onChange={handleFileChange}
      />

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            {...outsideLayerProps}
            role="dialog"
            aria-modal="true"
            aria-label={title ? `Chọn nguồn ảnh cho ${title}` : 'Chọn nguồn ảnh'}
            className="pointer-events-auto fixed inset-0 z-[60] flex items-end justify-center bg-black/45 p-3 backdrop-blur-[2px] animate-in fade-in duration-150 sm:items-center sm:p-4"
            onClick={() => onOpenChange(false)}
          >
            <div
              className="w-full max-w-[340px] space-y-2.5 animate-in slide-in-from-bottom-4 duration-150 sm:slide-in-from-bottom-0 sm:zoom-in-95"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="overflow-hidden rounded-2xl bg-white/95 shadow-2xl ring-1 ring-slate-900/10 backdrop-blur-xl">
                {title && (
                  <div className="border-b border-slate-200/80 px-4 py-2.5 text-center">
                    <p className="truncate text-xs font-semibold text-slate-500">{title}</p>
                  </div>
                )}

                <div className="divide-y divide-slate-200/80">
                  <button
                    type="button"
                    onClick={handleGalleryClick}
                    className="flex w-full items-center justify-between px-4 py-3.5 text-left text-[15px] font-medium text-slate-900 transition-colors hover:bg-slate-100/80 active:bg-slate-200/70"
                  >
                    <span>Thư viện ảnh</span>
                    <ImageIcon className="h-5 w-5 text-slate-600" strokeWidth={1.8} />
                  </button>

                  <button
                    type="button"
                    onClick={handleCameraClick}
                    className="flex w-full items-center justify-between px-4 py-3.5 text-left text-[15px] font-medium text-slate-900 transition-colors hover:bg-slate-100/80 active:bg-slate-200/70"
                  >
                    <span>Chụp ảnh</span>
                    <Camera className="h-5 w-5 text-brand-600" strokeWidth={1.8} />
                  </button>

                  <button
                    type="button"
                    onClick={handleFilePickerClick}
                    className="flex w-full items-center justify-between px-4 py-3.5 text-left text-[15px] font-medium text-slate-900 transition-colors hover:bg-slate-100/80 active:bg-slate-200/70"
                  >
                    <span>Chọn tệp</span>
                    <Folder className="h-5 w-5 text-slate-600" strokeWidth={1.8} />
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="flex w-full items-center justify-center rounded-2xl bg-white/95 py-3.5 text-[15px] font-semibold text-brand-600 shadow-xl ring-1 ring-slate-900/10 backdrop-blur-xl transition-colors hover:bg-slate-50 active:bg-slate-100"
              >
                Hủy
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
