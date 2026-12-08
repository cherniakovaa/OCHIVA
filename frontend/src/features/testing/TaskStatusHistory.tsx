import { useEffect, useRef, useState } from 'react'
import { api } from '../../api/client'
import { downloadTaskAttachment } from '../../api/taskAttachments'
import './taskStatusHistory.css'

type Event = {
  id: number
  author: string
  old_status: string
  new_status: string
  reason: string | null
  attachment_id: number | null
  attachment_name: string | null
  created_at: string
}

const failedCheckHeading = /^[ \t]*(?:\*\*)?Failed check:(?:\*\*)?[ \t]*(\S.*)$/gim

function HistoryIcon({ kind }: { kind: 'feedback' | 'history' }) {
  return <svg className="task-history-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === 'feedback'
      ? <path d="M9 3h6m-5 0v7L5 18a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-8V3M8 15h8" />
      : <><path d="M3 11a9 9 0 1 1 2.4 7.1M3 6v5h5" /><path d="M12 7v5l3 2" /></>}
  </svg>
}

const statusClasses: Record<string, string> = {
  New: 'status-new',
  'In Progress': 'status-in-progress',
  'In Testing': 'status-in-testing',
  'Needs Fixes': 'status-needs-fixes',
  Done: 'status-done',
}

function StatusBadge({ status }: { status: string }) {
  return <span className="task-history-status"><span aria-hidden="true" className={statusClasses[status]} />{status}</span>
}

function EventMeta({ event }: { event: Event }) {
  const utc = /(?:Z|[+-]\d{2}:\d{2})$/.test(event.created_at) ? event.created_at : event.created_at + 'Z'
  return <span className="task-history-meta">
    {event.author} · <time dateTime={utc}>{new Date(utc).toLocaleString()}</time>
  </span>
}

export default function TaskStatusHistory({ taskPath, status }: { taskPath: string; status: string }) {
  const [events, setEvents] = useState<Event[]>()
  const [selectedId, setSelectedId] = useState<number>()
  const [error, setError] = useState('')
  const [downloadError, setDownloadError] = useState('')
  const [downloading, setDownloading] = useState<number>()
  const feedbackDetails = useRef<HTMLDetailsElement>(null)
  const feedbackSummary = useRef<HTMLElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    api<Event[]>(taskPath + '/status-history', { signal: controller.signal }).then((rows) => {
      if (!controller.signal.aborted) { setEvents(rows); setError('') }
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load task history.')
    })
    return () => controller.abort()
  }, [taskPath, status])

  async function download(attachmentId: number, filename: string) {
    setDownloading(attachmentId)
    setDownloadError('')
    try {
      const url = URL.createObjectURL(await downloadTaskAttachment(taskPath, attachmentId))
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (failure) {
      setDownloadError(failure instanceof Error ? failure.message : 'Could not download the attachment.')
    } finally {
      setDownloading(undefined)
    }
  }

  const returns = events?.filter((event) => event.new_status === 'Needs Fixes' && (event.reason || event.attachment_name)) ?? []
  const feedback = returns.find((event) => event.id === selectedId) ?? returns[0]
  const attachmentId = feedback?.attachment_id
  const attachmentName = feedback?.attachment_name
  const failedChecks = [...(feedback?.reason ?? '').matchAll(failedCheckHeading)].map((match) => match[1].trim())

  function viewFeedback(id: number) {
    setSelectedId(id)
    setDownloadError('')
    if (feedbackDetails.current) feedbackDetails.current.open = true
    feedbackSummary.current?.focus()
  }

  if (!events && !error) return null
  return <section className="task-history" aria-label="Task history">
    {error && <p role="alert" className="project-error">{error}</p>}
    {feedback && <details ref={feedbackDetails} className="task-history-disclosure">
      <summary ref={feedbackSummary}>
        <span>
          <span className="task-history-heading"><HistoryIcon kind="feedback" />Testing feedback</span>
          <span className="task-history-overview"><StatusBadge status={feedback.new_status} /></span>
          <EventMeta event={feedback} />
        </span>
      </summary>
      <div className="task-history-feedback-body">
        {failedChecks.length > 0 && <ul className="task-history-failed-checks" aria-label="Failed checklist items">
          {failedChecks.map((check, index) => <li key={index}><strong>Failed check:</strong> {check}</li>)}
        </ul>}
        {feedback.reason && <details className="task-history-full-report" key={feedback.id}>
          <summary>Full report</summary>
          <p>{feedback.reason}</p>
        </details>}
        <div className="task-history-attachments">
          <h3>Attachments</h3>
          {attachmentId != null && attachmentName
            ? <button type="button" className="button button-outline button-small" disabled={downloading !== undefined}
                onClick={() => void download(attachmentId, attachmentName)}>
                {downloading === attachmentId ? 'Downloading…' : attachmentName}
              </button>
            : <p>No attachments.</p>}
          {downloadError && <p role="alert" className="project-error">{downloadError}</p>}
        </div>
      </div>
    </details>}
    {events && <details className="task-history-disclosure">
      <summary><span className="task-history-heading"><HistoryIcon kind="history" />Status history ({events.length})</span></summary>
      {events.length === 0 ? <p className="task-history-empty">No status changes yet.</p> : <ol className="task-history-timeline">
        {events.map((event) => <li key={event.id}>
          <div className="task-history-transition">
            <strong>{event.old_status} <span aria-hidden="true">→</span><span className="task-history-sr-only"> to </span> {event.new_status}</strong>
            <StatusBadge status={event.new_status} />
          </div>
          <div className="task-history-event-detail">
            <EventMeta event={event} />
            {event.new_status === 'Needs Fixes' && (event.reason || event.attachment_name) &&
              <button type="button" className="task-history-link" onClick={() => viewFeedback(event.id)}>View feedback</button>}
          </div>
        </li>)}
      </ol>}
    </details>}
  </section>
}
