export interface ParsedCccdInfo {
  cccdNumber: string
  fullName: string
  dob: string
}

/** Masks a CCCD number for display, keeping only the last 4 digits (`••••••••1234`). */
export function maskCccd(cccdNumber: string): string {
  const digits = cccdNumber.replace(/\D/g, '')
  if (digits.length <= 4) return '••••'
  return `${'•'.repeat(digits.length - 4)}${digits.slice(-4)}`
}

function formatDdMmYyyy(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (digits.length !== 8) return raw.trim()
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)}`
}

/**
 * Parses Vietnam chip-based CCCD QR payloads (`parts = qrText.split('|')`).
 * Supports both the standard 7-field format:
 *   `CCCD_12|Old_CMND|Full_Name|ddMMyyyy|Gender|Address|Issue_Date`
 * and 6-field variants (with or without empty old CMND slot).
 * Requires `parts[0]` to be strictly 12 digits (`^\d{12}$`) and a valid full name.
 */
export function parseCccdQrPayload(raw: string): ParsedCccdInfo | null {
  const cleaned = raw.trim()
  if (!cleaned.includes('|')) return null

  const parts = cleaned.split('|').map((part) => part.trim())
  if (parts.length < 6) return null

  const cccdNumber = parts[0] ?? ''
  if (!/^\d{12}$/.test(cccdNumber)) {
    return null
  }

  let fullName = parts[2] ?? ''
  let dobRaw = parts[3] ?? ''

  // Handle 6-field variant where the old CMND slot was omitted completely:
  // `CCCD_12|Full_Name|ddMMyyyy|Gender|Address|Issue_Date`
  if ((!fullName || /^\d{8}$/.test(fullName)) && parts[1] && /[^\d]/.test(parts[1])) {
    fullName = parts[1]
    dobRaw = parts[2] ?? ''
  }

  if (fullName.length < 2) {
    return null
  }

  return {
    cccdNumber,
    fullName,
    dob: formatDdMmYyyy(dobRaw),
  }
}
