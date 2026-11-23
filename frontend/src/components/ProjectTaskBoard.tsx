import UserAvatar from './UserAvatar'
import { getMemberInitials } from './memberProfile'
import './ProjectTaskBoard.css'

export const taskStatuses = ['New', 'In Progress', 'In Testing', 'Needs Fixes', 'Done'] as const
export const taskPriorities = ['Low', 'Medium', 'High'] as const

export type ProjectTask = {
  id: number
  project_id: number
  title: string
  description: string | null
  status: typeof taskStatuses[number]
  priority: typeof taskPriorities[number]
  due_date: string | null
  assignee_ids: number[]
}

const priorityRank = { Low: 1, Medium: 2, High: 3 }
const dateFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
})

export function formatTaskDate(date: string) {
  return dateFormat.format(new Date(date))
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

type Props = {
  tasks: ProjectTask[]
  assignees: ReadonlyMap<number, { name: string; avatarUrl?: string | null; cacheKey: string }>
  onOpenTask: (task: ProjectTask) => void
  onAddTask: (status: ProjectTask['status']) => void
}

export default function ProjectTaskBoard({ tasks, assignees, onOpenTask, onAddTask }: Props) {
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
          return (
            <section className="task-board-column" key={status} aria-label={status}>
              <h3>{status} <span>{columnTasks.length}</span></h3>
              {columnTasks.length === 0 ? <p className="task-board-empty">No tasks</p> : (
                <ul className="task-board-list">
                  {columnTasks.map((task) => {
                    const assignedMembers = task.assignee_ids.flatMap((id) => {
                      const member = assignees.get(id)
                      return member ? [member] : []
                    })
                    const memberNames = assignedMembers.map(({ name }) => name).join(', ')
                    const overdue = task.due_date && task.status !== 'Done' && task.due_date < today
                    return (
                      <li key={task.id}>
                        <button type="button" className="panel task-board-card" aria-haspopup="dialog" onClick={() => onOpenTask(task)}>
                          <span className="task-board-card-heading">
                            <strong>{task.title}</strong>
                            <TaskPriorityBadge priority={task.priority} />
                          </span>
                          {task.description && <span className="task-board-description">{task.description}</span>}
                          <span className="task-board-meta">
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
              <button
                type="button"
                className="task-board-add"
                aria-label={`Add task in ${status}`}
                aria-haspopup="dialog"
                onClick={() => onAddTask(status)}
              >
                <span aria-hidden="true">+</span> Add task
              </button>
            </section>
          )
        })}
      </div>
    </div>
  )
}
