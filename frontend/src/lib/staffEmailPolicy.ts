const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Validates a staff login email against the allowed domains returned by the backend.
 * Exact domain match only (no subdomains, no suffix spoofing, single '@' only).
 */
export function validateStaffEmail(rawEmail: string, allowedDomains: readonly string[]): string | undefined {
  const normalized = rawEmail.trim().toLowerCase()
  if (!normalized) return 'Vui lòng nhập email.'
  if (!EMAIL_PATTERN.test(normalized)) return 'Email không hợp lệ.'

  if (allowedDomains.length === 0) return undefined

  const atIndex = normalized.indexOf('@')
  if (atIndex <= 0 || atIndex !== normalized.lastIndexOf('@')) {
    return formatAllowedDomainsError(allowedDomains)
  }

  const domain = normalized.substring(atIndex + 1)
  if (!allowedDomains.includes(domain)) {
    return formatAllowedDomainsError(allowedDomains)
  }

  return undefined
}

export function formatAllowedDomainsError(allowedDomains: readonly string[]): string {
  const list = allowedDomains.map((domain) => `@${domain}`).join(', ')
  return `Email phải thuộc tên miền ${list}`
}
