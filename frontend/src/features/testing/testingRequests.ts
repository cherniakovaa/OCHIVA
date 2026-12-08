import { useEffect, useState } from 'react'
import { api } from '../../api/client'

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'The request could not be completed.'
}

export function usePage<T>(path: string) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ path: string; revision: number; data?: T; error?: string }>()
  useEffect(() => {
    const controller = new AbortController()
    api<T>(path, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setResult({ path, revision, data })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setResult({ path, revision, error: errorMessage(error) })
    })
    return () => controller.abort()
  }, [path, revision])
  const current = result?.path === path && result.revision === revision ? result : undefined
  return { data: current?.data, error: current?.error, loading: !current, reload: () => setRevision((value) => value + 1) }
}
