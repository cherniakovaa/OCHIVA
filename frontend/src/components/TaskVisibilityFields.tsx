import { useState } from 'react'
import type { ProjectTask, TaskPeople, TaskVisibility } from './ProjectTaskBoard'
import TaskAssigneePicker from './TaskAssigneePicker'

export const visibilityLabels: Record<TaskVisibility, string> = {
  project: 'Project members',
  restricted: 'Restricted',
  work: 'Owner and Workspace Admins',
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
  const [visibility, setVisibility] = useState(task?.visibility ?? (personal ? 'work' : 'project'))
  const options = personal ? ['work', 'private'] as const : ['project', 'restricted'] as const
  return <>
    <fieldset className="task-visibility-options" disabled={disabled}>
      <legend>Who can see this task?</legend>
      {options.map((option) => (
        <label key={option} className="task-visibility-option">
          <input type="radio" name="visibility" value={option} checked={visibility === option} onChange={() => setVisibility(option)} />
          <span>{visibilityLabels[option]}</span>
        </label>
      ))}
    </fieldset>
    {visibility === 'restricted' && <p className="task-review-note">Project managers, authorized Workspace Admins, assignees and the Tester have access.</p>}
    {(visibility === 'shared' || visibility === 'restricted') &&
      <TaskAssigneePicker fieldName="viewer_ids" members={people} initialIds={task?.viewer_ids} disabled={disabled} />}
    {personal && visibility === 'work' && <p className="task-review-note">Workspace Admins can view the task. Only you can edit or delete it.</p>}
  </>
}
