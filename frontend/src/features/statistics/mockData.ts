import type { PersonalStatistics, ProjectStatistics, StatisticsProject, StatisticsScenario, TaskStatus, WorkspaceStatistics } from './types'

export const statisticsProjects: StatisticsProject[] = [
  { id: 'project-a', name: 'Website redesign' },
  { id: 'project-b', name: 'Mobile application' },
  { id: 'project-c', name: 'QA automation' },
]

const emptyStatuses = (): Record<TaskStatus, number> => ({
  New: 0,
  'In Progress': 0,
  'In Testing': 0,
  'Needs Fixes': 0,
  Done: 0,
})

export const projectStatistics: Record<string, ProjectStatistics> = {
  'project-a': {
    projectId: 'project-a', projectName: 'Website redesign', totalTasks: 24, completedTasks: 15, overdueTasks: 2,
    totalTimeSpentMinutes: 1860,
    taskStatusDistribution: { ...emptyStatuses(), New: 3, 'In Progress': 4, 'In Testing': 2, 'Needs Fixes': 0, Done: 15 },
    teamWorkload: [{ label: 'Alina', value: 5 }, { label: 'Nastya', value: 4 }, { label: 'Karina', value: 3 }, { label: 'Unassigned', value: 2 }],
  },
  'project-b': {
    projectId: 'project-b', projectName: 'Mobile application', totalTasks: 31, completedTasks: 18, overdueTasks: 4,
    totalTimeSpentMinutes: 2440,
    taskStatusDistribution: { ...emptyStatuses(), New: 4, 'In Progress': 6, 'In Testing': 3, 'Needs Fixes': 0, Done: 18 },
    teamWorkload: [{ label: 'Alina', value: 7 }, { label: 'Karina', value: 5 }, { label: 'Nastya', value: 4 }, { label: 'Unassigned', value: 1 }],
  },
  'project-c': {
    projectId: 'project-c', projectName: 'QA automation', totalTasks: 19, completedTasks: 11, overdueTasks: 1,
    totalTimeSpentMinutes: 920,
    taskStatusDistribution: { ...emptyStatuses(), New: 2, 'In Progress': 2, 'In Testing': 3, 'Needs Fixes': 1, Done: 11 },
    teamWorkload: [{ label: 'Nastya', value: 4 }, { label: 'Karina', value: 2 }, { label: 'Unassigned', value: 1 }],
  },
}

export const workspaceStatistics: WorkspaceStatistics = {
  totalProjects: 3,
  totalTasks: 74,
  completedTasks: 44,
  overdueTasks: 7,
  totalTimeSpentMinutes: 5220,
  projectProgress: [{ label: 'Website redesign', value: 63 }, { label: 'Mobile application', value: 58 }, { label: 'QA automation', value: 58 }],
  activeTasksByProject: [{ label: 'Website redesign', value: 9 }, { label: 'Mobile application', value: 13 }, { label: 'QA automation', value: 8 }],
}

export const personalStatistics: Record<string, PersonalStatistics> = {
  'project-a': {
    projectId: 'project-a', projectName: 'Website redesign', role: 'Employee', assignedTasks: 8, completedTasks: 5, overdueTasks: 1,
    timeSpentMinutes: 620, tasksByStatus: { ...emptyStatuses(), New: 1, 'In Progress': 1, 'In Testing': 1, Done: 5 },
    completedOverTime: [{ label: 'Week 1', value: 1 }, { label: 'Week 2', value: 2 }, { label: 'Week 3', value: 1 }, { label: 'Week 4', value: 1 }],
  },
  'project-b': {
    projectId: 'project-b', projectName: 'Mobile application', role: 'Employee', assignedTasks: 7, completedTasks: 3, overdueTasks: 1,
    timeSpentMinutes: 410, tasksByStatus: { ...emptyStatuses(), New: 2, 'In Progress': 2, Done: 3 },
    completedOverTime: [{ label: 'Week 1', value: 0 }, { label: 'Week 2', value: 1 }, { label: 'Week 3', value: 1 }, { label: 'Week 4', value: 1 }],
  },
  'project-c': {
    projectId: 'project-c', projectName: 'QA automation', role: 'Tester', assignedTasks: 6, completedTasks: 4, overdueTasks: 0,
    timeSpentMinutes: 280, tasksByStatus: { ...emptyStatuses(), 'In Testing': 2, 'Needs Fixes': 0, Done: 4 },
    completedOverTime: [{ label: 'Week 1', value: 1 }, { label: 'Week 2', value: 1 }, { label: 'Week 3', value: 2 }, { label: 'Week 4', value: 0 }],
  },
}

export const scenarioLabels: Record<StatisticsScenario, string> = {
  'workspace-admin': 'Workspace Admin',
  'project-pm': 'Project Manager',
  'project-employee': 'Employee',
  'project-tester': 'Tester',
  'multi-project': 'PM in A / Employee in B',
}

