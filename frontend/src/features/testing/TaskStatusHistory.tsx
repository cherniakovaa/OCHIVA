import { useEffect, useState } from 'react'
import { api } from '../../api/client'
import { downloadTaskAttachment } from '../../api/taskAttachments'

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

export default function TaskStatusHistory({ taskPath, status }: { taskPath: string; status: string }) {
  const [events, setEvents] = useState<Event[]>()
  const [error, setError] = useState('')
  const [downloading, setDownloading] = useState<number>()

  useEffect(() => {
    const controller = new AbortController()
    api<Event[]>(`${taskPath}/status-history`, { signal: controller.signal }).then((rows) => {
      if (!controller.signal.aborted) { setEvents(rows); setError('') }
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load task history.')
    })
    return () => controller.abort()
  }, [taskPath, status])

  async function download(attachmentId: number, filename: string) {
    setDownloading(attachmentId)
    setError('')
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
      setError(failure instanceof Error ? failure.message : 'Could not download the attachment.')
    } finally {
      setDownloading(undefined)
    }
  }

  if (!events?.length && !error) return null
  return <section className="task-testing-history">
    <h3>Status history</h3>
    {error && <p role="alert" className="project-error">{error}</p>}
    <ol>
      {events?.map((event) => {
        const { attachment_id: attachmentId, attachment_name: filename } = event
        return <li key={event.id}>
          <strong>{event.old_status} → {event.new_status}</strong>
          <p>{event.author} · <time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()}</time></p>
          {event.reason && <p className="task-testing-reason">{event.reason}</p>}
          {attachmentId != null && filename && <button type="button" className="button button-outline button-small"
            disabled={downloading !== undefined} onClick={() => void download(attachmentId, filename)}>
            {downloading === attachmentId ? 'Downloading…' : filename}
          </button>}
        </li>
      })}
    </ol>
  </section>
}
