import { useCallback, useEffect, useRef, useState } from 'react'
import { Feedback, useNotify } from '../../components/feedback/Notifications'
import { ApiError } from '../../api/errors'
import ContextFields, { type WorkspaceOption } from './ContextFields'
import TimeHistory from './TimeHistory'
import {
  changeTimer, formatDuration, getTimer, notifyTimeTrackingChanged, openTimerEvent,
  timeTrackingChannelName, type TimerAction, type TimerState,
  type TrackingContext, unassigned,
} from './api'
import './timeTracking.css'

export default function WorkTimer({ token, workspaces }: { token: string; workspaces: WorkspaceOption[] }) {
  const notify = useNotify()
  const [snapshot, setSnapshot] = useState<{ timer: TimerState; receivedAt: number } | null>(null)
  const [tick, setTick] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [section, setSection] = useState<'timer' | 'history'>('timer')
  const [draft, setDraft] = useState(unassigned)
  const dialog = useRef<HTMLDialogElement>(null)
  const read = useRef<AbortController | null>(null)
  const writing = useRef(false)
  const startKey = useRef('')
  const channel = useRef<BroadcastChannel | null>(null)
  const timer = snapshot?.timer
  const running = timer?.status === 'running'
  const active = running || timer?.status === 'paused'
  const primary = running ? 'pause' : active ? 'resume' : 'start'
  const primaryLabel = running ? 'Pause' : active ? 'Resume' : 'Start'
  const extra = running && snapshot ? Math.max(0, tick - snapshot.receivedAt) / 1000 : 0
  const workTime = snapshot ? formatDuration(snapshot.timer.working_seconds + extra) : '—'

  const adopt = useCallback((state: TimerState) => {
    const now = performance.now()
    setSnapshot({ timer: state, receivedAt: now })
    setTick(now)
    setOffline(false)
  }, [])

  const sync = useCallback(async () => {
    if (writing.current) return
    read.current?.abort()
    const controller = new AbortController()
    read.current = controller
    try {
      const state = await getTimer(token, controller.signal)
      if (!controller.signal.aborted) adopt(state)
    } catch {
      if (!controller.signal.aborted) setOffline(true)
    }
  }, [adopt, token])

  useEffect(() => {
    void sync()
    const interval = window.setInterval(() => void sync(), 15000)
    const update = () => {
      void sync()
      notifyTimeTrackingChanged()
    }
    window.addEventListener('focus', update)
    window.addEventListener('online', update)
    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel(timeTrackingChannelName)
      channel.current.onmessage = update
    }
    return () => {
      read.current?.abort()
      window.clearInterval(interval)
      window.removeEventListener('focus', update)
      window.removeEventListener('online', update)
      channel.current?.close()
      channel.current = null
    }
  }, [sync])

  useEffect(() => {
    if (!running) return
    const interval = window.setInterval(() => setTick(performance.now()), 1000)
    return () => window.clearInterval(interval)
  }, [running])

  useEffect(() => {
    function openWithContext(event: Event) {
      setDraft((event as CustomEvent<TrackingContext>).detail)
      setSection('timer')
      if (dialog.current && !dialog.current.open) dialog.current.showModal()
      setDialogOpen(true)
    }
    window.addEventListener(openTimerEvent, openWithContext)
    return () => window.removeEventListener(openTimerEvent, openWithContext)
  }, [])

  async function act(action: TimerAction, useDraft = false) {
    if (!timer || writing.current || offline) return
    writing.current = true
    read.current?.abort()
    setBusy(true); setError('')
    try {
      if (action === 'start' && !startKey.current) startKey.current = crypto.randomUUID()
      const payload = action === 'start'
        ? { request_id: startKey.current, context: useDraft ? draft : unassigned }
        : {
          session_id: timer.session_id, version: timer.version,
          ...(action === 'switch-context' || (action === 'resume' && useDraft) ? { context: draft } : {}),
        }
      const result = await changeTimer(token, action, payload)
      adopt(result)
      if (action === 'start') startKey.current = ''
      setDraft(result.context ?? unassigned)
      channel.current?.postMessage('changed')
      notifyTimeTrackingChanged()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not change the timer.')
      notify({
        variant: reason instanceof ApiError && reason.status === 409 ? 'warning' : 'error',
        title: action === 'switch-context' ? 'Unable to change tracking context' : `Unable to ${action} timer`,
        message: reason instanceof Error ? reason.message : undefined,
      })
    } finally {
      writing.current = false
      setBusy(false)
      void sync()
    }
  }

  function open() {
    setDraft(timer?.context ?? unassigned)
    setSection('timer')
    dialog.current?.showModal()
    setDialogOpen(true)
  }

  const workspace = workspaces.find(item => item.id === timer?.context?.workspace_id)?.name
  return <>
    <div className="work-timer">
      <button className="time-tracking-trigger" type="button" onClick={open} aria-haspopup="dialog">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.2 2" />
        </svg>
        <span className="timer-label">Work time</span><strong>{workTime}</strong>
        {(offline || error) && <span aria-label="Timer needs attention">!</span>}
      </button>
      <button className={`timer-toggle${running ? ' is-running' : ''}`} type="button"
        disabled={!timer || busy || offline} aria-label={`${primaryLabel} work timer`} title={`${primaryLabel} timer`}
        onClick={() => void act(primary)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          {running ? <path d="M8 5h3v14H8zM15 5h3v14h-3z" /> : <path d="m8 5 11 7-11 7z" />}
        </svg>
      </button>
    </div>
    <dialog ref={dialog} className="project-dialog time-tracking-dialog" aria-labelledby="time-tracking-title"
      onClose={() => setDialogOpen(false)}>
      <header className="time-tracking-header">
        <h2 id="time-tracking-title">Work time</h2>
        <button className="icon-button" type="button" aria-label="Close" onClick={() => dialog.current?.close()}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      </header>
      {dialogOpen && <div className="time-tracking-content">
        <div className="settings-actions">
          <button type="button" className="button button-outline" aria-pressed={section === 'timer'} onClick={() => setSection('timer')}>Timer</button>
          <button type="button" className="button button-outline" aria-pressed={section === 'history'} onClick={() => setSection('history')}>History</button>
        </div>
        {offline && <Feedback variant="warning">Could not reach the server. Displayed time may be out of date.</Feedback>}
        {section === 'timer' ? <div className="settings-form">
          <div className="time-tracking-heading">
            <strong>{workTime}</strong>
            <span>{timer?.status === 'paused' ? 'Paused' : running ? 'Running' : timer?.status === 'completed' ? 'Stopped' : 'Ready'}</span>
          </div>
          {timer?.context && <p className="settings-note">
            Tracking: {[workspace, timer.context_label].filter(Boolean).join(' · ') || 'Unassigned'}
            {timer.context_label && ` · ${formatDuration(timer.context_working_seconds + extra)} in this session`}
          </p>}
          <ContextFields token={token} workspaces={workspaces} value={draft} onChange={setDraft} disabled={busy || offline} />
          <div className="settings-actions">
            <button type="button" className="button button-primary" disabled={!timer || busy || offline} onClick={() => void act(primary, true)}>{primaryLabel}</button>
            {active && <>
              <button type="button" className="button button-outline" disabled={busy || offline} onClick={() => void act('switch-context', true)}>Apply context</button>
              <button type="button" className="button button-outline" disabled={busy || offline} onClick={() => void act('stop')}>Stop</button>
            </>}
          </div>
        </div> : <TimeHistory token={token} workspaces={workspaces} onChanged={() => {
          void sync()
          channel.current?.postMessage('changed')
          notifyTimeTrackingChanged()
        }} />}
      </div>}
    </dialog>
  </>
}
