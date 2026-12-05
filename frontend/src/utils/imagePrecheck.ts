export type QualityWarningType = 'DARK' | 'BRIGHT' | 'BLURRY'

export interface ClientPrecheckResult {
  hasWarning: boolean
  warnings: QualityWarningType[]
  message: string | null
  brightness: number
  blurScore: number
  durationMs: number
}

const ANALYSIS_MAX_SIDE = 320
const DARK_THRESHOLD = 48
const BRIGHT_THRESHOLD = 212
const OVEREXPOSED_RATIO_THRESHOLD = 0.35
const BLUR_THRESHOLD = 45

/**
 * Fast (< 50ms) client-side quality pre-check on an HTMLCanvasElement.
 * Computes average luminance and central-region Laplacian variance to warn staff
 * about obvious darkness, glare, or motion blur before uploading to the backend.
 */
export function analyzeCanvasQuality(sourceCanvas: HTMLCanvasElement): ClientPrecheckResult {
  const start = performance.now()
  const srcW = sourceCanvas.width
  const srcH = sourceCanvas.height
  if (srcW === 0 || srcH === 0) {
    return {
      hasWarning: false,
      warnings: [],
      message: null,
      brightness: 0,
      blurScore: 0,
      durationMs: 0,
    }
  }

  const scale = Math.min(1, ANALYSIS_MAX_SIDE / Math.max(srcW, srcH))
  const w = Math.max(16, Math.round(srcW * scale))
  const h = Math.max(16, Math.round(srcH * scale))

  const workCanvas = document.createElement('canvas')
  workCanvas.width = w
  workCanvas.height = h
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    return {
      hasWarning: false,
      warnings: [],
      message: null,
      brightness: 128,
      blurScore: 100,
      durationMs: Math.round(performance.now() - start),
    }
  }

  ctx.drawImage(sourceCanvas, 0, 0, w, h)
  const { data } = ctx.getImageData(0, 0, w, h)
  const totalPixels = w * h
  const gray = new Float32Array(totalPixels)

  let lumSum = 0
  let overexposedCount = 0

  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4
    const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]
    gray[i] = lum
    lumSum += lum
    if (lum > 245) overexposedCount++
  }

  const brightness = lumSum / totalPixels
  const overexposedRatio = overexposedCount / totalPixels

  // Laplacian variance on the central 60% x 60% crop (where the vehicle or ID card sits)
  const xStart = Math.max(1, Math.floor(w * 0.2))
  const xEnd = Math.min(w - 2, Math.ceil(w * 0.8))
  const yStart = Math.max(1, Math.floor(h * 0.2))
  const yEnd = Math.min(h - 2, Math.ceil(h * 0.8))

  let lapCount = 0
  let lapMean = 0
  let lapM2 = 0

  for (let y = yStart; y <= yEnd; y++) {
    const rowOffset = y * w
    for (let x = xStart; x <= xEnd; x++) {
      const idx = rowOffset + x
      const lap =
        gray[idx - w] +
        gray[idx + w] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx]

      lapCount++
      const delta = lap - lapMean
      lapMean += delta / lapCount
      lapM2 += delta * (lap - lapMean)
    }
  }

  const blurScore = lapCount > 1 ? lapM2 / (lapCount - 1) : 100

  const warnings: QualityWarningType[] = []
  if (brightness < DARK_THRESHOLD) warnings.push('DARK')
  if (brightness > BRIGHT_THRESHOLD || overexposedRatio > OVEREXPOSED_RATIO_THRESHOLD) warnings.push('BRIGHT')
  if (blurScore < BLUR_THRESHOLD) warnings.push('BLURRY')

  let message: string | null = null
  if (warnings.length > 0) {
    const reasons: string[] = []
    if (warnings.includes('BLURRY')) reasons.push('mờ/rung tay')
    if (warnings.includes('DARK')) reasons.push('thiếu sáng')
    if (warnings.includes('BRIGHT')) reasons.push('chói lóa')
    message = `Ảnh có dấu hiệu ${reasons.join(' và ')}, nên chụp lại để tránh bị AI từ chối.`
  }

  return {
    hasWarning: warnings.length > 0,
    warnings,
    message,
    brightness: Math.round(brightness * 10) / 10,
    blurScore: Math.round(blurScore * 10) / 10,
    durationMs: Math.round((performance.now() - start) * 10) / 10,
  }
}
