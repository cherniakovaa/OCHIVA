import { useEffect, useRef, useState } from 'react'
import {
  ALLOWED_ATTACHMENT_EXTENSIONS,
  MAX_ATTACHMENT_SIZE,
  deleteTaskAttachment,
  downloadTaskAttachment,
  listTaskAttachments,
  uploadTaskAttachment,
} from '../api/taskAttachments'
import type { TaskAttachment } from '../api/taskAttachments'

interface TaskAttachmentsProps {
  projectId: number
  taskId: number
  currentUserId?: number | null
  canManageProject?: boolean
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'An unexpected error occurred.'
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

function validateFile(file: File): string | null {
  if (file.size > MAX_ATTACHMENT_SIZE) {
    return 'The file must be 20 MiB or smaller.'
  }

  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()

  if (!ALLOWED_ATTACHMENT_EXTENSIONS.includes(extension)) {
    return 'Unsupported file type. Use PNG, JPG, WebP, PDF, DOCX or TXT.'
  }

  return null
}

const ATTACHMENTS_UPDATED_EVENT = 'ochiva:task-attachments-updated'

export default function TaskAttachments({
  projectId,
  taskId,
  currentUserId = null,
  canManageProject = false,
}: TaskAttachmentsProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  const [attachments, setAttachments] = useState<TaskAttachment[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [activeAction, setActiveAction] = useState<string | null>(null)

  const busy = uploading || activeAction !== null

  useEffect(() => {
    const onUpdated = (event: Event) => {
      const detail = (
        event as CustomEvent<{ projectId: number; taskId: number }>
      ).detail

      if (detail?.projectId === projectId && detail?.taskId === taskId) {
        setRefreshKey((value) => value + 1)
      }
    }

    window.addEventListener(ATTACHMENTS_UPDATED_EVENT, onUpdated)

    return () => {
      window.removeEventListener(ATTACHMENTS_UPDATED_EVENT, onUpdated)
    }
  }, [projectId, taskId])

  useEffect(() => {
    const controller = new AbortController()

    setAttachments(null)
    setLoadError(null)

    listTaskAttachments(projectId, taskId, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) {
          setAttachments(items)
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(errorMessage(error))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          // A null attachment list indicates loading or failed loading.
        }
      })

    return () => controller.abort()
  }, [projectId, taskId, refreshKey])

  useEffect(() => {
    setSelectedFile(null)
    setActionError(null)
    setNotice(null)

    if (inputRef.current) {
      inputRef.current.value = ''
    }
  }, [projectId, taskId])

  function refresh(): void {
    setRefreshKey((value) => value + 1)
  }

  function handleFileSelection(file: File | null): void {
    setActionError(null)
    setNotice(null)

    if (!file) {
      setSelectedFile(null)
      return
    }

    const validationError = validateFile(file)

    if (validationError) {
      setSelectedFile(null)
      setActionError(validationError)

      if (inputRef.current) {
        inputRef.current.value = ''
      }

      return
    }

    setSelectedFile(file)
  }

  async function handleUpload(): Promise<void> {
    if (!selectedFile || busy) return

    setUploading(true)
    setActionError(null)
    setNotice(null)

    try {
      await uploadTaskAttachment(projectId, taskId, selectedFile)

      window.dispatchEvent(new CustomEvent(ATTACHMENTS_UPDATED_EVENT, {
        detail: { projectId, taskId },
      }))

      setSelectedFile(null)

      if (inputRef.current) {
        inputRef.current.value = ''
      }

      setNotice('File uploaded successfully.')
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setUploading(false)
    }
  }

  async function handleDownload(attachment: TaskAttachment): Promise<void> {
    if (busy) return

    setActiveAction(`download:${attachment.id}`)
    setActionError(null)
    setNotice(null)

    try {
      const blob = await downloadTaskAttachment(
        projectId,
        taskId,
        attachment.id,
      )

      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')

      link.href = url
      link.download = attachment.original_filename || 'attachment'

      document.body.appendChild(link)
      link.click()
      link.remove()

      // Allow the browser to start downloading before releasing the URL.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setActiveAction(null)
    }
  }

  async function handleDelete(attachment: TaskAttachment): Promise<void> {
    if (busy) return

    const canDelete = canManageProject ||
      (currentUserId !== null && attachment.uploaded_by === currentUserId)

    if (!canDelete) return

    if (!window.confirm(`Delete "${attachment.original_filename}"?`)) {
      return
    }

    setActiveAction(`delete:${attachment.id}`)
    setActionError(null)
    setNotice(null)

    try {
      await deleteTaskAttachment(projectId, taskId, attachment.id)

      window.dispatchEvent(new CustomEvent(ATTACHMENTS_UPDATED_EVENT, {
        detail: { projectId, taskId },
      }))

      setNotice('Attachment deleted successfully.')
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setActiveAction(null)
    }
  }

  return (
    <section className="task-attachments" aria-label="Task attachments">
      <div className="task-attachments__header">
        <h3>Attachments</h3>
        <p id={`task-attachment-formats-${taskId}`}>PNG, JPG, WebP, PDF, DOCX or TXT · Up to 20 MiB</p>
      </div>

      <div className="task-attachments__upload">
        <input
          ref={inputRef}
          type="file"
          hidden
          accept={ALLOWED_ATTACHMENT_EXTENSIONS.join(',')}
          disabled={busy}
          onChange={(event) => {
            handleFileSelection(event.currentTarget.files?.[0] ?? null)
          }}
        />

        <button
          className="button button-outline button-small"
          type="button"
          aria-describedby={`task-attachment-formats-${taskId}`}
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {selectedFile ? 'Change file' : 'Choose file'}
        </button>
        {selectedFile && (
          <>
            <p className="task-attachments__selection" role="status">
              <span>{selectedFile.name}</span>
              <span className="task-attachments__meta">{formatFileSize(selectedFile.size)}</span>
            </p>
            <button
              className="button button-primary button-small"
              type="button"
              onClick={() => void handleUpload()}
              disabled={busy}
            >
              {uploading ? 'Uploading…' : 'Upload file'}
            </button>
          </>
        )}
      </div>

      {actionError && (
        <p className="task-attachments__error" role="alert">
          {actionError}
        </p>
      )}

      {notice && (
        <p className="task-attachments__success" role="status">
          {notice}
        </p>
      )}

      <div className="task-attachments__list">
        {attachments === null && !loadError && (
          <p className="task-attachments__status" role="status">Loading attachments…</p>
        )}

        {loadError && (
          <div className="task-attachments__error" role="alert">
            <p>{loadError}</p>
            <button className="button button-outline button-small" type="button" onClick={refresh}>
              Try again
            </button>
          </div>
        )}

        {attachments !== null && attachments.length === 0 && (
          <p className="task-attachments__status">No attachments yet.</p>
        )}

        {attachments !== null && attachments.length > 0 && (
          <ul>
            {attachments.map((attachment) => {
              const canDelete = canManageProject ||
                (currentUserId !== null &&
                  attachment.uploaded_by === currentUserId)

              return (
                <li
                  key={attachment.id}
                  className="task-attachments__item"
                >
                  <div className="task-attachments__file">
                    <span className="task-attachments__filename">
                      {attachment.original_filename}
                    </span>
                    <span className="task-attachments__meta">
                      {formatFileSize(attachment.size_bytes)}
                    </span>
                  </div>

                  <div className="task-attachments__actions">
                    <button
                      className="button button-outline button-small"
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDownload(attachment)}
                    >
                      {activeAction === `download:${attachment.id}`
                        ? 'Downloading...'
                        : 'Download'}
                    </button>

                    {canDelete && (
                      <button
                        className="button button-danger button-small"
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDelete(attachment)}
                        aria-label={`Delete ${attachment.original_filename}`}
                      >
                        {activeAction === `delete:${attachment.id}`
                          ? 'Deleting...'
                          : 'Delete'}
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
