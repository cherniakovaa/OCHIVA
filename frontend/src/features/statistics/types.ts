export type WorkspaceRole = 'Admin' | 'Member'
export type ProjectRole = 'PM' | 'Employee' | 'Tester'
export type StatisticsScenario = 'workspace-admin' | 'project-pm' | 'project-employee' | 'project-tester' | 'multi-project'
export type TaskStatus = 'New' | 'In Progress' | 'In Testing' | 'Needs Fixes' | 'Done'

export type StatisticsProject = {
  id: string
  name: string
}

export type ProjectStatistics = {
  projectId: string
  projectName: string
  totalTasks: number
  completedTasks: number
  overdueTasks: number
  totalTimeSpentMinutes: number
  taskStatusDistribution: Record<TaskStatus, number>
  teamWorkload: Array<{ label: string; value: number }>
}

export type PersonalStatistics = {
  projectId: string
  projectName: string
  role: Exclude<ProjectRole, 'PM'>
  assignedTasks: number
  completedTasks: number
  overdueTasks: number
  timeSpentMinutes: number
  tasksByStatus: Record<TaskStatus, number>
  completedOverTime: Array<{ label: string; value: number }>
}

export type WorkspaceStatistics = {
  totalProjects: number
  totalTasks: number
  completedTasks: number
  overdueTasks: number
  totalTimeSpentMinutes: number
  projectProgress: Array<{ label: string; value: number }>
  activeTasksByProject: Array<{ label: string; value: number }>
}

