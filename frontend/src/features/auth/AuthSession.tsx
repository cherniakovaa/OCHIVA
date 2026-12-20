import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { ApiError, getCurrentUser, type ApiUser } from '../../api/users'

const TOKEN_KEY = 'access_token'

type Session =
  | { status: 'anonymous' }
  | { status: 'checking'; token: string }
  | { status: 'authenticated'; token: string; user: ApiUser }
  | { status: 'error'; token: string; message: string }

const anonymous = { status: 'anonymous' } as const

function storedSession(): Session {
  const token = localStorage.getItem(TOKEN_KEY)
  return token ? { status: 'checking', token } : anonymous
}

const SessionContext = createContext<{
  session: Session
  signIn: (token: string, user: ApiUser) => void
  signOut: () => void
  updateUser: (token: string, user: Partial<ApiUser>) => void
} | null>(null)

export function AuthSessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState(storedSession)

  const signOut = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem('ochiva_active_workspace')
    localStorage.removeItem('ochiva_workspaces')
    setSession(anonymous)
  }, [])

  const signIn = useCallback((token: string, user: ApiUser) => {
    localStorage.setItem(TOKEN_KEY, token)
    setSession({ status: 'authenticated', token, user })
  }, [])

  const updateUser = useCallback((token: string, user: Partial<ApiUser>) => {
    setSession((current) => current.status === 'authenticated' && current.token === token
      ? { ...current, user: { ...current.user, ...user } }
      : current)
  }, [])

  useEffect(() => {
    function syncStoredSession() {
      const next = storedSession()
      setSession((current) => {
        const currentToken = current.status === 'anonymous' ? null : current.token
        const nextToken = next.status === 'anonymous' ? null : next.token
        return currentToken === nextToken ? current : next
      })
    }

    function onStorage(event: StorageEvent) {
      if (event.key === TOKEN_KEY || event.key === null) syncStoredSession()
    }

    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', syncStoredSession)
    syncStoredSession()
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', syncStoredSession)
    }
  }, [])

  useEffect(() => {
    if (session.status !== 'checking') return

    const { token } = session
    const controller = new AbortController()
    const isCurrent = () => !controller.signal.aborted && localStorage.getItem(TOKEN_KEY) === token

    getCurrentUser(token, controller.signal).then((user) => {
      if (isCurrent()) setSession({ status: 'authenticated', token, user })
    }).catch((reason: unknown) => {
      if (!isCurrent()) return
      if (reason instanceof ApiError && (reason.status === 401 || reason.status === 403)) {
        signOut()
      } else {
        const message = reason instanceof Error ? reason.message : 'Could not verify your account state.'
        setSession({ status: 'error', token, message })
      }
    })

    return () => controller.abort()
  }, [session, signOut])

  return <SessionContext.Provider value={{ session, signIn, signOut, updateUser }}>{children}</SessionContext.Provider>
}

export function useAuthSession() {
  const context = useContext(SessionContext)
  if (!context) throw new Error('AuthSessionProvider is required.')
  return context
}

export function needsOnboarding(user: ApiUser) {
  return user.onboarding_required && !user.onboarding_completed
}
