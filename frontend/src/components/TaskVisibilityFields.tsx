import { useId, useState } from 'react'
import type { ProjectTask, TaskPeople, TaskVisibility } from './ProjectTaskBoard'
import TaskAssigneePicker from './TaskAssigneePicker'

export const visibilityLabels: Record<TaskVisibility, string> = {
  project: 'Project members',
  restricted: 'Restricted',
  private: 'Only me',
  shared: 'Selected people',
  workspace: 'Everyone in this workspace',
}

export default function TaskVisibilityFields({ personal = false, task, people, disabled }: {
  personal?: boolean
  task?: ProjectTask | null
  people: TaskPeople
  disabled: boolean
}) {
  const id = useId()
  const [visibility, setVisibility] = useState(task?.visibility ?? (personal ? 'private' : 'project'))
  const options = personal ? ['private', 'shared', 'workspace'] as const : ['project', 'restricted'] as const
  return <>
    <label htmlFor={id}>Who can see this task?</label>
    <select id={id} name="visibility" className="project-select" value={visibility} disabled={disabled} onChange={(event) => setVisibility(event.currentTarget.value as TaskVisibility)}>
      {options.map((option) => <option key={option} value={option}>{visibilityLabels[option]}</option>)}
    </select>
    {visibility === 'restricted' && <p className="task-review-note">Project managers, authorized Workspace Admins, assignees and the Tester have access.</p>}
    {(visibility === 'shared' || visibility === 'restricted') &&
      <TaskAssigneePicker fieldName="viewer_ids" members={people} initialIds={task?.viewer_ids} disabled={disabled} />}
    {personal && visibility !== 'private' && <p className="task-review-note">People with access can view the task and its attachments. Only you can edit or delete it.</p>}
  </>
}
