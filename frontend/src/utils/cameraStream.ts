export interface CameraDeviceOption {
  deviceId: string
  label: string
}

export interface AcquireCameraOptions {
  video: HTMLVideoElement
  facingMode: 'environment' | 'user'
  deviceId?: string | null
  signal?: AbortSignal
}

export interface AcquireCameraResult {
  stream: MediaStream
  devices: CameraDeviceOption[]
  activeDeviceId: string | null
  isLive: boolean
  hasFrame: boolean
}

const FRAME_TIMEOUT_MS = 1500

export function stopStreamTracks(stream: MediaStream | null | undefined): void {
  if (!stream) return
  stream.getTracks().forEach((track) => {
    try {
      track.stop()
    } catch {
      // Ignore track stop errors
    }
  })
}

export function applyMobileVideoAttributes(video: HTMLVideoElement): void {
  video.muted = true
  video.playsInline = true
  video.autoplay = true
  video.setAttribute('autoplay', '')
  video.setAttribute('muted', '')
  video.setAttribute('playsinline', 'true')
  video.setAttribute('webkit-playsinline', 'true')
}

async function enumerateVideoDevices(): Promise<CameraDeviceOption[]> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== 'function'
  ) {
    return []
  }
  try {
    const all = await navigator.mediaDevices.enumerateDevices()
    return all
      .filter((d) => d.kind === 'videoinput' && Boolean(d.deviceId))
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Camera ${idx + 1}`,
      }))
  } catch {
    return []
  }
}

function waitForLoadedMetadata(video: HTMLVideoElement, timeoutMs: number, signal?: AbortSignal): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      video.removeEventListener('loadedmetadata', onLoaded)
      signal?.removeEventListener('abort', finish)
      resolve()
    }
    const onLoaded = () => finish()
    const timer = window.setTimeout(finish, timeoutMs)
    video.addEventListener('loadedmetadata', onLoaded, { once: true })
    signal?.addEventListener('abort', finish, { once: true })
  })
}

function waitForVideoFrame(video: HTMLVideoElement, timeoutMs: number, signal?: AbortSignal): Promise<boolean> {
  if (video.videoWidth > 0 && video.videoHeight > 0) {
    return Promise.resolve(true)
  }
  return new Promise((resolve) => {
    const start = performance.now()
    let rafId = 0
    let settled = false

    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      if (rafId) window.cancelAnimationFrame(rafId)
      signal?.removeEventListener('abort', onAbort)
      resolve(ok)
    }

    const onAbort = () => finish(false)
    signal?.addEventListener('abort', onAbort, { once: true })

    const check = () => {
      if (settled) return
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        finish(true)
        return
      }
      if (performance.now() - start >= timeoutMs) {
        finish(false)
        return
      }
      rafId = window.requestAnimationFrame(check)
    }

    rafId = window.requestAnimationFrame(check)
  })
}

async function attachAndVerifyStream(
  video: HTMLVideoElement,
  stream: MediaStream,
  signal?: AbortSignal,
): Promise<{ hasFrame: boolean; isLive: boolean }> {
  applyMobileVideoAttributes(video)
  video.srcObject = stream

  await waitForLoadedMetadata(video, FRAME_TIMEOUT_MS, signal)
  if (signal?.aborted) {
    return { hasFrame: false, isLive: false }
  }

  try {
    await video.play()
  } catch {
    // Some mobile browsers may still start rendering frames once metadata arrives
  }

  const hasFrame = await waitForVideoFrame(video, FRAME_TIMEOUT_MS, signal)
  const track = stream.getVideoTracks()[0]
  const isLive = track?.readyState === 'live'
  return { hasFrame, isLive }
}

function isPermissionDeniedError(err: unknown): boolean {
  const domErr = err as { name?: string }
  return domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError'
}

/**
 * Acquires a camera MediaStream using a 3-tier fallback strategy to eliminate
 * black-screen issues on iOS Safari, Android Chrome, and Desktop browsers:
 * 1. `{ video: { facingMode: { ideal }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }`
 * 2. `{ video: { facingMode }, audio: false }` (triggered on error OR if `videoWidth === 0` after 1500ms)
 * 3. `{ video: true, audio: false }`
 */
export async function acquireCameraStream({
  video,
  facingMode,
  deviceId,
  signal,
}: AcquireCameraOptions): Promise<AcquireCameraResult> {
  const constraintTiers: MediaStreamConstraints[] = deviceId
    ? [
        {
          video: {
            deviceId: { exact: deviceId },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        },
        {
          video: { deviceId: { exact: deviceId } },
          audio: false,
        },
        { video: true, audio: false },
      ]
    : [
        {
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        },
        {
          video: { facingMode },
          audio: false,
        },
        {
          video: true,
          audio: false,
        },
      ]

  let lastError: unknown = null

  for (let i = 0; i < constraintTiers.length; i++) {
    if (signal?.aborted) {
      throw new DOMException('Camera acquisition aborted', 'AbortError')
    }

    const constraints = constraintTiers[i]
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints)
    } catch (err) {
      lastError = err
      if (isPermissionDeniedError(err)) {
        throw err
      }
      continue
    }

    if (signal?.aborted) {
      stopStreamTracks(stream)
      throw new DOMException('Camera acquisition aborted', 'AbortError')
    }

    const { hasFrame, isLive } = await attachAndVerifyStream(video, stream, signal)

    if (signal?.aborted) {
      stopStreamTracks(stream)
      video.srcObject = null
      throw new DOMException('Camera acquisition aborted', 'AbortError')
    }

    const isLastTier = i === constraintTiers.length - 1

    if (hasFrame && isLive) {
      const devices = await enumerateVideoDevices()
      const track = stream.getVideoTracks()[0]
      const activeDeviceId =
        (typeof track?.getSettings === 'function' ? track.getSettings().deviceId : undefined) ??
        deviceId ??
        null
      return { stream, devices, activeDeviceId, isLive: true, hasFrame: true }
    }

    if (!isLastTier) {
      // Failed to produce a live frame within 1500ms -> release and fall back to next tier
      stopStreamTracks(stream)
      video.srcObject = null
      continue
    }

    // Final tier: return stream info so caller can inspect `isLive` and show system camera fallback
    const devices = await enumerateVideoDevices()
    const track = stream.getVideoTracks()[0]
    const activeDeviceId =
      (typeof track?.getSettings === 'function' ? track.getSettings().deviceId : undefined) ??
      deviceId ??
      null
    return { stream, devices, activeDeviceId, isLive, hasFrame }
  }

  throw lastError ?? new Error('Unable to start camera')
}
