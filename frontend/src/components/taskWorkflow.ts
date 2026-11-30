import type { ProjectTask } from './ProjectTaskBoard'

const workTransitions: Partial<Record<ProjectTask['status'], ProjectTask['status']>> = {
  New: 'In Progress',
  'Needs Fixes': 'In Progress',
  'In Progress': 'In Testing',
}

export function assignedTaskTransition(task: ProjectTask, userId: number | null, projectRole?: string) {
  if (userId === null) return undefined
  if (task.status === 'In Testing' && task.tester_id === userId && projectRole === 'tester') return 'Done'
  return task.assignee_ids.includes(userId) ? workTransitions[task.status] : undefined
}
