export interface ApiUser {
  id: number
  username: string
  email: string
  created_at: string
  updated_at: string
}

export interface ApiWorkspace {
  id: number
  name: string
  created_by: number
  created_at: string
  updated_at: string
}

export interface ApiWorkspaceMembership {
  workspace: ApiWorkspace
  role: string
}

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'ApiError'
  }
}

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

async function request<T>(path: string, token: string, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError('Could not connect to the server. Check your connection and try again.')
  }

  if (!response.ok) {
    if (response.status === 401) throw new ApiError('Your session has expired. Please sign in again.', 401)
    if (response.status === 403) throw new ApiError('You do not have access to this workspace.', 403)
    throw new ApiError('Could not load workspace data. Please try again.', response.status)
  }

  return response.json() as Promise<T>
}

export function getCurrentUser(token: string, signal?: AbortSignal) {
  return request<ApiUser>('/api/users/me', token, signal)
}

export function getMyWorkspaces(token: string, signal?: AbortSignal) {
  return request<ApiWorkspaceMembership[]>('/api/users/me/workspaces', token, signal)
}
