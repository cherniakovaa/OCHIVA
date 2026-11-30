import { useEffect, useState } from 'react'
import { getPersonalTasks } from '../../api/work'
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
    if (!url || workspaceId === null) return
    const controller = new AbortController()
    const token = localStorage.getItem('access_token')

    async function load(requestUrl: string, requestedWorkspace: number) {
      try {
        const [response, personalTasks] = await Promise.all([
          fetch(requestUrl, {
            signal: controller.signal,
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          }),
          getPersonalTasks(requestedWorkspace, token ?? '', controller.signal),
        ])
        if (!response.ok) throw new Error('Unable to load calendar deadlines.')
        const events: CalendarEvent[] = await response.json()
        for (const task of personalTasks) {
          if (!task.due_date || task.due_date < start || task.due_date > end) continue
          events.push({
            id: `personal-task-${task.id}`, type: 'task', title: task.title, date: task.due_date,
            project_id: null, project_name: 'Personal task', can_open_project: false,
            completed: task.status === 'Done', archived: false, status: task.status, priority: task.priority,
          })
        }
        events.sort((first, second) => first.date.localeCompare(second.date)
          || first.type.localeCompare(second.type) || first.title.localeCompare(second.title) || first.id.localeCompare(second.id))
        if (!controller.signal.aborted) setResult({ url: requestUrl, events })
      } catch {
        if (!controller.signal.aborted) setResult({ url: requestUrl, error: 'Unable to load calendar deadlines.' })
      }
    }

    void load(url, workspaceId)
    return () => controller.abort()
  }, [url, workspaceId, start, end, attempt])

  const current = result?.url === url ? result : null
  return {
    events: current?.events ?? [],
    error: current?.error,
    loading: url !== null && current === null,
    retry: () => { setResult(null); setAttempt((value) => value + 1) },
  }
}
