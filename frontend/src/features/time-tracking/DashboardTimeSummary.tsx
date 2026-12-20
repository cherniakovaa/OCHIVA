import { useEffect, useState } from 'react'
import { Feedback } from '../../components/feedback/Notifications'
import { formatDuration, getTimeSummary, timeTrackingChangedEvent } from './api'

export type TodayTimeSummaryState =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'ready'; workingSeconds: number }
  | { status: 'error'; message: string }

export function todayRange(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return { start: start.toISOString(), end: end.toISOString() }
}

export function useTodayTimeSummary(token: string | null) {
  const [state, setState] = useState<TodayTimeSummaryState>({ status: 'loading' })
  const [retryToken, setRetryToken] = useState(0)

  useEffect(() => {
    if (!token) {
      setState({ status: 'error', message: 'Your session has expired. Please sign in again.' })
      return
    }

    let active = true
    let controller: AbortController | null = null
    const refresh = () => {
      controller?.abort()
      const current = new AbortController()
      controller = current
      setState({ status: 'loading' })
      const range = todayRange()
      void getTimeSummary(token, range.start, range.end, current.signal)
        .then((summary) => {
          if (!active || current.signal.aborted) return
          setState(summary.working_seconds > 0
            ? { status: 'ready', workingSeconds: summary.working_seconds }
            : { status: 'empty' })
        })
        .catch((reason: unknown) => {
          if (!active || current.signal.aborted) return
          setState({
            status: 'error',
            message: reason instanceof Error ? reason.message : 'Could not load today’s work time.',
          })
        })
    }

    refresh()
    window.addEventListener(timeTrackingChangedEvent, refresh)
    return () => {
      active = false
      controller?.abort()
      window.removeEventListener(timeTrackingChangedEvent, refresh)
    }
  }, [token, retryToken])

  return { state, retry: () => setRetryToken((value) => value + 1) }
}

export default function DashboardTimeSummary({ token }: { token: string | null }) {
  const { state, retry } = useTodayTimeSummary(token)
  return (
    <section className="panel future-dashboard-card" aria-label="Work time" aria-busy={state.status === 'loading'}>
      <span className="panel-kicker">Personal tracking</span>
      <span className="future-card-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.2 2" />
        </svg>
      </span>
      <h2>Work time</h2>
      {state.status === 'loading' && <p className="dashboard-summary-status" role="status">Loading today’s work time…</p>}
      {state.status === 'empty' && <p className="dashboard-summary-status">No work time recorded today.</p>}
      {state.status === 'ready' && <p className="dashboard-summary-status">Today <strong>{formatDuration(state.workingSeconds)}</strong></p>}
      {state.status === 'error' && <Feedback>
        <p>{state.message}</p>
        <button className="button button-outline button-small" type="button" onClick={retry}>Try again</button>
      </Feedback>}
    </section>
  )
}
