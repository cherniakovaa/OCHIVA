import { request } from './users'

export type WorkTaskStatus = 'New' | 'In Progress' | 'In Testing' | 'Needs Fixes' | 'Done'
export type WorkTaskPriority = 'Low' | 'Medium' | 'High'

export type PersonalTask = {
  id: number
  owner_id: number
  workspace_id: number
  project_id: number | null
  title: string
  description: string | null
  status: WorkTaskStatus
  priority: WorkTaskPriority
  due_date: string | null
  created_at: string
  updated_at: string
}

export type MyWorkProjectTask = {
  id: number
  project_id: number
  project_name: string
  title: string
  description: string | null
  status: WorkTaskStatus
  priority: WorkTaskPriority
  due_date: string | null
  assignee_ids: number[]
  created_by: number
  created_at: string
  updated_at: string
}

export type MyWorkProject = {
  id: number
  name: string
}

export type MyWorkResponse = {
  personal_tasks: PersonalTask[]
  project_tasks: MyWorkProjectTask[]
  projects: MyWorkProject[]
}

export type PersonalTaskPayload = {
  title: string
  description?: string | null
  project_id?: number | null
  status?: WorkTaskStatus
  priority?: WorkTaskPriority
  due_date?: string | null
}

export type PMWorkProject = {
  id: number
  name: string
}

export type PMWorkTask = {
  id: number
  project_id: number | null
  project_name: string | null
  title: string
  description: string | null
  status: WorkTaskStatus
  priority: WorkTaskPriority
  due_date: string | null
  assignee_ids: number[]
  owner_id?: number | null
  created_by?: number | null
  created_at: string
  updated_at: string
}

export type ProjectManager = {
  user_id: number
  username: string
  first_name: string | null
  last_name: string | null
  avatar_url: string | null
  projects: PMWorkProject[]
  personal_tasks: PMWorkTask[]
  managed_project_tasks: PMWorkTask[]
  assigned_to_pm: PMWorkTask[]
  active_task_count: number
  completed_task_count: number
  overdue_task_count: number
}

export type ProjectManagerSummary = Pick<ProjectManager, 'user_id' | 'username' | 'first_name' | 'last_name' | 'avatar_url' | 'projects'>

export type PMWorkResponse = {
  project_managers: ProjectManager[]
}

export function getMyWork(workspaceId: number, token: string, signal?: AbortSignal) {
  return request<MyWorkResponse>(`/api/workspaces/${workspaceId}/work/my`, token, { signal })
}

export function getPersonalTasks(workspaceId: number, token: string, signal?: AbortSignal) {
  return request<PersonalTask[]>(`/api/workspaces/${workspaceId}/personal-tasks`, token, { signal })
}

export function createPersonalTask(workspaceId: number, payload: PersonalTaskPayload, token: string) {
  return request<PersonalTask>(`/api/workspaces/${workspaceId}/personal-tasks`, token, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updatePersonalTask(workspaceId: number, taskId: number, payload: Partial<PersonalTaskPayload>, token: string) {
  return request<PersonalTask>(`/api/workspaces/${workspaceId}/personal-tasks/${taskId}`, token, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export function updatePersonalTaskStatus(workspaceId: number, taskId: number, status: WorkTaskStatus, token: string) {
  return request<PersonalTask>(`/api/workspaces/${workspaceId}/personal-tasks/${taskId}/status`, token, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  })
}

export function deletePersonalTask(workspaceId: number, taskId: number, token: string) {
  return request<void>(`/api/workspaces/${workspaceId}/personal-tasks/${taskId}`, token, {
    method: 'DELETE',
  })
}

export function getProjectManagers(workspaceId: number, token: string, signal?: AbortSignal) {
  return request<ProjectManagerSummary[]>(`/api/workspaces/${workspaceId}/project-managers`, token, { signal })
}

export function getPMWork(workspaceId: number, token: string, projectManagerId?: number, signal?: AbortSignal) {
  const query = projectManagerId === undefined ? '' : `?project_manager_id=${projectManagerId}`
  return request<PMWorkResponse>(`/api/workspaces/${workspaceId}/pm-work${query}`, token, { signal })
}
