import ValidatedForm from '../../components/feedback/ValidatedForm'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import DatePicker from '../../components/DatePicker'
import { Feedback, useNotify } from '../../components/feedback/Notifications'
import { clearFieldFeedback, showApiFieldFeedback, showFieldFeedback } from '../../components/feedback/formValidation'
import { ApiError } from '../../api/errors'
import ContextFields, { type WorkspaceOption } from './ContextFields'
import {
  formatDuration, getTimeEntries, getTimeRevisions, saveTimeEntry, type TimeEntry,
  type TimeRevision, type TrackingContext, unassigned, voidTimeEntry,
} from './api'

const twoDigits = (value: number) => String(value).padStart(2, '0')
const hours = Array.from({ length: 24 }, (_, hour) => twoDigits(hour))
const minutes = Array.from({ length: 60 }, (_, minute) => twoDigits(minute))
const dateTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' })

type EntryDateTime = { date: string; hour: string; minute: string }

function localMinute(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 16)
}

function dateTimeFields(timestamp?: string | null): EntryDateTime {
  if (!timestamp) return { date: '', hour: '', minute: '' }
  const [date, time] = localMinute(new Date(timestamp)).split('T')
  const [hour, minute] = time.split(':')
  return { date, hour, minute }
}

function entryTimestamp({ date, hour, minute }: EntryDateTime, original?: string | null) {
  if (!date || !hour || !minute) return null
  const value = `${date}T${hour}:${minute}`
  // Keep the original instant when editing other fields of an existing entry.
  if (original && localMinute(new Date(original)) === value) return new Date(original)
  const parsed = new Date(value)
  return Number.isFinite(parsed.getTime()) && localMinute(parsed) === value ? parsed : null
}

function when(value: string) {
  return dateTimeFormat.format(new Date(value))
}

function EntryDateTimeFields({ label, name, value, onChange, disabled }: {
  label: string
  name: string
  value: EntryDateTime
  onChange: (value: EntryDateTime) => void
  disabled: boolean
}) {
  return <fieldset className="time-entry-datetime" onChange={event => {
    const dateField = event.currentTarget.querySelector<HTMLElement>('[data-field]')
    if (dateField) clearFieldFeedback(dateField)
  }}>
    <legend>{label}</legend>
    <DatePicker label="Date" value={value.date} disabled={disabled} validationKey={name} required
      onChange={date => onChange({ ...value, date: date ?? '' })} />
    <div className="time-entry-clock">
      <label className="settings-field">Hour
        <select required data-required-message="Select an hour." disabled={disabled} value={value.hour} onChange={event => onChange({ ...value, hour: event.currentTarget.value })}>
          <option value="">HH</option>
          {hours.map(hour => <option key={hour} value={hour}>{hour}</option>)}
        </select>
      </label>
      <label className="settings-field">Minute
        <select required data-required-message="Select a minute." disabled={disabled} value={value.minute} onChange={event => onChange({ ...value, minute: event.currentTarget.value })}>
          <option value="">MM</option>
          {minutes.map(minute => <option key={minute} value={minute}>{minute}</option>)}
        </select>
      </label>
    </div>
  </fieldset>
}

function entryContext(entry: TimeEntry): TrackingContext {
  return {
    workspace_id: entry.workspace_id, project_id: entry.project_id,
    task_id: entry.task_id, personal_task_id: entry.personal_task_id,
  }
}

export default function TimeHistory({ token, workspaces, onChanged }: {
  token: string
  workspaces: WorkspaceOption[]
  onChanged: () => void
}) {
  const notify = useNotify()
  const [entries, setEntries] = useState<TimeEntry[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [mode, setMode] = useState<'create' | 'edit' | 'void' | null>(null)
  const [editing, setEditing] = useState<TimeEntry | null>(null)
  const [context, setContext] = useState(unassigned)
  const [start, setStart] = useState(() => dateTimeFields())
  const [end, setEnd] = useState(() => dateTimeFields())
  const [description, setDescription] = useState('')
  const [reason, setReason] = useState('')
  const [revisionEntry, setRevisionEntry] = useState<number | null>(null)
  const [revisions, setRevisions] = useState<TimeRevision[]>([])
  const [revisionMore, setRevisionMore] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const requestId = useRef('')

  useEffect(() => {
    const controller = new AbortController()
    getTimeEntries(token, undefined, controller.signal).then(result => {
      if (!controller.signal.aborted) { setEntries(result); setHasMore(result.length === 25) }
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load time entries.')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [token])

  function openForm(next: 'create' | 'edit' | 'void', entry: TimeEntry | null = null) {
    setMode(next); setEditing(entry); setError(''); setReason('')
    setContext(entry ? entryContext(entry) : unassigned)
    setStart(dateTimeFields(entry?.started_at))
    setEnd(dateTimeFields(entry?.ended_at))
    setDescription(entry?.description ?? '')
    requestId.current = crypto.randomUUID()
  }

  async function refresh(more = false) {
    const result = await getTimeEntries(token, more ? entries.at(-1)?.id : undefined)
    setEntries(current => more ? [...current, ...result] : result)
    setHasMore(result.length === 25)
  }

  async function mutate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    setError(''); setBusy(true)
    try {
      if (mode === 'void' && editing) {
        await voidTimeEntry(token, editing, reason)
      } else {
        const from = entryTimestamp(start, editing?.started_at)
        const to = entryTimestamp(end, editing?.ended_at)
        if (!from || !to) {
          if (!to) showFieldFeedback(form, 'ended_at', 'Choose a valid end date and time.')
          if (!from) showFieldFeedback(form, 'started_at', 'Choose a valid start date and time.')
          return
        }
        if (from >= to) {
          showFieldFeedback(form, 'ended_at', 'The end time must be after the start time.')
          return
        }
        await saveTimeEntry(token, {
          context, started_at: from.toISOString(), ended_at: to.toISOString(), description: description.trim() || null,
        }, editing, requestId.current, reason)
      }
      notify({ variant: 'success', title: mode === 'void' ? 'Time entry voided' : 'Time entry saved' })
      setMode(null); setRevisionEntry(null)
      onChanged()
      try { await refresh() }
      catch { setError('Your change was saved, but the history could not be refreshed.') }
    } catch (reason) {
      if (!showApiFieldFeedback(form, reason)) {
        notify({
          variant: reason instanceof ApiError && reason.status === 409 ? 'warning' : 'error',
          title: mode === 'void' ? 'Unable to void time entry' : 'Unable to save time entry',
          message: reason instanceof Error ? reason.message : undefined,
        })
      }
    }
    finally { setBusy(false) }
  }

  async function loadRevisions(id: number, more = false) {
    setError(''); setBusy(true)
    try {
      const result = await getTimeRevisions(token, id, more ? revisions.at(-1)?.id : undefined)
      setRevisions(current => more ? [...current, ...result] : result)
      setRevisionMore(result.length === 25)
      setRevisionEntry(id)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load revision history.') }
    finally { setBusy(false) }
  }

  return <section className="time-history" aria-labelledby="time-history-title">
    <h3 id="time-history-title">Time history</h3>
    <div className="settings-actions">
      <button className="button button-outline" type="button" disabled={busy} onClick={() => openForm('create')}>Add time manually</button>
    </div>
    {error && <Feedback>{error}</Feedback>}
    {mode && <ValidatedForm className="settings-form" onSubmit={event => void mutate(event)}>
      {mode === 'void' ? <p>Void this entry? Its history will be retained and it will be excluded from totals.</p> : <>
        <ContextFields token={token} workspaces={workspaces} value={context} onChange={setContext} disabled={busy} />
        <div className="settings-two-columns">
          <EntryDateTimeFields label="Start (local time)" name="started_at" value={start} onChange={setStart} disabled={busy} />
          <EntryDateTimeFields label="End (local time)" name="ended_at" value={end} onChange={setEnd} disabled={busy} />
        </div>
        <label className="settings-field">Description<textarea name="description" rows={2} maxLength={1000} value={description} disabled={busy} onChange={event => setDescription(event.currentTarget.value)} /></label>
      </>}
      {mode !== 'create' && <label className="settings-field">Reason (optional)<textarea rows={2} maxLength={1000} value={reason} disabled={busy} onChange={event => setReason(event.currentTarget.value)} /></label>}
      <div className="settings-actions">
        <button className="button button-outline" type="button" disabled={busy} onClick={() => setMode(null)}>Cancel</button>
        <button className={`button ${mode === 'void' ? 'button-danger' : 'button-primary'}`} type="submit" disabled={busy}>{mode === 'void' ? 'Void entry' : 'Save entry'}</button>
      </div>
    </ValidatedForm>}
    {loading && <p role="status">Loading time history…</p>}
    {!loading && !entries.length && !error && <p>No time recorded yet.</p>}
    {entries.length > 0 && <ul className="time-entry-list">
      {entries.map(entry => <li key={entry.id}>
        <strong>{entry.context_label ?? workspaces.find(item => item.id === entry.workspace_id)?.name ?? 'Unassigned'}</strong>
        <span>{when(entry.started_at)} · {entry.entry_type === 'break' ? 'Break' : entry.source === 'manual' ? 'Manual work' : 'Timer work'}
          {' · '}{entry.ended_at ? formatDuration(Math.max(0, (Date.parse(entry.ended_at) - Date.parse(entry.started_at)) / 1000)) : 'Open'}{entry.voided_at && ' · Voided'}
        </span>
        {entry.description && <span>{entry.description}</span>}
        <div className="settings-actions">
          {entry.ended_at && !entry.voided_at && entry.entry_type === 'work' && <>
            {entry.source === 'manual' && <button className="button button-outline button-small" disabled={busy} onClick={() => openForm('edit', entry)}>Edit</button>}
            <button className="button button-danger button-small" disabled={busy} onClick={() => openForm('void', entry)}>Void</button>
          </>}
          {entry.ended_at && entry.entry_type === 'work' && <button className="button button-outline button-small" disabled={busy}
            onClick={() => revisionEntry === entry.id ? setRevisionEntry(null) : void loadRevisions(entry.id)}>Revisions</button>}
        </div>
        {revisionEntry === entry.id && <div>
          {revisions.length === 0 && <p>No revisions.</p>}
          {revisions.map(revision => <div key={revision.id} className="time-revision">
            <strong>{revision.action === 'void' ? 'Voided' : 'Corrected'} · {when(revision.changed_at)}</strong>
            <span>Before: {when(revision.previous_values.started_at)} to {when(revision.previous_values.ended_at!)}</span>
            <span>After: {when(revision.new_values.started_at)} to {when(revision.new_values.ended_at!)}</span>
            {revision.previous_values.description !== revision.new_values.description && <span>Description: {revision.previous_values.description || 'Empty'} → {revision.new_values.description || 'Empty'}</span>}
            {revision.previous_values.context_label !== revision.new_values.context_label && <span>Context: {revision.previous_values.context_label || 'Unassigned'} → {revision.new_values.context_label || 'Unassigned'}</span>}
            {revision.reason && <span>Reason: {revision.reason}</span>}
          </div>)}
          {revisionMore && <button type="button" className="button button-outline button-small" disabled={busy} onClick={() => void loadRevisions(entry.id, true)}>More revisions</button>}
        </div>}
      </li>)}
    </ul>}
    {hasMore && <button className="button button-outline" type="button" disabled={busy} onClick={async () => {
      setBusy(true); setError('')
      try { await refresh(true) }
      catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load more entries.') }
      finally { setBusy(false) }
    }}>Load more entries</button>}
  </section>
}
