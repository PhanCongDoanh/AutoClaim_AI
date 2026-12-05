export interface GpsCoords {
  lat: number
  lng: number
}

export interface EvidenceWatermarkOptions {
  licensePlate?: string
  angleLabel: string
  capturedAt?: Date
  /** When provided, skips geolocation lookup. Pass `undefined` to auto-fetch with a short timeout. */
  gps?: GpsCoords | null
}

const GPS_CACHE_TTL_MS = 60_000
let cachedGps: { coords: GpsCoords | null; timestamp: number } | null = null

/**
 * Attempts to read current GPS coordinates with a short timeout (default 1500ms).
 * Fails silently to `null` if geolocation is unsupported, denied, or times out.
 */
export async function getQuickGpsPosition(timeoutMs = 1500): Promise<GpsCoords | null> {
  if (cachedGps && Date.now() - cachedGps.timestamp < GPS_CACHE_TTL_MS) {
    return cachedGps.coords
  }

  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return null
  }

  return new Promise<GpsCoords | null>((resolve) => {
    let settled = false
    const finish = (coords: GpsCoords | null) => {
      if (settled) return
      settled = true
      cachedGps = { coords, timestamp: Date.now() }
      resolve(coords)
    }

    const fallbackTimer = window.setTimeout(() => finish(null), timeoutMs + 150)

    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          window.clearTimeout(fallbackTimer)
          finish({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        },
        () => {
          window.clearTimeout(fallbackTimer)
          finish(null)
        },
        {
          enableHighAccuracy: false,
          timeout: timeoutMs,
          maximumAge: GPS_CACHE_TTL_MS,
        },
      )
    } catch {
      window.clearTimeout(fallbackTimer)
      finish(null)
    }
  })
}

function formatTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const dd = pad(date.getDate())
  const mm = pad(date.getMonth() + 1)
  const yyyy = date.getFullYear()
  const hh = pad(date.getHours())
  const min = pad(date.getMinutes())
  const ss = pad(date.getSeconds())
  return `${dd}/${mm}/${yyyy} ${hh}:${min}:${ss}`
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
 * Draws a non-intrusive, semi-transparent evidence strip along the very bottom edge
 * (height <= 2.5% of image height) so it never obscures the vehicle body or impacts SIFT/YOLOv8.
 * Intended to run BEFORE `compressImage` and SHA-256 hashing.
 */
export async function applyEvidenceWatermark(
  file: File,
  options: EvidenceWatermarkOptions,
): Promise<File> {
  try {
    const [img, gps] = await Promise.all([
      loadImageFromFile(file),
      options.gps !== undefined ? Promise.resolve(options.gps) : getQuickGpsPosition(1500),
    ])

    const width = img.naturalWidth || img.width
    const height = img.naturalHeight || img.height
    if (width <= 0 || height <= 0) return file

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return file

    ctx.drawImage(img, 0, 0, width, height)

    // Strictly <= 2.5% of image height
    const stripHeight = Math.max(10, Math.floor(height * 0.024))
    const stripY = height - stripHeight

    ctx.fillStyle = 'rgba(15, 23, 42, 0.62)'
    ctx.fillRect(0, stripY, width, stripHeight)

    const parts = [
      'AutoClaim-AI',
      options.licensePlate?.trim() || 'N/A',
      options.angleLabel,
      formatTimestamp(options.capturedAt ?? new Date()),
    ]
    if (gps) {
      parts.push(`${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}`)
    }
    const text = parts.join(' | ')

    const fontSize = Math.max(9, Math.floor(stripHeight * 0.66))
    const paddingX = Math.max(8, Math.floor(width * 0.01))
    ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`
    ctx.fillStyle = 'rgba(248, 250, 252, 0.95)'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.fillText(text, paddingX, stripY + stripHeight / 2, width - paddingX * 2)

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.94),
    )
    if (!blob) return file

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'capture'
    return new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    })
  } catch {
    // Graceful fallback: never fail capture if canvas/watermarking hits a browser quirk
    return file
  }
}
