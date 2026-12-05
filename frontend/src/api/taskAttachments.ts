import { fetchApi, readApiError } from './errors'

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

async function authorizedRequest(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const token = localStorage.getItem('access_token')

  if (!token) {
    throw new Error('Please sign in to manage attachments.')
  }

  const response = await fetchApi(`${API_BASE_URL}${path}`, {
    ...init,
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) throw await readApiError(response)

  return response
}

export async function listTaskAttachments(
  taskPath: string,
  signal?: AbortSignal,
): Promise<TaskAttachment[]> {
  const response = await authorizedRequest(
    `/api${taskPath}/attachments`,
    { signal },
  )

  return response.json() as Promise<TaskAttachment[]>
}

export async function uploadTaskAttachment(
  taskPath: string,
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
    `/api${taskPath}/attachments`,
    {
      method: 'POST',
      body: form,
    },
  )

  return response.json() as Promise<TaskAttachment>
}

export async function downloadTaskAttachment(
  taskPath: string,
  attachmentId: number,
): Promise<Blob> {
  const response = await authorizedRequest(
    `/api${taskPath}/attachments/${attachmentId}`,
  )

  return response.blob()
}

export async function deleteTaskAttachment(
  taskPath: string,
  attachmentId: number,
): Promise<void> {
  await authorizedRequest(
    `/api${taskPath}/attachments/${attachmentId}`,
    { method: 'DELETE' },
  )
}
