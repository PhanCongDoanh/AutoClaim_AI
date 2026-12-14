/**
 * Vietnamese car plates, same rule as backend `LicensePlate.java` and migration V13:
 * 2 digits + 1–2 letters + "-" + (4 digits | 3 digits "." 2 digits), e.g. 30A-1234, 43A-123.45, 51LD-123.45.
 * Motorbike series with a digit (29E1) are not accepted.
 */
export const PLATE_PATTERN = /^\d{2}[A-Z]{1,2}-(\d{4}|\d{3}\.\d{2})$/

export const PLATE_INVALID_MESSAGE = 'Biển số không đúng định dạng (vd 43A-123.45).'

const COMPACT_PLATE = /^(\d{2}[A-Z]{1,2})(\d{4,5})$/

/** Canonical plate from any spelling ("92a 11234" → "92A-112.34"), or null when it is not a valid car plate. */
export function formatPlate(raw: string): string | null {
  const compact = raw.toUpperCase().replace(/[\s.-]/g, '')
  const match = COMPACT_PLATE.exec(compact)
  if (!match) return null
  const [, series, number] = match
  return `${series}-${number.length === 5 ? `${number.slice(0, 3)}.${number.slice(3)}` : number}`
}

/** Letters and digits only, upper case ("92a 112.34" → "92A11234"): compare / search plates, never store. */
export function plateSearchKey(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
}
