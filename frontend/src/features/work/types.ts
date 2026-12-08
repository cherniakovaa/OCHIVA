export const workTaskStatuses = ['New', 'In Progress', 'In Testing', 'Needs Fixes', 'Done'] as const
export type WorkTaskStatus = typeof workTaskStatuses[number]

export const workTaskPriorities = ['Low', 'Medium', 'High'] as const
export type WorkTaskPriority = typeof workTaskPriorities[number]

export type WorkProject = {
  id: number
  name: string
}

export type WorkProjectTask = {
  kind: 'project'
  id: number
  apiId: number
  project: WorkProject
  title: string
  description?: string | null
  status: WorkTaskStatus
  priority: WorkTaskPriority
  dueDate: string | null
  assignees: string[]
  assigneeIds?: number[]
  createdById?: number | null
  createdAt?: string
  updatedAt: string
}

export type WorkPersonalTask = {
  kind: 'personal'
  id: number
  apiId: number
  project: WorkProject | null
  title: string
  description: string | null
  status: WorkTaskStatus
  priority: WorkTaskPriority
  dueDate: string | null
  ownerId: number
  ownerName: string
  createdAt?: string
  updatedAt: string
  visibility: 'work' | 'private'
}

export type WorkTask = WorkProjectTask | WorkPersonalTask

export type ProjectManagerWork = {
  id: number
  name: string
  avatarUrl?: string | null
  projects: WorkProject[]
  tasks: WorkTask[]
}
