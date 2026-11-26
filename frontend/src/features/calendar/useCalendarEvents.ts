import { useEffect, useState } from 'react'
import type { CalendarEvent } from './calendarTypes'

const apiBase = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

type Result =
  | { url: string; events: CalendarEvent[]; error?: never }
  | { url: string; events?: never; error: string }

export function useCalendarEvents(workspaceId: number | null, start: string, end: string) {
  const [result, setResult] = useState<Result | null>(null)
  const [attempt, setAttempt] = useState(0)
  const url = workspaceId === null ? null : `${apiBase}/api/workspaces/${workspaceId}/calendar?start=${start}&end=${end}`

  useEffect(() => {
    if (!url) return
    const controller = new AbortController()
    const token = localStorage.getItem('access_token')

    async function load(requestUrl: string) {
      try {
        const response = await fetch(requestUrl, {
          signal: controller.signal,
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        })
        if (!response.ok) throw new Error('Unable to load calendar deadlines.')
        const events: CalendarEvent[] = await response.json()
        if (!controller.signal.aborted) setResult({ url: requestUrl, events })
      } catch {
        if (!controller.signal.aborted) setResult({ url: requestUrl, error: 'Unable to load calendar deadlines.' })
      }
    }

    void load(url)
    return () => controller.abort()
  }, [url, attempt])

  const current = result?.url === url ? result : null
  return {
    events: current?.events ?? [],
    error: current?.error,
    loading: url !== null && current === null,
    retry: () => { setResult(null); setAttempt((value) => value + 1) },
  }
}
