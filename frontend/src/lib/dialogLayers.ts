/**
 * Lớp nổi tự vẽ (createPortal vào document.body) nhưng được mở TỪ BÊN TRONG một Radix Dialog/Sheet,
 * ví dụ bảng chọn nguồn ảnh, camera, quét QR.
 *
 * Radix Dialog ở chế độ modal:
 *  - đặt `pointer-events: none` cho <body> → mọi thứ portal ra ngoài Content không bấm được,
 *    cú bấm rơi xuống lớp nền mờ (Overlay) của Dialog;
 *  - coi mọi pointerdown/focus bên ngoài Content là "bấm ra ngoài" → tự đóng Dialog;
 *  - bắt phím Esc ở mức document → đóng Dialog trước khi lớp nổi kịp xử lý.
 *
 * Cách dùng:
 *  - Gắn `{...outsideLayerProps}` + class `pointer-events-auto` vào phần tử gốc của lớp nổi.
 *  - `SheetContent` / `DialogContent` đã dùng `guardOutsideLayer*` nên tự bỏ qua các tương tác đó.
 */
export const OUTSIDE_LAYER_ATTR = 'data-outside-dialog-layer'

export const outsideLayerProps = { [OUTSIDE_LAYER_ATTR]: '' } as const

function isInsideOutsideLayer(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${OUTSIDE_LAYER_ATTR}]`) !== null
}

function hasOpenOutsideLayer(): boolean {
  return typeof document !== 'undefined' && document.querySelector(`[${OUTSIDE_LAYER_ATTR}]`) !== null
}

type OutsideEvent = { target: EventTarget | null; preventDefault: () => void }

/** Dùng cho onPointerDownOutside / onInteractOutside / onFocusOutside của Radix Content. */
export function guardOutsideLayer<E extends OutsideEvent>(handler?: (event: E) => void) {
  return (event: E) => {
    if (isInsideOutsideLayer(event.target)) {
      event.preventDefault()
      return
    }
    handler?.(event)
  }
}

/** Dùng cho onEscapeKeyDown: khi lớp nổi đang mở, Esc chỉ đóng lớp nổi, không đóng Dialog bên dưới. */
export function guardOutsideLayerEscape(handler?: (event: KeyboardEvent) => void) {
  return (event: KeyboardEvent) => {
    if (hasOpenOutsideLayer()) {
      event.preventDefault()
      return
    }
    handler?.(event)
  }
}
