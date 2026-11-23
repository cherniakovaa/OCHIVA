export interface TaskAttachment {
  id: number
  task_id: number
  uploaded_by: number | null
  original_filename: string
  mime_type: string
  size_bytes: number
  created_at: string
}

export const MAX_ATTACHMENT_SIZE = 20 * 1024 * 1024

export const ALLOWED_ATTACHMENT_EXTENSIONS = [
  '.png', '.jpg', '.jpeg', '.webp',
  '.pdf', '.docx', '.txt',
]

const API_BASE_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/+$/, '').replace(/\/api$/, '')

function attachmentPath(projectId: number, taskId: number): string {
  return `/api/projects/${projectId}/tasks/${taskId}/attachments`
}

async function authorizedRequest(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const token = localStorage.getItem('access_token')

  if (!token) {
    throw new Error('Please sign in to manage attachments.')
  }

  let response: Response

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }

    throw new Error('Could not connect to the server.')
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }

    let message = `Attachment request failed (${response.status}).`

    if (response.status < 500) {
      const data = await response.json().catch(() => null) as {
        detail?: unknown
      } | null

      if (typeof data?.detail === 'string') {
        message = data.detail
      }
    }

    throw new Error(message)
  }

  return response
}

export async function listTaskAttachments(
  projectId: number,
  taskId: number,
  signal?: AbortSignal,
): Promise<TaskAttachment[]> {
  const response = await authorizedRequest(
    attachmentPath(projectId, taskId),
    { signal },
  )

  return response.json() as Promise<TaskAttachment[]>
}

export async function uploadTaskAttachment(
  projectId: number,
  taskId: number,
  file: File,
): Promise<TaskAttachment> {
  if (file.size > MAX_ATTACHMENT_SIZE) {
    throw new Error('The file must be 20 MB or smaller.')
  }

  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()

  if (!ALLOWED_ATTACHMENT_EXTENSIONS.includes(extension)) {
    throw new Error('Unsupported file type.')
  }

  const form = new FormData()
  form.append('file', file)

  const response = await authorizedRequest(
    attachmentPath(projectId, taskId),
    {
      method: 'POST',
      body: form,
    },
  )

  return response.json() as Promise<TaskAttachment>
}

export async function downloadTaskAttachment(
  projectId: number,
  taskId: number,
  attachmentId: number,
): Promise<Blob> {
  const response = await authorizedRequest(
    `${attachmentPath(projectId, taskId)}/${attachmentId}`,
  )

  return response.blob()
}

export async function deleteTaskAttachment(
  projectId: number,
  taskId: number,
  attachmentId: number,
): Promise<void> {
  await authorizedRequest(
    `${attachmentPath(projectId, taskId)}/${attachmentId}`,
    { method: 'DELETE' },
  )
}
