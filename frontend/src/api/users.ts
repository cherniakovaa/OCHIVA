export interface ApiUser {
  id: number
  username: string
  first_name?: string | null
  last_name?: string | null
  email: string
  created_at: string
  updated_at: string
  last_login_at?: string | null
  avatar_url?: string | null
  about_me?: string | null
  onboarding_purposes?: string[] | null
  onboarding_completed?: boolean
  onboarding_required: boolean
}

export interface ApiWorkspace {
  id: number
  name: string
  created_by: number
  created_at: string
  updated_at: string
  team_type?: string | null
  team_size?: string | null
  workspace_type?: string | null
  description?: string | null
}

export interface ApiOnboardingWorkspace {
  id: number
  name: string
  team_type: string | null
  team_size: string | null
  workspace_type: string | null
  description: string | null
}

export interface ApiOnboarding {
  first_name: string
  last_name: string
  about_me: string | null
  purposes: string[]
  avatar_url: string | null
  onboarding_completed: boolean
  onboarding_required: boolean
  workspace: ApiOnboardingWorkspace
}

export interface OnboardingUpdate {
  first_name: string
  last_name: string
  about_me: string | null
  purposes: string[]
  team_type: string | null
  team_size: string | null
  workspace_name: string
  workspace_type: string | null
  workspace_description: string | null
  complete: boolean
}

export interface ApiWorkspaceMembership {
  workspace: ApiWorkspace
  role: WorkspaceRole
  qualification?: string | null
}

export type InviteRole = 'PM' | 'Employee' | 'Tester'
export type WorkspaceRole = 'Admin' | InviteRole
export type QualifiedRole = 'Employee' | 'Tester'
export type WorkspacePosition<T extends WorkspaceRole = WorkspaceRole> = { role: T; qualification?: string | null }
export type QualificationCatalog = Record<QualifiedRole, string[]>

export function workspacePositionLabel({ role, qualification }: WorkspacePosition) {
  return qualification || (role === 'PM' ? 'Project Manager' : role)
}

export interface ApiWorkspaceMember {
  id: number
  user_id: number
  username: string
  first_name: string | null
  last_name: string | null
  email: string
  role: WorkspaceRole
  qualification?: string | null
  joined_at: string
  last_login_at: string | null
  avatar_url?: string | null
  updated_at?: string
}

export interface ApiInvitation {
  id: number
  workspace_id: number
  email: string
  role: InviteRole
  qualification?: string | null
  status: string
  created_at: string
  expires_at: string
}

export interface ApiWorkspaceStats {
  member_count: number
  recently_active_count: number
  recently_active_days: number
  role_counts: Record<string, number>
}

export interface ApiWorkspaceSettings extends ApiWorkspace {
  current_user_role: WorkspaceRole
  current_user_qualification?: string | null
  member_count: number
  admin_count: number
  regular_member_count: number
  pending_invitation_count: number | null
}

export interface ApiNotificationPreferences {
  task_assignments: boolean
  task_status_changes: boolean
  tasks_returned_for_correction: boolean
  deadline_reminders: boolean
  meetings: boolean
  project_membership_changes: boolean
  workspace_invitations: boolean
}

export interface ApiUserPreferences {
  notifications: ApiNotificationPreferences
}

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'ApiError'
  }
}

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

export async function request<T>(path: string, token?: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        ...(init.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError('Could not connect to the server. Check your connection and try again.')
  }

  if (!response.ok) {
    let message = 'The request could not be completed. Please try again.'
    // Invitation delivery uses 502/503 with actionable, non-sensitive details.
    // Keep unexpected 500 responses generic so server internals are not exposed.
    if (response.status < 500 || response.status === 502 || response.status === 503) {
      try {
        const data = await response.json() as { detail?: string }
        if (typeof data.detail === 'string') message = data.detail
      } catch { /* Keep the safe default message. */ }
    }
    if (response.status === 401) message = 'Your session has expired. Please sign in again.'
    throw new ApiError(message, response.status)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export function getCurrentUser(token: string, signal?: AbortSignal) {
  return request<ApiUser>('/api/users/me', token, { signal })
}

export function getMyOnboarding(token: string, signal?: AbortSignal) {
  return request<ApiOnboarding>('/api/users/me/onboarding', token, { signal })
}

export function saveMyOnboarding(payload: OnboardingUpdate, token: string) {
  return request<ApiOnboarding>('/api/users/me/onboarding', token, {
    method: 'PUT', body: JSON.stringify(payload),
  })
}

export function registerAccount(payload: { first_name: string; last_name: string; username: string; email: string; password: string }) {
  return request<{ email: string; verification_required: boolean; email_sent: boolean; resend_after_seconds: number }>('/api/auth/register', undefined, {
    method: 'POST', body: JSON.stringify(payload),
  })
}

export function verifyAccountEmail(email: string, code: string) {
  return request<{ message: string; access_token: string; token_type: string }>('/api/auth/verify-email-code', undefined, {
    method: 'POST', body: JSON.stringify({ email, code }),
  })
}

export function resendAccountVerification(email: string) {
  return request<{ message: string; resend_after_seconds: number }>('/api/auth/resend-verification', undefined, {
    method: 'POST', body: JSON.stringify({ email }),
  })
}

export function requestEmailChange(payload: { email: string; current_password: string }, token: string) {
  return request<{ message: string; resend_after_seconds: number }>('/api/users/me/email-change/request', token, {
    method: 'POST', body: JSON.stringify(payload),
  })
}

export function getPendingEmailChange(token: string) {
  return request<{ pending_email: string | null; expires_at: string | null; resend_after_seconds: number }>('/api/users/me/email-change/pending', token)
}

export function confirmEmailChange(code: string, accessToken: string) {
  return request<ApiUser>('/api/users/me/email-change/confirm-code', accessToken, {
    method: 'POST', body: JSON.stringify({ code }),
  })
}

export function resendEmailChangeCode(accessToken: string) {
  return request<{ message: string; resend_after_seconds: number }>('/api/users/me/email-change/resend-code', accessToken, { method: 'POST' })
}

export function cancelEmailChange(accessToken: string) {
  return request<void>('/api/users/me/email-change/cancel', accessToken, { method: 'POST' })
}

export function uploadCurrentAvatar(file: File, token: string) {
  const form = new FormData()
  form.append('file', file)
  return request<ApiUser>('/api/users/me/avatar', token, { method: 'POST', body: form })
}

export function deleteCurrentAvatar(token: string) {
  return request<ApiUser>('/api/users/me/avatar', token, { method: 'DELETE' })
}

export async function fetchAvatar(avatarUrl: string, token: string, signal?: AbortSignal): Promise<Blob> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${avatarUrl}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError('Could not connect to the server. Check your connection and try again.')
  }
  if (!response.ok) {
    let message = response.status === 401 ? 'Your session has expired. Please sign in again.' : 'Could not load the profile photo.'
    try {
      const data = await response.json() as { detail?: string }
      if (data.detail) message = data.detail
    } catch { /* Use the safe default message. */ }
    throw new ApiError(message, response.status)
  }
  return response.blob()
}

export function getMyWorkspaces(token: string, signal?: AbortSignal) {
  return request<ApiWorkspaceMembership[]>('/api/users/me/workspaces', token, { signal })
}

export function createWorkspace(name: string, token: string) {
  return request<ApiWorkspaceMembership>('/api/workspaces', token, {
    method: 'POST',
    body: JSON.stringify({ name }),
  })
}

export function updateCurrentUser(payload: { first_name: string; last_name: string; about_me?: string | null }, token: string) {
  return request<ApiUser>('/api/users/me', token, { method: 'PATCH', body: JSON.stringify(payload) })
}

export function changeCurrentUserPassword(payload: { current_password: string; new_password: string }, token: string) {
  return request<void>('/api/users/me/change-password', token, { method: 'POST', body: JSON.stringify(payload) })
}

export function getUserPreferences(token: string, signal?: AbortSignal) {
  return request<ApiUserPreferences>('/api/users/me/preferences', token, { signal })
}

export function updateUserPreferences(payload: ApiUserPreferences, token: string) {
  return request<ApiUserPreferences>('/api/users/me/preferences', token, { method: 'PATCH', body: JSON.stringify(payload) })
}

export function getWorkspaceSettings(workspaceId: number, token: string, signal?: AbortSignal) {
  return request<ApiWorkspaceSettings>(`/api/workspaces/${workspaceId}`, token, { signal })
}

export function updateWorkspaceSettings(workspaceId: number, name: string, token: string) {
  return request<ApiWorkspaceSettings>(`/api/workspaces/${workspaceId}`, token, {
    method: 'PATCH', body: JSON.stringify({ name }),
  })
}

export function getWorkspaceMembers(workspaceId: number, token: string, signal?: AbortSignal) {
  return request<ApiWorkspaceMember[]>(`/api/workspaces/${workspaceId}/members`, token, { signal })
}

export function getWorkspaceMember(workspaceId: number, memberId: number, token: string) {
  return request<ApiWorkspaceMember>(`/api/workspaces/${workspaceId}/members/${memberId}`, token)
}

export function updateWorkspaceMemberRole(workspaceId: number, memberId: number, position: WorkspacePosition, token: string) {
  return request<ApiWorkspaceMember>(`/api/workspaces/${workspaceId}/members/${memberId}/role`, token, {
    method: 'PATCH', body: JSON.stringify(position),
  })
}

export function removeWorkspaceMember(workspaceId: number, memberId: number, token: string) {
  return request<void>(`/api/workspaces/${workspaceId}/members/${memberId}`, token, { method: 'DELETE' })
}

export function getWorkspaceStats(workspaceId: number, token: string, signal?: AbortSignal) {
  return request<ApiWorkspaceStats>(`/api/workspaces/${workspaceId}/stats/activity`, token, { signal })
}

export function getWorkspaceInvitations(workspaceId: number, token: string, signal?: AbortSignal) {
  return request<ApiInvitation[]>(`/api/workspaces/${workspaceId}/invitations`, token, { signal })
}

export function getWorkspaceQualifications(workspaceId: number, token: string, signal?: AbortSignal, customOnly = false) {
  const query = customOnly ? '?custom_only=true' : ''
  return request<QualificationCatalog>(`/api/workspaces/${workspaceId}/qualifications${query}`, token, { signal })
}

export function createWorkspaceQualification(workspaceId: number, role: QualifiedRole, name: string, token: string) {
  return request<string>(`/api/workspaces/${workspaceId}/qualifications`, token, {
    method: 'POST', body: JSON.stringify({ role, name }),
  })
}

export function deleteWorkspaceQualification(workspaceId: number, role: QualifiedRole, name: string, token: string) {
  return request<void>(`/api/workspaces/${workspaceId}/qualifications`, token, {
    method: 'DELETE', body: JSON.stringify({ role, name }),
  })
}

export function createWorkspaceInvitation(workspaceId: number, email: string, position: WorkspacePosition<InviteRole>, token: string) {
  return request<ApiInvitation & { email_sent: boolean }>(`/api/workspaces/${workspaceId}/invitations`, token, {
    method: 'POST', body: JSON.stringify({ email, ...position }),
  })
}

export function revokeWorkspaceInvitation(workspaceId: number, invitationId: number, token: string) {
  return request<ApiInvitation>(`/api/workspaces/${workspaceId}/invitations/${invitationId}/revoke`, token, { method: 'POST' })
}

export function validateInvitation(invitationToken: string) {
  return request<Pick<ApiInvitation, 'workspace_id' | 'email' | 'role' | 'qualification' | 'expires_at' | 'status'> & { workspace_name: string }>(`/api/invitations/${encodeURIComponent(invitationToken)}`)
}

export function acceptInvitation(invitationToken: string, token: string) {
  return request<{ message: string }>(`/api/invitations/${encodeURIComponent(invitationToken)}/accept`, token, { method: 'POST' })
}

export function registerWithInvitation(payload: { username: string; first_name: string; last_name: string; email: string; password: string; token: string }) {
  return request<ApiUser & { access_token: string; token_type: string }>('/api/auth/register-with-invitation', undefined, {
    method: 'POST', body: JSON.stringify(payload),
  })
}
