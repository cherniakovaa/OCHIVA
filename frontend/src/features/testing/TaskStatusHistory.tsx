import { useEffect, useRef, useState } from 'react'
import { api } from '../../api/client'
import { downloadTaskAttachment } from '../../api/taskAttachments'
import { Feedback } from '../../components/feedback/Notifications'
import { ResultBadge } from './TestingSessions'
import './taskStatusHistory.css'

type Event = {
  id: number
  author: string
  old_status: string
  new_status: string
  reason: string | null
  testing_session_id: number | null
  attachment_id: number | null
  attachment_name: string | null
  created_at: string
}

type Review = {
  id: number
  status: 'Passed' | 'Failed' | 'Blocked'
  checklist_name: string
  tester_name: string
  checks_passed: number
  checks_total: number
  completed_at: string
}

type ReviewEntry = { key: string; date: string; review?: Review; feedback?: Event }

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

function utcTimestamp(date: string) {
  return /(?:Z|[+-]\d{2}:\d{2})$/.test(date) ? date : date + 'Z'
}

function HistoryMeta({ author, date }: { author: string; date: string }) {
  const utc = utcTimestamp(date)
  return <span className="task-history-meta">
    {author} · <time dateTime={utc}>{new Date(utc).toLocaleString()}</time>
  </span>
}

function ReviewSummary({ entry }: { entry: ReviewEntry }) {
  const { review, feedback } = entry
  if (!review && !feedback) return null
  return <>
    <span className="task-history-overview">
      {review ? <>
        <ResultBadge result={review.status} />
        <span>{review.checklist_name}</span>
        <span className="task-history-check-count">{review.checks_passed} / {review.checks_total} checks passed</span>
      </> : feedback && <StatusBadge status={feedback.new_status} />}
    </span>
    <HistoryMeta author={review?.tester_name ?? feedback?.author ?? ''} date={entry.date} />
  </>
}

export default function TaskStatusHistory({ taskPath, status, activityRevision, feedbackSelection, onViewFeedback }: {
  taskPath: string
  status: string
  activityRevision: number
  feedbackSelection?: { id: number }
  onViewFeedback: (id: number) => void
}) {
  const [events, setEvents] = useState<Event[]>()
  const [reviews, setReviews] = useState<Review[]>([])
  const [reviewsError, setReviewsError] = useState('')
  const [error, setError] = useState('')
  const [downloadError, setDownloadError] = useState('')
  const [downloading, setDownloading] = useState<number>()
  const feedbackDetails = useRef<HTMLDetailsElement>(null)
  const fullReport = useRef<HTMLDetailsElement>(null)
  const returnHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    api<Event[]>(taskPath + '/status-history', { signal: controller.signal }).then((rows) => {
      if (!controller.signal.aborted) { setEvents(rows); setError('') }
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load task history.')
    })
    api<Review[]>(taskPath + '/testing-history', { signal: controller.signal }).then((rows) => {
      if (!controller.signal.aborted) { setReviews(rows); setReviewsError('') }
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setReviewsError(failure instanceof Error ? failure.message : 'Could not load test results.')
    })
    return () => controller.abort()
  }, [taskPath, status, activityRevision])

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
  const feedbackBySession = new Map(returns.map((event) => [event.testing_session_id, event]))
  const reviewIds = new Set(reviews.map((review) => review.id))
  const entries: ReviewEntry[] = [
    ...reviews.map((review) => ({
      key: 'review-' + review.id,
      date: review.completed_at,
      review,
      feedback: feedbackBySession.get(review.id),
    })),
    ...returns.filter((event) => event.testing_session_id == null || !reviewIds.has(event.testing_session_id))
      .map((event) => ({ key: 'return-' + event.id, date: event.created_at, feedback: event })),
  ]
  entries.sort((a, b) => Date.parse(utcTimestamp(b.date)) - Date.parse(utcTimestamp(a.date)))
  const [latest, ...earlierEntries] = entries
  const latestFeedbackId = latest?.feedback?.id
  const feedback = feedbackSelection
    ? returns.find((event) => event.id === feedbackSelection.id)
    : latest?.feedback
  const feedbackId = feedback?.id
  const attachmentId = feedback?.attachment_id
  const attachmentName = feedback?.attachment_name
  const failedChecks = [...(feedback?.reason ?? '').matchAll(failedCheckHeading)].map((match) => match[1].trim())

  useEffect(() => {
    if (!feedbackSelection || feedbackId !== feedbackSelection.id) return
    setDownloadError('')
    if (feedbackDetails.current) feedbackDetails.current.open = true
    if (fullReport.current) fullReport.current.open = true
    returnHeading.current?.focus()
  }, [feedbackSelection, feedbackId])

  if (!events && !error && !latest && !reviewsError) return null
  return <section className="task-history" aria-label="Task history">
    {error && <p role="alert" className="project-error">{error}</p>}
    {reviewsError && <p role="alert" className="project-error">{reviewsError}</p>}
    {feedbackSelection && events && !feedback && !error && <Feedback>Testing feedback for this return is unavailable.</Feedback>}
    {latest && <details ref={feedbackDetails} className="task-history-disclosure">
      <summary>
        <span>
          <span className="task-history-heading"><HistoryIcon kind="feedback" />Testing feedback</span>
          <ReviewSummary entry={latest} />
        </span>
      </summary>
      <div className="task-history-feedback-body">
        {latestFeedbackId != null && feedback?.id !== latestFeedbackId &&
          <button type="button" className="task-history-link" onClick={() => onViewFeedback(latestFeedbackId)}>View latest feedback</button>}
        {earlierEntries.length > 0 && <ol className="task-history-reviews" aria-label="Earlier tests and returns">
          {earlierEntries.map((entry) => {
            const eventId = entry.feedback?.id
            return <li key={entry.key}>
              <ReviewSummary entry={entry} />
              {eventId != null && <button type="button" className="task-history-link"
                onClick={() => onViewFeedback(eventId)}>View feedback</button>}
            </li>
          })}
        </ol>}
        {earlierEntries.length === 0 && !feedback && <p className="task-history-meta">No earlier checks.</p>}
        {feedback && <section key={feedback.id} className="task-history-return" aria-label="Return details">
          <h3 ref={returnHeading} tabIndex={-1}>Return details</h3>
          <HistoryMeta author={feedback.author} date={feedback.created_at} />
          {failedChecks.length > 0 && <ul className="task-history-failed-checks" aria-label="Failed checklist items">
            {failedChecks.map((check, index) => <li key={index}><strong>Failed check:</strong> {check}</li>)}
          </ul>}
          {feedback.reason && <details ref={fullReport} className="task-history-full-report">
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
        </section>}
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
            <HistoryMeta author={event.author} date={event.created_at} />
            {event.new_status === 'Needs Fixes' && (event.reason || event.attachment_name) &&
              <button type="button" className="task-history-link" onClick={() => onViewFeedback(event.id)}>View feedback</button>}
          </div>
        </li>)}
      </ol>}
    </details>}
  </section>
}
