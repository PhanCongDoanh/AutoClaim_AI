import { useEffect, useState } from 'react'
import { vehicleService } from '@/services/vehicleService'
import type { UUID } from '@/types'

const angle1Cache = new Map<UUID, string | null>()
const pendingRequests = new Map<UUID, Promise<string | null>>()

/** Clears cached ANGLE_1 fallback for a vehicle (e.g. after editing its reference images). */
export function invalidateAngle1Fallback(vehicleId: UUID) {
  angle1Cache.delete(vehicleId)
}

async function fetchAngle1Url(vehicleId: UUID): Promise<string | null> {
  if (angle1Cache.has(vehicleId)) {
    return angle1Cache.get(vehicleId) ?? null
  }
  const existing = pendingRequests.get(vehicleId)
  if (existing) return existing

  const promise = vehicleService
    .getReferences(vehicleId)
    .then((refs) => {
      const url = refs.ANGLE_1 || null
      angle1Cache.set(vehicleId, url)
      return url
    })
    .catch(() => {
      angle1Cache.set(vehicleId, null)
      return null
    })
    .finally(() => {
      pendingRequests.delete(vehicleId)
    })

  pendingRequests.set(vehicleId, promise)
  return promise
}

/**
 * Lazily resolves a vehicle's `ANGLE_1` reference image URL when `enabled` is true
 * (i.e. the vehicle has no custom `avatarUrl` or its avatar failed to load).
 */
export function useAngle1Fallback(vehicleId: UUID, enabled: boolean): string | null {
  const [resolved, setResolved] = useState<{ id: UUID; url: string | null } | null>(() =>
    angle1Cache.has(vehicleId) ? { id: vehicleId, url: angle1Cache.get(vehicleId) ?? null } : null,
  )

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    void fetchAngle1Url(vehicleId).then((url) => {
      if (!cancelled) {
        setResolved({ id: vehicleId, url })
      }
    })
    return () => {
      cancelled = true
    }
  }, [vehicleId, enabled])

  if (!enabled) return null
  if (resolved && resolved.id === vehicleId) return resolved.url
  return angle1Cache.get(vehicleId) ?? null
}
