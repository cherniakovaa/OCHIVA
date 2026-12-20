import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'

export default function AuthRedirect({ to, state }: { to: string; state?: unknown }) {
  const navigate = useNavigate()
  const { key } = useLocation()
  const redirected = useRef<{ key: string; to: string }>(null)

  useEffect(() => {
    if (redirected.current?.key === key && redirected.current.to === to) return
    redirected.current = { key, to }
    navigate(to, { replace: true, state })
  }, [key, navigate, state, to])

  return null
}
