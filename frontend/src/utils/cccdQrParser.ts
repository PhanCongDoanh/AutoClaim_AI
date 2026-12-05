export interface ParsedCccdInfo {
  cccdNumber: string
  fullName: string
  dob: string
}

function formatDdMmYyyy(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (digits.length !== 8) return raw.trim()
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)}`
}

/**
 * Parses the Vietnam chip-based CCCD QR payload (`parts = qrText.split('|')`),
 * extracting strictly the 3 core fields:
 * 1. `cccdNumber = parts[0]?.trim()`
 * 2. `fullName = parts[2]?.trim()`
 * 3. `dob` formatted from `parts[3]` (`ddMMyyyy` -> `dd/MM/yyyy`)
 */
export function parseCccdQrPayload(raw: string): ParsedCccdInfo | null {
  const parts = raw.trim().split('|')
  if (parts.length < 4) return null

  const cccdNumber = parts[0]?.trim() ?? ''
  const fullName = parts[2]?.trim() ?? ''
  const dobRaw = parts[3]?.trim() ?? ''

  if (!/^\d{9,12}$/.test(cccdNumber) || fullName.length < 2) {
    return null
  }

  return {
    cccdNumber,
    fullName,
    dob: formatDdMmYyyy(dobRaw),
  }
}
