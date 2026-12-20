import { request } from '../../api/users'

export type TrackingContext = {
  workspace_id: number | null
  project_id: number | null
  task_id: number | null
  personal_task_id: number | null
}

export const unassigned: TrackingContext = {
  workspace_id: null, project_id: null, task_id: null, personal_task_id: null,
}

export const openTimerEvent = 'ochiva:open-work-timer'
export const timeTrackingChannelName = 'ochiva-time-tracking'
export const timeTrackingChangedEvent = 'ochiva:time-tracking-changed'

export function notifyTimeTrackingChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(timeTrackingChangedEvent))
}

export function openTimerFor(context: TrackingContext) {
  window.dispatchEvent(new CustomEvent(openTimerEvent, { detail: context }))
}

export type TimerState = {
  server_time: string
  session_id: number | null
  version: number | null
  status: 'idle' | 'running' | 'paused' | 'completed'
  working_seconds: number
  context_working_seconds: number
  context: TrackingContext | null
  context_label: string | null
}

export type TimeEntry = TrackingContext & {
  id: number
  version: number
  context_label: string | null
  started_at: string
  ended_at: string | null
  source: 'manual' | 'timer'
  entry_type: 'work' | 'break'
  description: string | null
  voided_at: string | null
}

export type TimeRevision = {
  id: number
  changed_at: string
  action: 'correct' | 'void'
  previous_values: TimeEntry
  new_values: TimeEntry
  reason: string | null
}

export type TimeSummary = {
  working_seconds: number
  break_seconds: number
  timer_seconds: number
  manual_seconds: number
  unassigned_task_seconds: number
  buckets: { date: string; working_seconds: number; break_seconds: number }[]
}

export type ManualEntry = {
  context: TrackingContext
  started_at: string
  ended_at: string
  description: string | null
}

export type TimerAction = 'start' | 'pause' | 'resume' | 'stop' | 'switch-context'
const base = '/api/time-tracking'

export function getTimer(token: string, signal?: AbortSignal) {
  return request<TimerState>(`${base}/current`, token, { signal })
}

export function changeTimer(token: string, action: TimerAction, payload: object) {
  return request<TimerState>(`${base}/${action}`, token, { method: 'POST', body: JSON.stringify(payload) })
}

export function getTimeEntries(token: string, before?: number, signal?: AbortSignal) {
  return request<TimeEntry[]>(`${base}/entries${before ? `?before_id=${before}` : ''}`, token, { signal })
}

export function saveTimeEntry(token: string, entry: ManualEntry, editing: TimeEntry | null, requestId: string, reason: string) {
  return request<TimeEntry>(`${base}/entries${editing ? `/${editing.id}` : ''}`, token, {
    method: editing ? 'PATCH' : 'POST',
    body: JSON.stringify(editing ? { ...entry, version: editing.version, reason } : { ...entry, request_id: requestId }),
  })
}

export function voidTimeEntry(token: string, entry: TimeEntry, reason: string) {
  return request<TimeEntry>(`${base}/entries/${entry.id}/void`, token, {
    method: 'POST', body: JSON.stringify({ version: entry.version, reason }),
  })
}

export function getTimeRevisions(token: string, id: number, before?: number) {
  return request<TimeRevision[]>(`${base}/entries/${id}/revisions${before ? `?before_id=${before}` : ''}`, token)
}

export function getTimeSummary(token: string, start: string, end: string, signal?: AbortSignal) {
  const query = new URLSearchParams({
    start,
    end,
    scope: 'personal',
    timezone_name: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  })
  return request<TimeSummary>(`${base}/summary?${query}`, token, { signal })
}

export function formatDuration(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60]
    .map(value => String(value).padStart(2, '0')).join(':')
}
