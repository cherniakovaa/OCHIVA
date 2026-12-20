import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'

export default function useAuthRequest() {
  const { pathname, search } = useLocation()
  const request = useRef<AbortController>(null)

  useEffect(() => () => request.current?.abort(), [pathname, search])

  return () => {
    request.current?.abort()
    request.current = new AbortController()
    return request.current.signal
  }
}
