import { useState } from 'react'
import TaskAttachments from './TaskAttachments'
import TaskComments from './TaskComments'
import useTaskCommentActivity from './useTaskCommentActivity'
import './TaskAttachments.css'
import UserAvatar from './UserAvatar'
import { getMemberInitials } from './memberProfile'
import { formatTaskDate, TaskPriorityBadge, type ProjectTask, type TaskPeople } from './ProjectTaskBoard'
import { visibilityLabels } from './TaskVisibilityFields'
import TaskTestingControls, { type TaskTestingActions } from '../features/testing/TaskTestingControls'
import TaskStatusHistory from '../features/testing/TaskStatusHistory'
import '../features/testing/testingWorkflow.css'

type Props = {
  task: ProjectTask
  projectId: number
  assignees: TaskPeople
  currentUserId: number | null
  canManageProject: boolean
  onTrackTime?: () => void
  testing?: TaskTestingActions
}

export default function ProjectTaskPreview({
  task, projectId, assignees, currentUserId, canManageProject, onTrackTime, testing,
}: Props) {
  const [attachmentVersion, setAttachmentVersion] = useState(0)
  const [feedbackSelection, setFeedbackSelection] = useState<{ taskPath: string; id: number }>()
  const taskPath = `/projects/${projectId}/tasks/${task.id}`
  const activityRevision = useTaskCommentActivity(taskPath)
  const currentTesterId = task.tester_id
  const previewTester = currentTesterId == null ? undefined : assignees.get(currentTesterId)
  const previewTesterName = previewTester?.name ?? 'Project member'

  function viewFeedback(id: number) {
    setFeedbackSelection({ taskPath, id })
  }

  return (
    <>
      <dl className="task-preview-details">
        <div><dt>Status</dt><dd>{task.status}</dd></div>
        {task.visibility && <div><dt>Visibility</dt><dd>{visibilityLabels[task.visibility]}</dd></div>}
        <div><dt>Priority</dt><dd><TaskPriorityBadge priority={task.priority} /></dd></div>
        <div>
          <dt>Deadline</dt>
          <dd>{task.due_date ? <time dateTime={task.due_date}>{formatTaskDate(task.due_date)}</time> : 'Not set'}</dd>
        </div>
      </dl>
      {task.description && <p className="task-preview-description">{task.description}</p>}
      {onTrackTime && <div className="dialog-actions">
        <button type="button" className="button button-outline" onClick={onTrackTime}>Track time</button>
      </div>}
      <dl className="task-preview-assignees">
        <div>
          <dt>Assignees</dt>
          <dd>{task.assignee_ids.length ? (
            <ul>
              {task.assignee_ids.map((id) => {
                const member = assignees.get(id)
                const name = member?.name ?? 'Project member'
                return (
                  <li key={id}>
                    <UserAvatar className="users-avatar" avatarUrl={member?.avatarUrl} cacheKey={member?.cacheKey ?? String(id)} initials={getMemberInitials(name)} alt={name} />
                    <span>{name}{member?.position && ` · ${member.position}`}</span>
                  </li>
                )
              })}
            </ul>
          ) : 'Unassigned'}</dd>
        </div>
        {currentTesterId != null && (
          <div>
            <dt>Tester</dt>
            <dd>
              <ul>
                <li>
                  <UserAvatar className="users-avatar" avatarUrl={previewTester?.avatarUrl}
                    cacheKey={previewTester?.cacheKey ?? String(currentTesterId)}
                    initials={getMemberInitials(previewTesterName)} alt={previewTesterName} />
                  <span>{previewTesterName}</span>
                </li>
              </ul>
            </dd>
          </div>
        )}
      </dl>
      <TaskAttachments
          key={`${task.id}:${attachmentVersion}`}
          taskPath={taskPath}
        taskId={task.id}
        currentUserId={currentUserId}
        canManageProject={canManageProject}
      />
        <TaskComments key={taskPath} taskPath={taskPath} status={task.status} activityRevision={activityRevision} onViewFeedback={viewFeedback} />
        <TaskStatusHistory key={task.id} taskPath={taskPath} status={task.status} activityRevision={activityRevision}
          feedbackSelection={feedbackSelection?.taskPath === taskPath ? feedbackSelection : undefined}
          onViewFeedback={viewFeedback} />
        {testing && <TaskTestingControls key={task.id} {...testing} taskId={task.id} taskPath={taskPath}
          projectId={projectId} onUploaded={() => setAttachmentVersion((version) => version + 1)} />}
      <p className="task-preview-meta">
        Created by {assignees.get(task.created_by)?.name ?? 'Former project member'}
        {' · '}<time dateTime={task.created_at}>{formatTaskDate(task.created_at)}</time>
        {task.updated_at.slice(0, 10) !== task.created_at.slice(0, 10) && (
          <> {'· Updated '}<time dateTime={task.updated_at}>{formatTaskDate(task.updated_at)}</time></>
        )}
      </p>
    </>
  )
}
