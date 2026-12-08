import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../../api/client'
import {
  ALLOWED_ATTACHMENT_EXTENSIONS, listTaskAttachments, uploadTaskAttachment, type TaskAttachment,
} from '../../api/taskAttachments'

const REASON_TEMPLATE = `Title:
[Short description of the issue]

Steps to reproduce:
1.
2.
3.

Actual result:
[What happened]

Expected result:
[What should happen]

Environment:
- Platform:
- Tested devices:
- OS version:
- Browser:
- Application version:
- Environment (Dev / Test / Production):

Reproducibility:
[X out of Y attempts]

Attachments:
[Screenshots / Videos / Logs]

Additional information:
[Optional]`

type FailedCheck = {
  id: number
  item_text: string
  expected_result: string | null
  actual_result: string | null
  comment: string | null
}

export default function ReturnToFixes({ taskId, taskPath, sessionId, failedChecks = [], onReturned, onUploaded }: {
  taskId: number
  taskPath: string
  sessionId?: number
  failedChecks?: FailedCheck[]
  onReturned: () => void
  onUploaded?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [templateAdded, setTemplateAdded] = useState(false)
  const [attachments, setAttachments] = useState<TaskAttachment[]>([])
  const [attachmentId, setAttachmentId] = useState('')
  const [file, setFile] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attachmentError, setAttachmentError] = useState('')
  const selectedChecks = failedChecks.filter((check) => selectedIds.includes(check.id))
  const hasSavedExplanation = selectedChecks.length > 0 && selectedChecks.every((check) => check.actual_result || check.comment)
  const description = reason.replace(REASON_TEMPLATE, '').trim()
    || (reason.trim() === REASON_TEMPLATE.trim() ? '' : reason.trim())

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
    if (!description && !hasSavedExplanation) {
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
        body: JSON.stringify({
          reason: description ? reason.trim() : null, attachment_id: selectedId,
          failed_result_ids: selectedChecks.map((check) => check.id),
        }),
      })
      setOpen(false)
      setReason('')
      setTemplateAdded(false)
      setAttachmentId('')
      onReturned()
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Could not return the task for fixes.'
      setError(uploaded ? `${message} The uploaded file is still attached to this task.` : message)
    } finally {
      setBusy(false)
    }
  }

  if (!open) return <button type="button"
    className={`button button-small ${failedChecks.length ? 'button-primary' : 'button-outline'}`}
    onClick={() => { setSelectedIds(failedChecks.map((check) => check.id)); setOpen(true) }}>
    Return to Needs Fixes
  </button>

  return <form className="task-testing-form" onSubmit={(event) => void submit(event)}>
    <h3>Return to Needs Fixes</h3>
    {failedChecks.length > 0 && <fieldset className="testing-return-checks">
      <legend>Failed checklist items</legend>
      {failedChecks.map((check) => <label key={check.id}>
        <input type="checkbox" checked={selectedIds.includes(check.id)} disabled={busy} onChange={(event) => {
          setSelectedIds((ids) => event.target.checked ? [...ids, check.id] : ids.filter((id) => id !== check.id))
        }} />
        <span>
          <strong>{check.item_text}</strong>
          {check.expected_result && <span>Expected: {check.expected_result}</span>}
          {check.actual_result && <span>Actual: {check.actual_result}</span>}
          {check.comment && <span>Comment: {check.comment}</span>}
        </span>
      </label>)}
    </fieldset>}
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
    <label>{hasSavedExplanation ? 'Additional explanation (optional)' : 'Problem description'}
      <textarea value={reason} onChange={(event) => setReason(event.target.value)} disabled={busy}
        required={!hasSavedExplanation} maxLength={4000} rows={6} />
    </label>
    <button className="button button-outline button-small" type="button"
      disabled={busy || templateAdded || reason.trim().length + REASON_TEMPLATE.length + 2 > 4000}
      onClick={() => { setReason((current) => [current.trim(), REASON_TEMPLATE].filter(Boolean).join('\n\n')); setTemplateAdded(true) }}>
      Use template
    </button>
    {error && <p role="alert" className="project-error">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-outline" disabled={busy} onClick={() => { setOpen(false); setError('') }}>Cancel</button>
      <button type="submit" className="button button-primary" disabled={busy || (!description && !hasSavedExplanation)}>
        {busy ? 'Returning…' : 'Return task'}
      </button>
    </div>
  </form>
}
