import { Fragment, type FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react'
import { api } from '../api/client'
import { Feedback, useNotify } from './feedback/Notifications'
import { showApiFieldFeedback, showFieldFeedback } from './feedback/formValidation'
import ValidatedForm from './feedback/ValidatedForm'
import { getMemberInitials } from './memberProfile'
import UserAvatar from './UserAvatar'
import './TaskComments.css'

type CommentEntry = {
  id: number
  user_id: number
  author: string
  avatar_url: string | null
  body: string
  created_at: string
  kind: 'comment' | 'testing_return'
  status_history_id: number | null
}

const PAGE_SIZE = 25
const commentDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const commentTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export default function TaskComments({ taskPath, status, activityRevision, onViewFeedback }: {
  taskPath: string
  status: string
  activityRevision: number
  onViewFeedback: (historyId: number) => void
}) {
  const headingId = useId()
  const fieldId = useId()
  const notify = useNotify()
  const [entries, setEntries] = useState<CommentEntry[]>([])
  const [nextOffset, setNextOffset] = useState<number>()
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const readRequest = useRef<AbortController | null>(null)
  const writeRequest = useRef<AbortController | null>(null)
  const failedOffset = useRef(0)
  const commentsPath = taskPath + '/comments'

  const loadComments = useCallback(async (offset: number) => {
    readRequest.current?.abort()
    const request = new AbortController()
    readRequest.current = request
    setLoading(true)
    setLoadError('')
    try {
      const page = await api<CommentEntry[]>(
        `${commentsPath}?newest_first=true&limit=${PAGE_SIZE + 1}&offset=${offset}`, { signal: request.signal },
      )
      if (request.signal.aborted) return
      const oldestFirst = page.slice(0, PAGE_SIZE).reverse()
      setEntries((current) => {
        if (offset === 0) return oldestFirst
        const existingIds = new Set(current.map((entry) => entry.id))
        return [...oldestFirst.filter((entry) => !existingIds.has(entry.id)), ...current]
      })
      setNextOffset(page.length > PAGE_SIZE ? offset + PAGE_SIZE : undefined)
    } catch (reason) {
      if (!request.signal.aborted) {
        failedOffset.current = offset
        setLoadError(reason instanceof Error ? reason.message : 'Could not load comments.')
      }
    } finally {
      if (!request.signal.aborted) {
        readRequest.current = null
        setLoading(false)
      }
    }
  }, [commentsPath])

  useEffect(() => {
    void loadComments(0)
    return () => readRequest.current?.abort()
  }, [loadComments, status, activityRevision])
  useEffect(() => () => writeRequest.current?.abort(), [])

  async function sendComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (writeRequest.current || readRequest.current) return
    const form = event.currentTarget
    const body = String(new FormData(form).get('body') ?? '').trim()
    setSaveError('')
    if (!body) {
      showFieldFeedback(form, 'body', 'Enter a comment.')
      return
    }
    const request = new AbortController()
    writeRequest.current = request
    setSaving(true)
    try {
      const created = await api<CommentEntry>(commentsPath, {
        method: 'POST', body: JSON.stringify({ body }), signal: request.signal,
      })
      if (request.signal.aborted) return
      setEntries((current) => current.some((entry) => entry.id === created.id) ? current : [...current, created])
      if (readRequest.current) void loadComments(0)
      form.reset()
      notify({ variant: 'success', title: 'Comment added' })
    } catch (reason) {
      if (!request.signal.aborted && !showApiFieldFeedback(form, reason)) {
        setSaveError(reason instanceof Error ? reason.message : 'Could not send the comment.')
      }
    } finally {
      if (!request.signal.aborted) {
        writeRequest.current = null
        setSaving(false)
      }
    }
  }

  return <section className="task-comments" aria-labelledby={headingId}>
    <h3 id={headingId}>Comments</h3>
    {loading && <p className="task-comments-state" role="status">Loading comments…</p>}
    {loadError && <Feedback>
      <p>{loadError}</p>
      <button type="button" className="button button-outline button-small" disabled={saving}
        onClick={() => void loadComments(failedOffset.current)}>Try again</button>
    </Feedback>}
    {!loading && !loadError && entries.length === 0 && <p className="task-comments-state">No comments yet.</p>}
    {nextOffset != null && !loadError && <button type="button" className="button button-outline button-small"
      disabled={loading || saving} onClick={() => void loadComments(nextOffset)}>Load earlier comments</button>}
    {entries.length > 0 && <ol className="task-comments-list">
      {entries.map((entry, index) => {
        const timestamp = new Date(entry.created_at)
        const dateLabel = commentDate.format(timestamp)
        const previousEntry = entries[index - 1]
        const startsDay = !previousEntry || commentDate.format(new Date(previousEntry.created_at)) !== dateLabel
        const historyId = entry.status_history_id
        const isReturn = entry.kind === 'testing_return' && historyId != null
        return <Fragment key={entry.id}>
          {startsDay && <li className="task-comments-day"><span>{dateLabel}</span></li>}
          <li className={`task-comments-entry${isReturn ? ' task-comments-entry-return' : ''}`}>
            {isReturn ? <span className="task-comments-return-icon" aria-hidden="true">↩</span>
              : <UserAvatar className="users-avatar" avatarUrl={entry.avatar_url}
                cacheKey={String(entry.user_id)} initials={getMemberInitials(entry.author)} alt="" />}
            <div className="task-comments-entry-content">
              <header>
                <span><strong>{entry.author}</strong>{isReturn && <>
                  {' returned this task to '}<span className="task-comments-return-status">Needs Fixes</span>
                </>}</span>
                <time dateTime={entry.created_at}>{commentTime.format(timestamp)}</time>
              </header>
              {isReturn
                ? <button type="button" className="task-history-link" onClick={() => onViewFeedback(historyId)}>
                  View testing feedback
                </button>
                : <p>{entry.body}</p>}
            </div>
          </li>
        </Fragment>
      })}
    </ol>}
    <ValidatedForm className="task-comments-form" onSubmit={(event) => void sendComment(event)}>
      <label htmlFor={fieldId}>Write a comment</label>
      <div className="task-comments-composer">
        <textarea className="task-comments-input" id={fieldId} name="body" rows={2}
          placeholder="Write a comment…" maxLength={2000} required disabled={saving} />
        <button type="submit" className="button button-primary task-comments-send" disabled={saving || loading}
          aria-label={saving ? 'Sending comment' : 'Send comment'} title={saving ? 'Sending comment' : 'Send comment'}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 19V5m-6 6 6-6 6 6" />
          </svg>
        </button>
      </div>
      {saveError && <Feedback>{saveError}</Feedback>}
    </ValidatedForm>
  </section>
}
