import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../../api/client'
import {
  ALLOWED_ATTACHMENT_EXTENSIONS, listTaskAttachments, uploadTaskAttachment, type TaskAttachment,
} from '../../api/taskAttachments'

const REASON_TEMPLATE = `**Title:**
[Short description of the issue]

**Steps to reproduce:**
1.
2.
3.

**Actual result:**
[What happened]

**Expected result:**
[What should happen]

**Environment:**
- Platform:
- Tested devices:
- OS version:
- Browser:
- Application version:
- Environment (Dev / Test / Production):

**Reproducibility:**
[X out of Y attempts]

**Attachments:**
[Screenshots / Videos / Logs]

**Additional information:**
[Optional]`

export default function ReturnToFixes({ taskId, taskPath, sessionId, onReturned, onUploaded }: {
  taskId: number
  taskPath: string
  sessionId?: number
  onReturned: () => void
  onUploaded?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [attachments, setAttachments] = useState<TaskAttachment[]>([])
  const [attachmentId, setAttachmentId] = useState('')
  const [file, setFile] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attachmentError, setAttachmentError] = useState('')

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    listTaskAttachments(taskPath, controller.signal).then((rows) => {
      if (!controller.signal.aborted) { setAttachments(rows); setAttachmentError('') }
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setAttachmentError(failure instanceof Error ? failure.message : 'Could not load attachments.')
    })
    return () => controller.abort()
  }, [open, taskPath])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const description = reason.trim()
    if (!description || description === REASON_TEMPLATE.trim()) {
      setError('Describe what went wrong before returning the task.')
      return
    }
    setBusy(true)
    setError('')
    let uploaded = false
    try {
      let selectedId = attachmentId ? Number(attachmentId) : undefined
      if (file) {
        const attachment = await uploadTaskAttachment(taskPath, file)
        uploaded = true
        selectedId = attachment.id
        setAttachments((current) => [...current, attachment])
        setAttachmentId(String(attachment.id))
        setFile(undefined)
        onUploaded?.()
      }
      await api(sessionId ? `/testing-sessions/${sessionId}/return-to-fixes` : `/tasks/${taskId}/return-to-fixes`, {
        method: 'POST',
        body: JSON.stringify({ reason: description, attachment_id: selectedId }),
      })
      setOpen(false)
      setReason('')
      setAttachmentId('')
      onReturned()
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Could not return the task for fixes.'
      setError(uploaded ? `${message} The uploaded file is still attached to this task.` : message)
    } finally {
      setBusy(false)
    }
  }

  if (!open) return <button type="button" className="button button-outline button-small" onClick={() => setOpen(true)}>
    Return to Needs Fixes
  </button>

  return <form className="task-testing-form" onSubmit={(event) => void submit(event)}>
    <h3>Return to Needs Fixes</h3>
    <label>Problem description <textarea value={reason} onChange={(event) => setReason(event.target.value)} disabled={busy}
      required maxLength={4000} rows={6} /></label>
    <button className="button button-outline button-small" type="button" disabled={busy || Boolean(reason.trim())}
      onClick={() => setReason(REASON_TEMPLATE)}>Use template</button>
    <label>Existing attachment <select value={attachmentId} onChange={(event) => { setAttachmentId(event.target.value); setFile(undefined) }} disabled={busy}>
      <option value="">No attachment</option>
      {attachments.map((attachment) => <option key={attachment.id} value={attachment.id}>{attachment.original_filename}</option>)}
    </select></label>
    {attachmentError && <p role="status">{attachmentError}</p>}
    <label>Or upload a file (optional)
      <input key={file ? 'selected' : 'empty'} type="file" accept={ALLOWED_ATTACHMENT_EXTENSIONS.join(',')} disabled={busy}
        onChange={(event) => { setFile(event.target.files?.[0]); setAttachmentId('') }} />
    </label>
    {file && <div className="task-testing-file">
      <span>{file.name}</span>
      <button type="button" className="button button-outline button-small" disabled={busy} onClick={() => setFile(undefined)}>Remove file</button>
    </div>}
    {error && <p role="alert" className="project-error">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-outline" disabled={busy} onClick={() => { setOpen(false); setError('') }}>Cancel</button>
      <button type="submit" className="button button-primary" disabled={busy || !reason.trim() || reason.trim() === REASON_TEMPLATE.trim()}>
        {busy ? 'Returning…' : 'Return task'}
      </button>
    </div>
  </form>
}
