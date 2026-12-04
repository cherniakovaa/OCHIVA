import { Feedback, useNotify } from './feedback/Notifications'
import { showApiFieldFeedback, showFieldFeedback } from './feedback/formValidation'
import ValidatedForm from './feedback/ValidatedForm'
import { type FormEvent, useEffect, useState } from 'react'
import { api } from '../api/client'
import { formatWorkMinutes } from '../api/work'
import { getDateKey } from '../features/calendar/calendarUtils'
import DatePicker from './DatePicker'
import { formatTaskDate } from './ProjectTaskBoard'

type Comment = { id: number; author: string; body: string; created_at: string }
type TimeEntry = { id: number; duration_minutes: number; work_date: string; description: string | null }

export default function TaskActivity({ path, projectTask, canRecordTime }: {
  path: string
  projectTask: boolean
  canRecordTime: boolean
}) {
  const notify = useNotify()
  const [comments, setComments] = useState<Comment[] | null>(null)
  const [entries, setEntries] = useState<TimeEntry[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [pending, setPending] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const read = async () => {
      setLoadError('')
      try {
        const [nextComments, nextEntries] = await Promise.all([
          projectTask ? api<Comment[]>(`${path}/comments`, { signal: controller.signal }) : Promise.resolve([]),
          api<TimeEntry[]>(`${path}/time-entries`, { signal: controller.signal }),
        ])
        if (!controller.signal.aborted) {
          setComments(nextComments)
          setEntries(nextEntries)
        }
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : 'Could not load activity.')
      }
    }
    void read()
    return () => controller.abort()
  }, [path, projectTask, revision])

  async function submit(event: FormEvent<HTMLFormElement>, type: 'comments' | 'time-entries') {
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const comment = String(fields.get('body') ?? '').trim()
    if (type === 'comments' && !comment) {
      showFieldFeedback(form, 'body', 'Enter a comment.')
      return
    }
    if (type === 'time-entries' && !fields.get('work_date')) {
      showFieldFeedback(form, 'work_date', 'Choose the work date.')
      return
    }
    const data = type === 'comments' ? { body: comment } : {
      duration_minutes: Number(fields.get('duration_minutes')),
      work_date: fields.get('work_date'),
      description: String(fields.get('description') ?? '').trim() || null,
    }
    setPending(true)
    setSaveError('')
    try {
      await api(`${path}/${type}`, { method: 'POST', body: JSON.stringify(data) })
      form.reset()
      setRevision((value) => value + 1)
      notify({ variant: 'success', title: type === 'comments' ? 'Comment added' : 'Time recorded' })
    } catch (error) {
      if (showApiFieldFeedback(form, error)) return
      setSaveError(error instanceof Error ? error.message : 'Could not save activity.')
    } finally {
      setPending(false)
    }
  }

  return <>
    {loadError && <Feedback><p>{loadError}</p><button className="button button-outline button-small" type="button" onClick={() => setRevision((value) => value + 1)}>Try again</button></Feedback>}
    {saveError && <Feedback>{saveError}</Feedback>}
    {projectTask && <section className="task-activity" aria-label="Comments">
      <h3>Comments</h3>
      {comments === null && !loadError && <p role="status">Loading comments…</p>}
      {comments?.length === 0 && <p>No comments yet.</p>}
      {!!comments?.length && <ul>{comments.map((comment) => <li key={comment.id}><strong>{comment.author}</strong><time dateTime={comment.created_at}>{formatTaskDate(comment.created_at)}</time><p>{comment.body}</p></li>)}</ul>}
      <ValidatedForm onSubmit={(event) => void submit(event, 'comments')}>
        <label htmlFor="task-comment">Comment</label>
        <textarea id="task-comment" name="body" maxLength={2000} required disabled={pending} />
        <button className="button button-outline button-small" type="submit" disabled={pending}>Add comment</button>
      </ValidatedForm>
    </section>}
    <section className="task-activity" aria-label="My recorded time">
      <h3>My recorded time {entries?.length ? `· ${formatWorkMinutes(entries.reduce((sum, entry) => sum + entry.duration_minutes, 0))}` : ''}</h3>
      {entries === null && !loadError && <p role="status">Loading recorded time…</p>}
      {entries?.length === 0 && <p>No time recorded.</p>}
      {!!entries?.length && <ul>{entries.map((entry) => <li key={entry.id}><strong>{formatWorkMinutes(entry.duration_minutes)}</strong><time dateTime={entry.work_date}>{formatTaskDate(entry.work_date)}</time>{entry.description && <p>{entry.description}</p>}</li>)}</ul>}
      {canRecordTime && <ValidatedForm onSubmit={(event) => void submit(event, 'time-entries')}>
        <label htmlFor="task-duration">Minutes worked</label>
        <input id="task-duration" name="duration_minutes" type="number" min={1} max={1440} required disabled={pending} />
        <DatePicker name="work_date" label="Work date" defaultValue={getDateKey(new Date())} disabled={pending} required />
        <label htmlFor="task-time-note">Description (optional)</label>
        <textarea id="task-time-note" name="description" maxLength={500} disabled={pending} />
        <button className="button button-outline button-small" type="submit" disabled={pending}>Record time</button>
      </ValidatedForm>}
    </section>
  </>
}
