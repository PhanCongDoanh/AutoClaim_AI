import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { authService } from '@/services/authService'
import { ROLE_NAME_VALUES } from '@/types'
import { SESSION_ENDED_EVENT, SESSION_ENDED_FALLBACK_MESSAGE, USER_STORAGE_KEY } from '@/utils/axiosInstance'
import { AuthContext, type AuthContextValue, type User } from './auth'

export type { Role, User } from './auth'

function isUser(value: unknown): value is User {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.email === 'string' &&
    typeof candidate.fullName === 'string' &&
    typeof candidate.token === 'string' &&
    candidate.token.length > 0 &&
    (ROLE_NAME_VALUES as readonly unknown[]).includes(candidate.roleName)
  )
}

/** "Remember me" keeps the session in localStorage; otherwise it ends with the browser tab. */
function readStoredUser(): User | null {
  for (const storage of [localStorage, sessionStorage]) {
    try {
      const parsed: unknown = JSON.parse(storage.getItem(USER_STORAGE_KEY) ?? 'null')
      if (isUser(parsed)) return parsed
    } catch {
      storage.removeItem(USER_STORAGE_KEY)
    }
  }
  return null
}

function clearStoredUser() {
  localStorage.removeItem(USER_STORAGE_KEY)
  sessionStorage.removeItem(USER_STORAGE_KEY)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(readStoredUser)

  const login = useCallback(async (email: string, password: string, remember: boolean) => {
    const loggedIn = await authService.login(email, password)
    clearStoredUser()
    ;(remember ? localStorage : sessionStorage).setItem(USER_STORAGE_KEY, JSON.stringify(loggedIn))
    setUser(loggedIn)
    return loggedIn
  }, [])

  const logout = useCallback(() => {
    clearStoredUser()
    setUser(null)
  }, [])

  // Any 401 from the API (account deleted, token expired / invalid): drop the session; ProtectedRoute then sends the
  // user to /login. One toast even when several requests fail at once.
  useEffect(() => {
    function handleSessionEnded(event: Event) {
      const message = event instanceof CustomEvent && typeof event.detail === 'string' ? event.detail : null
      clearStoredUser()
      setUser(null)
      toast.error(message || SESSION_ENDED_FALLBACK_MESSAGE, { id: 'session-ended' })
    }
    window.addEventListener(SESSION_ENDED_EVENT, handleSessionEnded)
    return () => window.removeEventListener(SESSION_ENDED_EVENT, handleSessionEnded)
  }, [])

  const value = useMemo<AuthContextValue>(() => ({ user, login, logout }), [user, login, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
