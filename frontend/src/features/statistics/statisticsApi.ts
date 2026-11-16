import { personalStatistics, projectStatistics, statisticsProjects, workspaceStatistics } from './mockData'
import type { PersonalStatistics, ProjectStatistics, StatisticsProject, WorkspaceStatistics } from './types'

export type StatisticsPreviewData = {
  projects: StatisticsProject[]
  workspace: WorkspaceStatistics
  projectStatistics: Record<string, ProjectStatistics>
  personalStatistics: Record<string, PersonalStatistics>
}

/** Temporary data access layer. Replace this implementation with fetch calls after the backend API is ready. */
export async function fetchStatisticsPreview(): Promise<StatisticsPreviewData> {
  return Promise.resolve({ projects: statisticsProjects, workspace: workspaceStatistics, projectStatistics, personalStatistics })
}
