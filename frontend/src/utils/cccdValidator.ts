import { createWorker, type Worker } from 'tesseract.js'
import { prepareZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader'
import zxingReaderWasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { parseCccdQrPayload, type ParsedCccdInfo } from '@/utils/cccdQrParser'

// Bind bundled WASM asset URL so zxing-wasm works reliably in both Vite dev & Vercel production builds
prepareZXingModule({
  overrides: {
    locateFile: (path: string, prefix: string) => {
      if (path.endsWith('.wasm')) {
        return zxingReaderWasmUrl
      }
      return prefix + path
    },
  },
})

export const CCCD_FRONT_INVALID_MESSAGE =
  'Ảnh mặt trước không hợp lệ — không nhận diện được thông tin thẻ CCCD'

export const CCCD_BACK_INVALID_MESSAGE =
  'Ảnh mặt sau không hợp lệ — vui lòng chụp rõ mặt sau thẻ CCCD (có mã IDVNM và vân tay)'

export const CCCD_INVALID_CARD_MESSAGE =
  'Ảnh không hợp lệ — vui lòng chụp hoặc chọn đúng ảnh thẻ CCCD rõ nét'

export const CCCD_HARD_REJECT_MESSAGES = {
  LOAD_ERROR: CCCD_INVALID_CARD_MESSAGE,
  TOO_SMALL: CCCD_INVALID_CARD_MESSAGE,
} as const

export const CCCD_QR_SOFT_WARNING =
  'Không đọc được mã QR — vui lòng kiểm tra tay họ tên khách'

export const CCCD_NEEDS_CONFIRMATION_MESSAGE = 'Hệ thống không tự xác minh được ảnh là CCCD'

export interface CccdValidationResult {
  valid: boolean
  /** Hard error message (only set when `valid === false`). */
  message: string | null
  /** Non-blocking soft warning (e.g. QR not detected on CCCD_FRONT). */
  warning: string | null
  /** Image accepted but not auto-verified (OCR mismatch/error); staff must confirm against the original card. */
  needsConfirmation?: boolean
  reason?: 'LOAD_ERROR' | 'TOO_SMALL' | 'FRONT_OCR_FAILED' | 'BACK_OCR_FAILED' | 'OCR_ERROR'
  qrInfo?: ParsedCccdInfo | null
  qrVerified?: boolean
}

const ZXING_QR_OPTIONS: ReaderOptions = {
  formats: ['QRCode'],
  tryHarder: true,
  tryRotate: true,
  tryInvert: true,
  tryDownscale: true,
}

const MIN_DIMENSION_PX = 300
const MAX_SCAN_DIM = 1400
const OCR_MAX_DIM = 1000

const FRONT_KEYWORDS = [
  'CITIZEN',
  'IDENTITY',
  'SOCIALIST',
  'REPUBLIC',
  'VIET NAM',
  'VIETNAM',
  'DATE OF BIRTH',
  'PLACE OF ORIGIN',
  'RESIDENCE',
  'EXPIRY',
  'CAN CUOC',
  'CONG DAN',
] as const

const BACK_KEYWORDS = [
  'PERSONAL IDENTIFICATION',
  'DATE, MONTH, YEAR',
  'DATE,MONTH,YEAR',
  'DIRECTOR GENERAL',
  'SOCIAL ORDER',
  'LEFT INDEX',
  'RIGHT INDEX',
  'FINGER',
] as const

// Singleton Tesseract.js 'eng' worker reused across uploads to avoid repeated initialization
let ocrWorkerPromise: Promise<Worker> | null = null

async function getOcrWorker(): Promise<Worker> {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = createWorker('eng').catch((err) => {
      ocrWorkerPromise = null
      throw err
    })
  }
  return ocrWorkerPromise
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
}

/**
 * Validates that a decoded QR string matches Vietnam chip-based CCCD format
 * (`parts = text.split('|')`, 6 or 7 fields, 12 leading digits, valid full name).
 */
export function parseStrictCccdQr(rawText: string): ParsedCccdInfo | null {
  return parseCccdQrPayload(rawText)
}

interface NativeBarcodeResult {
  rawValue?: string
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<NativeBarcodeResult[]>
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector
}

function getNativeBarcodeDetectorCtor(): NativeBarcodeDetectorConstructor | null {
  if (typeof window === 'undefined' || !('BarcodeDetector' in window)) return null
  const ctor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorConstructor })
    .BarcodeDetector
  return typeof ctor === 'function' ? ctor : null
}

function createRotatedCanvas(source: HTMLCanvasElement, degrees: 90 | 180 | 270): HTMLCanvasElement {
  const rotated = document.createElement('canvas')
  if (degrees === 90 || degrees === 270) {
    rotated.width = source.height
    rotated.height = source.width
  } else {
    rotated.width = source.width
    rotated.height = source.height
  }
  const ctx = rotated.getContext('2d')
  if (ctx) {
    ctx.translate(rotated.width / 2, rotated.height / 2)
    ctx.rotate((degrees * Math.PI) / 180)
    ctx.drawImage(source, -source.width / 2, -source.height / 2)
  }
  return rotated
}

async function tryNativeBarcodeDetectorFallback(
  canvas: HTMLCanvasElement,
): Promise<ParsedCccdInfo | null> {
  const DetectorCtor = getNativeBarcodeDetectorCtor()
  if (!DetectorCtor) return null
  try {
    const detector = new DetectorCtor({ formats: ['qr_code'] })
    const results = await detector.detect(canvas)
    for (const item of results) {
      if (item.rawValue) {
        const parsed = parseStrictCccdQr(item.rawValue)
        if (parsed) return parsed
      }
    }
    if (canvas.height > canvas.width) {
      const rot = createRotatedCanvas(canvas, 90)
      const rotResults = await detector.detect(rot)
      for (const item of rotResults) {
        if (item.rawValue) {
          const parsed = parseStrictCccdQr(item.rawValue)
          if (parsed) return parsed
        }
      }
    }
  } catch {
    // Native BarcodeDetector not supported
  }
  return null
}

async function decodeImageDataWithZXing(imageData: ImageData): Promise<ParsedCccdInfo | null> {
  try {
    const results = await readBarcodes(imageData, ZXING_QR_OPTIONS)
    for (const item of results) {
      if (item.text) {
        const parsed = parseStrictCccdQr(item.text)
        if (parsed) return parsed
      }
    }
  } catch (err) {
    console.error('[cccdValidator] zxing-wasm ImageData decode error:', err)
  }
  return null
}

async function decodeRegionWithZXing(
  sourceCanvas: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  scaleFactor: number,
): Promise<ParsedCccdInfo | null> {
  if (sw < 24 || sh < 24) return null

  const cappedScale = Math.min(scaleFactor, MAX_SCAN_DIM / Math.max(sw, sh))
  const dw = Math.max(24, Math.round(sw * cappedScale))
  const dh = Math.max(24, Math.round(sh * cappedScale))

  const work = document.createElement('canvas')
  work.width = dw
  work.height = dh
  const ctx = work.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null

  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, dw, dh)
  const imageData = ctx.getImageData(0, 0, dw, dh)

  return decodeImageDataWithZXing(imageData)
}

/**
 * High-density Vietnam CCCD QR decoder powered by `zxing-wasm` (with native `BarcodeDetector` fallback):
 * Scans full frame, extended center crop (15%..85%), and all 4 corner crops (45%x45%),
 * yielding to the Main Thread between regions and stopping immediately on the first valid CCCD QR.
 */
export async function decodeHighDensityCccdQr(
  sourceCanvas: HTMLCanvasElement,
): Promise<ParsedCccdInfo | null> {
  const w = sourceCanvas.width
  const h = sourceCanvas.height
  if (w <= 0 || h <= 0) return null

  const cornerW = Math.ceil(w * 0.45)
  const cornerH = Math.ceil(h * 0.45)
  const rightX = Math.floor(w * 0.55)
  const bottomY = Math.floor(h * 0.55)

  const regions: Array<{ sx: number; sy: number; sw: number; sh: number; scale: number }> = [
    // 1. Full frame
    { sx: 0, sy: 0, sw: w, sh: h, scale: Math.min(1, MAX_SCAN_DIM / Math.max(w, h)) },
    // 2. Extended Center Crop (catches off-center cards)
    {
      sx: Math.floor(w * 0.15),
      sy: Math.floor(h * 0.15),
      sw: Math.ceil(w * 0.7),
      sh: Math.ceil(h * 0.7),
      scale: 2.5,
    },
    // 3. Bottom-right corner (portrait 90° CCCD QR position)
    { sx: rightX, sy: bottomY, sw: w - rightX, sh: h - bottomY, scale: 3.0 },
    // 4. Top-right corner (landscape CCCD QR position)
    { sx: rightX, sy: 0, sw: w - rightX, sh: cornerH, scale: 3.0 },
    // 5. Top-left corner
    { sx: 0, sy: 0, sw: cornerW, sh: cornerH, scale: 3.0 },
    // 6. Bottom-left corner (180° rotated CCCD QR position)
    { sx: 0, sy: bottomY, sw: cornerW, sh: h - bottomY, scale: 3.0 },
  ]

  for (let i = 0; i < regions.length; i++) {
    if (i > 0) {
      await yieldToMainThread()
    }
    const r = regions[i]
    const hit = await decodeRegionWithZXing(sourceCanvas, r.sx, r.sy, r.sw, r.sh, r.scale)
    if (hit) return hit
  }

  return tryNativeBarcodeDetectorFallback(sourceCanvas)
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = (err) => {
      URL.revokeObjectURL(url)
      reject(err)
    }
    img.src = url
  })
}

/**
 * Decodes a CCCD QR code from an uploaded image File (JPEG, PNG, WebP, JFIF):
 * 1. Tries `zxing-wasm` directly on the raw image Blob/File first.
 * 2. Falls back to Canvas multi-region scan (full + center + 4 corners) via `decodeHighDensityCccdQr`.
 */
export async function decodeCccdQrFromFile(file: File): Promise<ParsedCccdInfo | null> {
  try {
    const directResults = await readBarcodes(file, ZXING_QR_OPTIONS)
    for (const item of directResults) {
      if (item.text) {
        const parsed = parseStrictCccdQr(item.text)
        if (parsed) return parsed
      }
    }
  } catch {
    // Non-standard MIME types (e.g. .jfif) fall through to HTMLImageElement -> Canvas
  }

  try {
    const img = await loadImageFromFile(file)
    const natW = img.naturalWidth || img.width
    const natH = img.naturalHeight || img.height
    if (natW <= 0 || natH <= 0) return null

    const scale = Math.min(1, MAX_SCAN_DIM / Math.max(natW, natH))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(natW * scale))
    canvas.height = Math.max(1, Math.round(natH * scale))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await decodeHighDensityCccdQr(canvas)
  } catch {
    return null
  }
}

function normalizeOcrText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
}

/**
 * Checks whether OCR text contains at least 2 distinct Vietnam CCCD front-side markers:
 * - A 12-digit CCCD number (`\b\d{12}\b`)
 * - Bilingual printed phrases (`CITIZEN`, `IDENTITY`, `SOCIALIST`, `REPUBLIC`, `VIET NAM`, etc.)
 */
export function matchesCccdFrontOcr(rawText: string): boolean {
  const norm = normalizeOcrText(rawText)
  let matches = 0

  if (/\b\d{12}\b/.test(norm)) {
    matches++
  }

  let matchedVietNam = false
  for (const kw of FRONT_KEYWORDS) {
    if (kw === 'VIET NAM' || kw === 'VIETNAM') {
      if (!matchedVietNam && norm.includes(kw)) {
        matchedVietNam = true
        matches++
      }
      continue
    }
    if (norm.includes(kw)) {
      matches++
    }
    if (matches >= 2) return true
  }

  return matches >= 2
}

/**
 * Checks whether OCR text contains at least 1 distinct Vietnam CCCD back-side marker:
 * - MRZ markers: `IDVNM`, `VNM<<`, 5+ consecutive `<` (`<{5,}`), or a 12-digit CCCD number
 * - Fixed English phrases printed on the back: `PERSONAL IDENTIFICATION`, `LEFT INDEX`, `RIGHT INDEX`, etc.
 */
export function matchesCccdBackOcr(rawText: string): boolean {
  const norm = normalizeOcrText(rawText)
  const compact = norm.replace(/\s+/g, '')

  if (compact.includes('IDVNM') || compact.includes('VNM<<') || /<{5,}/.test(compact)) {
    return true
  }
  if (/\b\d{12}\b/.test(norm)) {
    return true
  }

  for (const kw of BACK_KEYWORDS) {
    if (norm.includes(kw)) {
      return true
    }
  }

  return false
}

/**
 * Runs singleton `tesseract.js` ('eng') OCR on a normalized Canvas (max 1000px).
 * For portrait images (`h > w`), checks 270° (most common phone portrait-card orientation),
 * then 90°, then 0° — stopping immediately as soon as the side's OCR matcher returns true.
 */
async function verifyCccdByOcr(
  img: HTMLImageElement,
  natW: number,
  natH: number,
  side: 'CCCD_FRONT' | 'CCCD_BACK',
): Promise<boolean> {
  const scale = Math.min(1, OCR_MAX_DIM / Math.max(natW, natH))
  const w = Math.max(64, Math.round(natW * scale))
  const h = Math.max(64, Math.round(natH * scale))

  const baseCanvas = document.createElement('canvas')
  baseCanvas.width = w
  baseCanvas.height = h
  const ctx = baseCanvas.getContext('2d')
  if (!ctx) return false
  ctx.drawImage(img, 0, 0, w, h)

  const matcher = side === 'CCCD_FRONT' ? matchesCccdFrontOcr : matchesCccdBackOcr
  const worker = await getOcrWorker()

  // Build rotation order: portrait images try 270° & 90° first (cards rotated 90° on table), then 0°
  const canvasesToTry: HTMLCanvasElement[] =
    h > w
      ? [createRotatedCanvas(baseCanvas, 270), createRotatedCanvas(baseCanvas, 90), baseCanvas]
      : [baseCanvas, createRotatedCanvas(baseCanvas, 180)]

  for (let i = 0; i < canvasesToTry.length; i++) {
    if (i > 0) await yieldToMainThread()
    const { data } = await worker.recognize(canvasesToTry[i])
    if (data?.text && matcher(data.text)) {
      return true
    }
  }

  return false
}

/**
 * Validates whether an uploaded/captured image is a genuine Vietnam chip-based CCCD card:
 * - `CCCD_FRONT`:
 *   1. Tier 1 (Fastest): `zxing-wasm` QR decode -> immediate `valid: true` if valid 12-digit `|` QR found.
 *   2. Tier 2 (OCR fallback): `tesseract.js` ('eng') requiring >= 2 CCCD front markers.
 * - `CCCD_BACK`:
 *   - `tesseract.js` ('eng') requiring >= 1 CCCD back marker (`IDVNM`, `VNM<<`, `<{5,}`, 12 digits, or back phrases).
 */
export async function validateCccdImage(
  file: File,
  side: 'CCCD_FRONT' | 'CCCD_BACK',
): Promise<CccdValidationResult> {
  // Tier 1 (Fastest): Absolute priority for CCCD_FRONT when valid QR is decoded by zxing-wasm
  if (side === 'CCCD_FRONT') {
    const qrInfo = await decodeCccdQrFromFile(file)
    if (qrInfo) {
      return {
        valid: true,
        message: null,
        warning: null,
        qrInfo,
        qrVerified: true,
      }
    }
  }

  let img: HTMLImageElement
  try {
    img = await loadImageFromFile(file)
  } catch {
    return {
      valid: false,
      reason: 'LOAD_ERROR',
      message: side === 'CCCD_FRONT' ? CCCD_FRONT_INVALID_MESSAGE : CCCD_BACK_INVALID_MESSAGE,
      warning: null,
      qrInfo: null,
      qrVerified: false,
    }
  }

  const natW = img.naturalWidth || img.width
  const natH = img.naturalHeight || img.height
  if (natW <= 0 || natH <= 0) {
    return {
      valid: false,
      reason: 'LOAD_ERROR',
      message: side === 'CCCD_FRONT' ? CCCD_FRONT_INVALID_MESSAGE : CCCD_BACK_INVALID_MESSAGE,
      warning: null,
      qrInfo: null,
      qrVerified: false,
    }
  }

  if (natW < MIN_DIMENSION_PX || natH < MIN_DIMENSION_PX) {
    return {
      valid: false,
      reason: 'TOO_SMALL',
      message: side === 'CCCD_FRONT' ? CCCD_FRONT_INVALID_MESSAGE : CCCD_BACK_INVALID_MESSAGE,
      warning: null,
      qrInfo: null,
      qrVerified: false,
    }
  }

  // Tier 2: Tesseract.js ('eng') OCR verification. A mismatch or OCR failure (offline, worker crash)
  // is not a hard reject: the photo is kept and staff must confirm it against the original card.
  try {
    const ocrPassed = await verifyCccdByOcr(img, natW, natH, side)
    if (!ocrPassed) {
      return {
        valid: true,
        needsConfirmation: true,
        reason: side === 'CCCD_FRONT' ? 'FRONT_OCR_FAILED' : 'BACK_OCR_FAILED',
        message: null,
        warning: CCCD_NEEDS_CONFIRMATION_MESSAGE,
        qrInfo: null,
        qrVerified: false,
      }
    }
  } catch (err) {
    console.error('[cccdValidator] Tesseract OCR error:', err)
    return {
      valid: true,
      needsConfirmation: true,
      reason: 'OCR_ERROR',
      message: null,
      warning: CCCD_NEEDS_CONFIRMATION_MESSAGE,
      qrInfo: null,
      qrVerified: false,
    }
  }

  if (side === 'CCCD_FRONT') {
    return {
      valid: true,
      message: null,
      warning: CCCD_QR_SOFT_WARNING,
      qrInfo: null,
      qrVerified: false,
    }
  }

  return {
    valid: true,
    message: null,
    warning: null,
    qrInfo: null,
    qrVerified: false,
  }
}
