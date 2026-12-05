import { useEffect, useState } from 'react'
import { Link, Navigate, Outlet } from 'react-router'
import { ApiError, getCurrentUser } from '../api/users'

type GateState = 'loading' | 'allowed' | 'onboarding' | 'login' | 'error'

export default function OnboardingAccessGate() {
  const [state, setState] = useState<GateState>('loading')
  const [error, setError] = useState('')

  useEffect(() => {
    const token = localStorage.getItem('access_token')
    if (!token) {
      setState('login')
      return
    }

    const controller = new AbortController()
    getCurrentUser(token, controller.signal).then((user) => {
      if (!controller.signal.aborted) {
        setState(user.onboarding_required && !user.onboarding_completed ? 'onboarding' : 'allowed')
      }
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      if (reason instanceof ApiError && (reason.status === 401 || reason.status === 403)) {
        setState('login')
        return
      }
      setError(reason instanceof Error ? reason.message : 'Could not verify your account state.')
      setState('error')
    })

    return () => controller.abort()
  }, [])

  if (state === 'loading') return <main role="status">Checking your account...</main>
  if (state === 'login') return <Navigate to="/login" replace />
  if (state === 'onboarding') return <Navigate to="/onboarding" replace />
  if (state === 'error') {
    return <main><p role="alert">{error}</p><Link to="/login">Go to login</Link></main>
  }
  return <Outlet />
}
