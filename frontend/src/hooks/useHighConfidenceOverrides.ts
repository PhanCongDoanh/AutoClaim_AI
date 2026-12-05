import { useEffect, useMemo, useState } from 'react'
import { inspectionService } from '@/services/inspectionService'
import type { InspectionHistoryItem, UUID } from '@/types'

export const HIGH_CONFIDENCE_OVERRIDE_THRESHOLD = 0.85

export interface HighConfidenceOverrideInfo {
  /** Number of overridden detections with confidenceScore >= 0.85 in this session. */
  count: number
  /** Highest confidenceScore (0..1) among those overridden detections. */
  maxConfidence: number
}

const sessionOverrideCache = new Map<UUID, HighConfidenceOverrideInfo | null>()
const inflightRequests = new Map<UUID, Promise<HighConfidenceOverrideInfo | null>>()

async function inspectSessionHighConfOverride(sessionId: UUID): Promise<HighConfidenceOverrideInfo | null> {
  if (sessionOverrideCache.has(sessionId)) {
    return sessionOverrideCache.get(sessionId) ?? null
  }
  const existing = inflightRequests.get(sessionId)
  if (existing) return existing

  const promise = inspectionService
    .getSessionResults(sessionId)
    .then((session) => {
      let count = 0
      let maxConfidence = 0
      for (const image of session.images) {
        for (const damage of image.damages) {
          if (damage.isOverridden && damage.confidenceScore >= HIGH_CONFIDENCE_OVERRIDE_THRESHOLD) {
            count += 1
            if (damage.confidenceScore > maxConfidence) {
              maxConfidence = damage.confidenceScore
            }
          }
        }
      }
      const info = count > 0 ? { count, maxConfidence } : null
      sessionOverrideCache.set(sessionId, info)
      return info
    })
    .catch(() => null)
    .finally(() => {
      inflightRequests.delete(sessionId)
    })

  inflightRequests.set(sessionId, promise)
  return promise
}

/**
 * For Admin inspection history rows that have `overriddenCount > 0`, lazily inspects their
 * session results (cached per sessionId) to flag any overridden AI detections with `confidence >= 0.85`.
 */
export function useHighConfidenceOverrides(
  items: InspectionHistoryItem[],
  enabled: boolean,
): Record<UUID, HighConfidenceOverrideInfo> {
  const [version, setVersion] = useState(0)

  const candidateIds = useMemo(
    () => (enabled ? items.filter((item) => item.overriddenCount > 0).map((item) => item.checkOutSessionId) : []),
    [enabled, items],
  )

  useEffect(() => {
    if (!enabled || candidateIds.length === 0) return
    const missing = candidateIds.filter((id) => !sessionOverrideCache.has(id))
    if (missing.length === 0) return

    let cancelled = false
    void Promise.allSettled(missing.map((id) => inspectSessionHighConfOverride(id))).then(() => {
      if (!cancelled) {
        setVersion((v) => v + 1)
      }
    })

    return () => {
      cancelled = true
    }
  }, [candidateIds, enabled])

  return useMemo(() => {
    // Depend on `version` so the map refreshes when background fetches resolve.
    void version
    const result: Record<UUID, HighConfidenceOverrideInfo> = {}
    for (const id of candidateIds) {
      const info = sessionOverrideCache.get(id)
      if (info && info.count > 0) {
        result[id] = info
      }
    }
    return result
  }, [candidateIds, version])
}
