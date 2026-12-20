import { request } from './users'
import { getDateKey } from '../features/calendar/calendarUtils'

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
  visibility: 'work' | 'private'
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
  visibility?: 'work' | 'private'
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
  visibility?: 'work' | 'private'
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

export type PMWorkTimeSummary = {
  tasks: Array<{
    project_manager_id: number
    personal_task_id: number
    tracked_seconds: number
  }>
}

export const pmWorkTimeKey = (projectManagerId: number, personalTaskId: number) => `${projectManagerId}:${personalTaskId}`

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

export function getPMWorkTimeSummary(workspaceId: number, token: string, start: string, end: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ start, end })
  return request<PMWorkTimeSummary>(`/api/workspaces/${workspaceId}/pm-work/time-summary?${query}`, token, { signal })
}


export const taskLink = (taskId: number, projectId: number | null) =>
  projectId === null ? `/my-work?task=${taskId}` : `/projects/${projectId}?task=${taskId}`

export function reportPeriod() {
  const now = new Date()
  return { start: getDateKey(new Date(now.getFullYear(), now.getMonth(), 1)), end: getDateKey(now) }
}

export function formatWorkMinutes(minutes: number) {
  const hours = Math.floor(minutes / 60)
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

export type WorkSearchResult = {
  title: string
  project_id: number | null
  task_id: number | null
  project_name: string | null
}

export async function searchMyWorkspace(workspaceId: number, query: string, token: string, signal?: AbortSignal) {
  const work = await getMyWork(workspaceId, token, signal)
  const term = query.toLocaleLowerCase()
  const matches = (title: string) => title.toLocaleLowerCase().includes(term)
  const projects: WorkSearchResult[] = work.projects.filter(({ name }) => matches(name)).slice(0, 8)
    .map(({ id, name }) => ({ title: name, project_id: id, task_id: null, project_name: null }))
  const tasks: WorkSearchResult[] = [
    ...work.personal_tasks.map((task) => ({
      title: task.title, project_id: null, task_id: task.id, project_name: null,
    })),
  ]
  return [...projects, ...tasks.filter(({ title }) => matches(title)).slice(0, 12)]
}
