import { useState } from 'react'
import UserAvatar from './UserAvatar'
import { getMemberInitials } from './memberProfile'
import './ProjectTaskBoard.css'

export const taskStatuses = ['New', 'In Progress', 'In Testing', 'Needs Fixes', 'Done'] as const
export const taskPriorities = ['Low', 'Medium', 'High'] as const

export type TaskVisibility = 'project' | 'restricted' | 'work' | 'private' | 'shared' | 'workspace'

export type ProjectTask = {
  id: number
  project_id: number | null
  project_name?: string | null
  my_minutes?: number
  tracked_label?: string
  tester_id?: number | null
  visibility?: TaskVisibility
  viewer_ids?: number[]
  source_label?: string
  source_kind?: 'project' | 'personal'
  title: string
  description: string | null
  status: typeof taskStatuses[number]
  priority: typeof taskPriorities[number]
  due_date: string | null
  assignee_ids: number[]
  created_by: number
  created_at: string
  updated_at: string
}

const nextTaskStatus: Partial<Record<ProjectTask['status'], ProjectTask['status']>> = {
  New: 'In Progress',
  'In Progress': 'In Testing',
  'In Testing': 'Done',
  'Needs Fixes': 'In Progress',
}

export function taskStatusOptions(current: ProjectTask['status']): ProjectTask['status'][] {
  const next = nextTaskStatus[current]
  return next ? [current, next] : [current]
}

export function canMoveTaskTo(current: ProjectTask['status'], destination: ProjectTask['status']) {
  return nextTaskStatus[current] === destination
}

const priorityRank = { Low: 1, Medium: 2, High: 3 }
const dateFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
})

export function formatTaskDate(date: string) {
  return dateFormat.format(new Date(date.slice(0, 10)))
}

export function TaskPriorityBadge({ priority }: { priority: ProjectTask['priority'] }) {
  return (
    <span className="task-board-priority" data-priority={priority}>
      <span className="task-board-priority-bars" aria-hidden="true">
        {Array.from({ length: priorityRank[priority] }, (_, index) => <i key={index} />)}
      </span>
      {priority}
    </span>
  )
}

function compareTasks(a: ProjectTask, b: ProjectTask) {
  return priorityRank[b.priority] - priorityRank[a.priority]
    || (a.due_date ?? '9999-99-99').localeCompare(b.due_date ?? '9999-99-99')
    || a.id - b.id
}

export type TaskPeople = ReadonlyMap<number, { name: string; position?: string; avatarUrl?: string | null; cacheKey: string }>

type Props = {
  tasks: ProjectTask[]
  assignees: TaskPeople
  onOpenTask: (task: ProjectTask) => void
  readOnly?: boolean
  onAddTask?: (status: ProjectTask['status']) => void
  showTaskContext?: boolean
  canMove?: (task: ProjectTask, status: ProjectTask['status']) => boolean
  onMoveTask?: (taskId: number, status: ProjectTask['status']) => void
  savingTaskIds?: ReadonlySet<number>
}

export default function ProjectTaskBoard({ tasks, assignees, onOpenTask, onAddTask, onMoveTask, showTaskContext = false, readOnly = false, canMove = (task, status) => canMoveTaskTo(task.status, status), savingTaskIds }: Props) {
  const [draggedTask, setDraggedTask] = useState<ProjectTask | null>(null)
  const now = new Date()
  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')

  return (
    <div className="task-board-scroll" role="region" aria-label="Tasks by status" tabIndex={0}>
      <div className="task-board">
        {taskStatuses.map((status) => {
          const columnTasks = tasks.filter((task) => task.status === status).sort(compareTasks)
          const dropTask = !readOnly && onMoveTask && draggedTask && canMove(draggedTask, status) ? draggedTask : null
          return (
            <section className="task-board-column" key={status} aria-label={status}
              data-drop-target={dropTask ? 'true' : undefined}
              onDragOver={(event) => {
                if (!dropTask) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
              }}
              onDrop={(event) => {
                if (!dropTask) return
                event.preventDefault()
                setDraggedTask(null)
                onMoveTask?.(dropTask.id, status)
              }}>
              <h3>{status} <span>{columnTasks.length}</span></h3>
              {columnTasks.length === 0 ? <p className="task-board-empty">No tasks</p> : (
                <ul className="task-board-list">
                  {columnTasks.map((task) => {
                    const saving = savingTaskIds?.has(task.id) ?? false
                    const assignedMembers = task.assignee_ids.flatMap((id) => {
                      const member = assignees.get(id)
                      return member ? [member] : []
                    })
                    const memberNames = assignedMembers.map(({ name, position }) => position ? `${name} (${position})` : name).join(', ')
                    const testerId = task.tester_id
                    const tester = testerId == null ? undefined : assignees.get(testerId)
                    const testerName = tester?.name ?? 'Project member'
                    const draggable = Boolean(!readOnly && !saving && onMoveTask && taskStatuses.some((status) => canMove(task, status)))
                    const overdue = task.due_date && task.status !== 'Done' && task.due_date < today
                    return (
                      <li key={task.id}>
                        <button type="button" className={`panel task-board-card${task.source_kind ? ` task-board-card-${task.source_kind}` : ''}`}
                          aria-haspopup="dialog" aria-busy={saving} onClick={() => onOpenTask(task)}
                          draggable={draggable}
                          onDragStart={(event) => {
                            if (!draggable) {
                              event.preventDefault()
                              return
                            }
                            event.dataTransfer.effectAllowed = 'move'
                            event.dataTransfer.setData('application/x-ochiva-task', String(task.id))
                            setDraggedTask(task)
                          }}
                          onDragEnd={() => setDraggedTask(null)}>
                          <span className="task-board-card-heading">
                            <strong>{task.title}{task.source_kind === 'personal' && task.visibility === 'private' && (
                              <span className="task-board-private-lock" role="img" aria-label="Private task" title="Private task">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <rect x="5" y="10" width="14" height="10" rx="2" /><path d="M8 10V7.5a4 4 0 0 1 8 0V10M12 14v2" />
                                </svg>
                              </span>
                            )}</strong>
                            <TaskPriorityBadge priority={task.priority} />
                          </span>
                          {task.source_label && <span className={`task-board-source task-board-source-${task.source_kind}`}>
                            <span aria-hidden="true">{task.source_kind === 'personal' ? '•' : '↗'}</span>{task.source_label}
                          </span>}
                          {task.tracked_label && <span className="task-board-description">Tracked today · {task.tracked_label}</span>}
                          {showTaskContext && !task.source_label && <span className="task-board-description">{task.project_name ?? 'Personal task'}{task.my_minutes ? ` · ${task.my_minutes} min recorded` : ''}</span>}
                          {saving && <span className="task-board-description" role="status">Saving status...</span>}
                          {task.description && <span className="task-board-description">{task.description}</span>}
                          <span className={`task-board-meta${testerId != null ? ' task-board-meta-with-tester' : ''}`}>
                            {assignedMembers.length > 0 ? (
                              <span className="task-board-avatars" role="img" aria-label={`Assigned to ${memberNames}`} title={memberNames}>
                                {assignedMembers.slice(0, 3).map(({ name, avatarUrl, cacheKey }) => (
                                  <UserAvatar
                                    key={cacheKey}
                                    className="users-avatar"
                                    avatarUrl={avatarUrl}
                                    cacheKey={cacheKey}
                                    alt={name}
                                    initials={getMemberInitials(name)}
                                  />
                                ))}
                                {assignedMembers.length > 3 && (
                                  <span className="users-avatar">+{assignedMembers.length - 3}</span>
                                )}
                              </span>
                            ) : <span>Unassigned</span>}
                            {testerId != null && (
                              <span className="task-board-tester" role="img" aria-label={`Tester: ${testerName}`} title={`Tester: ${testerName}`}>
                                <span>Tester</span>
                                <UserAvatar
                                  className="users-avatar"
                                  avatarUrl={tester?.avatarUrl}
                                  cacheKey={tester?.cacheKey ?? String(testerId)}
                                  alt={testerName}
                                  initials={getMemberInitials(testerName)}
                                />
                              </span>
                            )}
                            {task.due_date && (
                              <time dateTime={task.due_date} className={overdue ? 'task-board-overdue' : undefined}>
                                {overdue ? 'Overdue · ' : 'Due '}{formatTaskDate(task.due_date)}
                              </time>
                            )}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
              {onAddTask && !readOnly && (
                <button type="button" className="button button-outline button-small task-board-add" aria-label={`Add task in ${status}`} aria-haspopup="dialog" onClick={() => onAddTask(status)}>
                  <span aria-hidden="true">+</span> Add task
                </button>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
