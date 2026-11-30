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
  project: WorkProject
  title: string
  status: WorkTaskStatus
  priority: WorkTaskPriority
  dueDate: string | null
  assignees: string[]
  updatedAt: string
}

export type WorkPersonalTask = {
  kind: 'personal'
  id: number
  project: WorkProject | null
  title: string
  description: string | null
  status: WorkTaskStatus
  priority: WorkTaskPriority
  dueDate: string | null
  ownerId: number
  ownerName: string
  updatedAt: string
}

export type WorkTask = WorkProjectTask | WorkPersonalTask

export type ProjectManagerWork = {
  id: number
  name: string
  avatarUrl?: string | null
  projects: WorkProject[]
  tasks: WorkTask[]
}
