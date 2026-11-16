import type { ProjectRole, StatisticsScenario } from './types'

export type StatisticsAccess = {
  workspaceAdmin: boolean
  projectRole?: ProjectRole
  canViewProject: boolean
  canViewPersonal: boolean
}

export function getStatisticsAccess(scenario: StatisticsScenario, projectId: string): StatisticsAccess {
  if (scenario === 'workspace-admin') return { workspaceAdmin: true, canViewProject: true, canViewPersonal: true }
  if (scenario === 'project-pm') return { workspaceAdmin: false, projectRole: 'PM', canViewProject: projectId === 'project-a', canViewPersonal: projectId === 'project-a' }
  if (scenario === 'project-tester') return { workspaceAdmin: false, projectRole: 'Tester', canViewProject: false, canViewPersonal: projectId === 'project-c' }
  if (scenario === 'multi-project') return { workspaceAdmin: false, projectRole: projectId === 'project-a' ? 'PM' : projectId === 'project-b' ? 'Employee' : undefined, canViewProject: projectId === 'project-a', canViewPersonal: projectId === 'project-a' || projectId === 'project-b' }
  return { workspaceAdmin: false, projectRole: 'Employee', canViewProject: false, canViewPersonal: projectId === 'project-b' }
}

