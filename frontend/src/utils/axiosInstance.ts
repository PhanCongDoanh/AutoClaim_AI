import axios, { isAxiosError } from 'axios'

/** Session JSON written by AuthContext (`token`, `email`, `fullName`, `roleName`). */
export const USER_STORAGE_KEY = 'autoclaim.user.v2'

function readStoredToken(): string | undefined {
  for (const storage of [localStorage, sessionStorage]) {
    try {
      const raw = storage.getItem(USER_STORAGE_KEY)
      if (!raw) continue
      const parsed: unknown = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object' || !('token' in parsed)) continue
      const token = (parsed as { token: unknown }).token
      if (typeof token === 'string' && token.length > 0) return token
    } catch {
      // Ignore corrupt JSON and try the other storage.
    }
  }
  return undefined
}

const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim()
const normalizedBaseUrl = rawBaseUrl ? rawBaseUrl.replace(/\/+$/, '') : '/api'

export const axiosInstance = axios.create({
  baseURL: normalizedBaseUrl,
  timeout: 60_000,
})

axiosInstance.interceptors.request.use((config) => {
  const token = readStoredToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

/** Fired on any 401 (deleted / disabled account, expired or invalid token); `AuthProvider` ends the session. */
export const SESSION_ENDED_EVENT = 'autoclaim:session-ended'

export const SESSION_ENDED_FALLBACK_MESSAGE = 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.'

const LOGIN_PATH = '/auth/login'

axiosInstance.interceptors.response.use(undefined, (error: unknown) => {
  // A wrong password on the login form is a 401 too: that one belongs to the form, not to the session
  if (isAxiosError(error) && error.response?.status === 401 && !error.config?.url?.endsWith(LOGIN_PATH)) {
    const data: unknown = error.response.data
    const message =
      data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
        ? data.message
        : SESSION_ENDED_FALLBACK_MESSAGE
    window.dispatchEvent(new CustomEvent<string>(SESSION_ENDED_EVENT, { detail: message }))
  }
  return Promise.reject(error)
})
