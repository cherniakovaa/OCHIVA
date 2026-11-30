import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from 'react'
import { workTaskStatuses, type WorkPersonalTask, type WorkProject, type WorkTask, type WorkTaskPriority, type WorkTaskStatus } from './types'
import { createPersonalTask as createPersonalTaskApi, getMyWork, type MyWorkResponse } from '../../api/work'
import ProjectTaskBoard, { formatTaskDate, TaskPriorityBadge, type ProjectTask } from '../../components/ProjectTaskBoard'
import DatePicker from '../../components/DatePicker'
import UserAvatar from '../../components/UserAvatar'
import { getMemberInitials } from '../../components/memberProfile'

type WorkPageProps = {
  workspaceId?: number | null
  workspaceName: string
  role: 'Admin' | 'PM'
  ownerId?: number
  ownerName?: string
  ownerAvatarUrl?: string | null
  initialTasks?: WorkTask[]
  title?: string
  description?: string
  allowCreate?: boolean
  headerExtra?: ReactNode
  initialFilter?: TaskFilter
  allowMove?: boolean
  showHeader?: boolean
  assigneeDirectory?: ReadonlyMap<number, WorkAssignee>
}
type TaskFilter = 'all' | 'project' | 'personal' | 'overdue'

type WorkAssignee = { name: string; position?: string; avatarUrl?: string | null; cacheKey: string }

type PersonalTaskForm = {
  title: string
  description: string
  projectId: string
  status: WorkTaskStatus
  priority: WorkTaskPriority
  dueDate: string
}

function isOverdue(task: WorkTask) {
  return Boolean(task.dueDate && task.status !== 'Done' && task.dueDate < '2026-11-26')
}

function SummaryCard({ label, value, tone }: { label: string; value: number; tone?: 'accent' | 'danger' }) {
  return <div className={`work-summary-card${tone ? ` is-${tone}` : ''}`}><span>{label}</span><strong>{value}</strong></div>
}

const PERSONAL_TASK_ID_OFFSET = 1_000_000_000

function mapMyWorkResponse(data: MyWorkResponse, ownerName: string): { tasks: WorkTask[]; projects: WorkProject[] } {
  const projects = data.projects.map((project) => ({ id: project.id, name: project.name }))
  const projectById = new Map(projects.map((project) => [project.id, project]))
  const personalTasks: WorkPersonalTask[] = data.personal_tasks.map((task) => ({
    kind: 'personal',
    id: task.id + PERSONAL_TASK_ID_OFFSET,
    apiId: task.id,
    project: task.project_id === null ? null : projectById.get(task.project_id) ?? null,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: task.due_date,
    ownerId: task.owner_id,
    ownerName,
    updatedAt: task.updated_at,
  }))
  const projectTasks = data.project_tasks.map((task) => ({
    kind: 'project' as const,
    id: task.id,
    apiId: task.id,
    project: projectById.get(task.project_id) ?? { id: task.project_id, name: task.project_name },
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: task.due_date,
    assignees: task.assignee_ids.map(String),
    assigneeIds: task.assignee_ids,
    createdById: task.created_by,
    createdAt: task.created_at,
    updatedAt: task.updated_at,
  }))
  return { tasks: [...projectTasks, ...personalTasks], projects }
}

export default function WorkPage({ workspaceId, workspaceName, role, ownerId = 10, ownerName = 'Karina', ownerAvatarUrl, initialTasks, title = 'My Work', description = 'Keep project responsibilities and personal work in one place.', allowCreate = true, headerExtra, initialFilter = 'personal', allowMove = true, showHeader = true, assigneeDirectory }: WorkPageProps) {
  const [filter, setFilter] = useState<TaskFilter>(initialFilter)
  const [projectId, setProjectId] = useState('all')
  const [allTasks, setAllTasks] = useState<WorkTask[]>(() => initialTasks ?? [])
  const [availableProjects, setAvailableProjects] = useState<WorkProject[]>([])
  const [loading, setLoading] = useState(!initialTasks && workspaceId !== null && workspaceId !== undefined)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [personalTaskFormOpen, setPersonalTaskFormOpen] = useState(false)
  const [personalTaskSubmitting, setPersonalTaskSubmitting] = useState(false)
  const [personalTaskError, setPersonalTaskError] = useState<string | null>(null)
  const [previewTask, setPreviewTask] = useState<WorkTask | null>(null)
  const [personalTaskForm, setPersonalTaskForm] = useState<PersonalTaskForm>({ title: '', description: '', projectId: '', status: 'New', priority: 'Medium', dueDate: '' })
  useEffect(() => {
    if (initialTasks || workspaceId === null || workspaceId === undefined) return
    const token = localStorage.getItem('access_token')
    if (!token) {
      setLoadError('Your session has expired. Please sign in again.')
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setLoadError(null)
    getMyWork(workspaceId, token, controller.signal)
      .then((data) => {
        const mapped = mapMyWorkResponse(data, ownerName)
        setAllTasks(mapped.tasks)
        setAvailableProjects(mapped.projects)
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setLoadError(error instanceof Error ? error.message : 'Could not load your work.')
      })
      .finally(() => setLoading(false))
    return () => controller.abort()
  }, [initialTasks, ownerName, workspaceId])

  const projects = useMemo<WorkProject[]>(
    () => availableProjects.length ? availableProjects : [...new Map(allTasks.flatMap((task) => task.project ? [[task.project.id, task.project] as const] : [])).values()],
    [allTasks, availableProjects],
  )
  const filteredTasks = allTasks.filter((task) => {
    const matchesType = filter === 'all' || (filter === 'project' && task.kind === 'project') || (filter === 'personal' && task.kind === 'personal') || (filter === 'overdue' && isOverdue(task))
    const matchesProject = projectId === 'all' || task.project?.id === Number(projectId)
    return matchesType && matchesProject
  })
  const activeTasks = allTasks.filter((task) => task.status !== 'Done').length
  const overdueTasks = allTasks.filter(isOverdue).length
  const personalTasks = allTasks.filter((task) => task.kind === 'personal').length
  const boardTasks = filteredTasks.map<ProjectTask>((task) => ({
    id: task.id,
    project_id: task.project?.id ?? 0,
    title: task.title,
    description: task.kind === 'personal' ? task.description : null,
    status: task.status,
    priority: task.priority,
    due_date: task.dueDate,
    assignee_ids: task.kind === 'personal' ? [task.ownerId] : task.assigneeIds ?? task.assignees.map((_, index) => index + 1),
    created_by: task.kind === 'personal' ? task.ownerId : 0,
    created_at: task.updatedAt,
    updated_at: task.updatedAt,
    source_label: task.kind === 'personal' ? 'Personal task' : `Project task · ${task.project.name}`,
    source_kind: task.kind,
  }))
  const assignees = useMemo(() => {
    const result = new Map<number, WorkAssignee>([
    [10, { name: 'Karina', position: 'Project Manager', cacheKey: 'work-karina' }],
    [11, { name: 'Alina', position: 'Project Manager', cacheKey: 'work-alina' }],
    [1, { name: 'Nastya', position: 'Employee', cacheKey: 'work-nastya' }],
    [2, { name: 'Tester', position: 'Tester', cacheKey: 'work-tester' }],
    [ownerId, { name: ownerName, position: role === 'Admin' ? 'Admin' : 'Project Manager', avatarUrl: ownerAvatarUrl, cacheKey: `work-owner-${ownerId}` }],
    ])
    assigneeDirectory?.forEach((member, id) => result.set(id, member))
    return result
  }, [assigneeDirectory, ownerAvatarUrl, ownerId, ownerName, role])

  function moveTask(taskId: number, status: WorkTaskStatus) {
    setAllTasks((tasks) => tasks.map((task) => task.id === taskId ? { ...task, status } : task))
  }

  async function createPersonalTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const title = personalTaskForm.title.trim()
    if (!title) return
    const token = localStorage.getItem('access_token')
    if (!workspaceId || !token) {
      setPersonalTaskError('Your session has expired. Please sign in again.')
      return
    }

    setPersonalTaskSubmitting(true)
    setPersonalTaskError(null)
    try {
      const created = await createPersonalTaskApi(workspaceId, {
        title,
        description: personalTaskForm.description.trim() || null,
        project_id: personalTaskForm.projectId ? Number(personalTaskForm.projectId) : null,
        status: personalTaskForm.status,
        priority: personalTaskForm.priority,
        due_date: personalTaskForm.dueDate || null,
      }, token)
      const task: WorkPersonalTask = {
        kind: 'personal',
        id: created.id + PERSONAL_TASK_ID_OFFSET,
        apiId: created.id,
        project: created.project_id === null ? null : projects.find((item) => item.id === created.project_id) ?? null,
        title: created.title,
        description: created.description,
        status: created.status,
        priority: created.priority,
        dueDate: created.due_date,
        ownerId: created.owner_id,
        ownerName,
        createdAt: created.created_at,
        updatedAt: created.updated_at,
      }
      setAllTasks((tasks) => [task, ...tasks])
      setFilter('personal')
      setProjectId('all')
      setPersonalTaskForm({ title: '', description: '', projectId: '', status: 'New', priority: 'Medium', dueDate: '' })
      setPersonalTaskFormOpen(false)
    } catch (error) {
      setPersonalTaskError(error instanceof Error ? error.message : 'Could not create the task.')
    } finally {
      setPersonalTaskSubmitting(false)
    }
  }

  return (
    <div className="work-page">
      {showHeader && <div className="content-heading work-page-heading">
        <div><span className="eyebrow">{workspaceName} · {role === 'PM' ? 'PROJECT MANAGER' : 'ADMIN'}</span><h1>{title}</h1><p>{description}</p></div>
        {headerExtra ?? (allowCreate && <button className="button button-primary" type="button" onClick={() => setPersonalTaskFormOpen(true)}>+ Add personal task</button>)}
      </div>}

      <section className="work-summary-grid" aria-label="Work summary">
        <SummaryCard label="Active tasks" value={activeTasks} tone="accent" />
        <SummaryCard label="Personal tasks" value={personalTasks} />
        <SummaryCard label="Overdue" value={overdueTasks} tone={overdueTasks ? 'danger' : undefined} />
      </section>

      {loading && <p className="work-empty-state" role="status">Loading your work...</p>}
      {loadError && <p className="work-empty-state" role="alert">{loadError}</p>}
      <section className="panel work-tasks-panel" aria-labelledby="work-tasks-title">
        <div className="work-panel-heading"><div><span className="panel-kicker">WORK OVERVIEW</span><h2 id="work-tasks-title">My tasks</h2></div><div className="work-filters">
          <select aria-label="Filter tasks by project" value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="all">All projects</option>{projects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}</select>
          <select aria-label="Filter tasks by type" value={filter} onChange={(event) => setFilter(event.target.value as TaskFilter)}><option value="all">All tasks</option><option value="project">Project tasks</option><option value="personal">Personal tasks</option><option value="overdue">Overdue</option></select>
        </div></div>
        {!loading && !loadError && (filteredTasks.length ? <ProjectTaskBoard tasks={boardTasks} assignees={assignees} onOpenTask={(task) => setPreviewTask(allTasks.find((item) => item.id === task.id) ?? null)} onMoveTask={allowMove ? moveTask : undefined} readOnly={!allowMove} /> : <p className="work-empty-state">No tasks match the selected filters.</p>)}
      </section>

      {previewTask && (
        <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewTask(null) }}>
          <div className="project-dialog project-task-dialog work-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="work-task-preview-title">
            <header className="task-preview-heading">
              <h2 id="work-task-preview-title">{previewTask.title}</h2>
              <button className="icon-button dialog-close" type="button" aria-label="Close task preview" onClick={() => setPreviewTask(null)}>×</button>
            </header>

            <dl className="task-preview-details">
              <div><dt>Status</dt><dd>{previewTask.status}</dd></div>
              <div><dt>Priority</dt><dd><TaskPriorityBadge priority={previewTask.priority} /></dd></div>
              <div><dt>Deadline</dt><dd>{previewTask.dueDate ? formatTaskDate(previewTask.dueDate) : 'Not set'}</dd></div>
            </dl>

            {previewTask.project && <p className="task-preview-meta work-preview-project">Project: {previewTask.project.name}</p>}
            {previewTask.description && <p className="task-preview-description">{previewTask.description}</p>}

            {previewTask.kind === 'personal' ? (
              <dl className="task-preview-assignees">
                <dt>Responsible</dt>
                <dd>
                  <ul>
                    <li>
                      <UserAvatar
                        className="users-avatar"
                        avatarUrl={assignees.get(previewTask.ownerId)?.avatarUrl}
                        cacheKey={assignees.get(previewTask.ownerId)?.cacheKey ?? `work-owner-${previewTask.ownerId}`}
                        alt={previewTask.ownerName}
                        initials={getMemberInitials(previewTask.ownerName)}
                      />
                      <span>{previewTask.ownerName}{assignees.get(previewTask.ownerId)?.position ? ` · ${assignees.get(previewTask.ownerId)?.position}` : ''}</span>
                    </li>
                  </ul>
                </dd>
              </dl>
            ) : (
              <dl className="task-preview-assignees">
                <dt>Assignees</dt>
                <dd>{previewTask.assigneeIds?.length ? (
                  <ul>{previewTask.assigneeIds.map((id) => {
                    const member = assignees.get(id)
                    const name = member?.name ?? `User #${id}`
                    return <li key={id}><UserAvatar className="users-avatar" avatarUrl={member?.avatarUrl} cacheKey={member?.cacheKey ?? String(id)} alt={name} initials={getMemberInitials(name)} /><span>{name}{member?.position ? ` · ${member.position}` : ''}</span></li>
                  })}</ul>
                ) : 'Unassigned'}</dd>
              </dl>
            )}

            <p className="task-preview-meta">
              {previewTask.createdAt ? <>Created {formatTaskDate(previewTask.createdAt)}</> : <>Updated {formatTaskDate(previewTask.updatedAt)}</>}
              {previewTask.createdAt && previewTask.updatedAt.slice(0, 10) !== previewTask.createdAt.slice(0, 10) && <> · Updated {formatTaskDate(previewTask.updatedAt)}</>}
            </p>
            <div className="dialog-actions"><button className="button button-outline" type="button" onClick={() => setPreviewTask(null)}>Close</button></div>
          </div>
        </div>
      )}

      {allowCreate && personalTaskFormOpen && (
        <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPersonalTaskFormOpen(false) }}>
          <div className="project-dialog work-dialog">
            <div className="work-dialog-heading"><div><span className="panel-kicker">MY WORK</span><h2>Add task</h2></div><button className="icon-button dialog-close" type="button" aria-label="Close dialog" onClick={() => setPersonalTaskFormOpen(false)}>×</button></div>
            <form onSubmit={createPersonalTask}>
              <label htmlFor="personal-task-title">Task name</label>
              <input id="personal-task-title" autoFocus required maxLength={120} value={personalTaskForm.title} onChange={(event) => setPersonalTaskForm((form) => ({ ...form, title: event.target.value }))} />
              <label htmlFor="personal-task-project">Project <span>(optional)</span></label>
              <select id="personal-task-project" value={personalTaskForm.projectId} onChange={(event) => setPersonalTaskForm((form) => ({ ...form, projectId: event.target.value }))}><option value="">No project</option>{projects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}</select>
              <label htmlFor="personal-task-status">Status</label>
              <select id="personal-task-status" className="project-select status-control" value={personalTaskForm.status} onChange={(event) => setPersonalTaskForm((form) => ({ ...form, status: event.target.value as WorkTaskStatus }))}>{workTaskStatuses.map((status) => <option key={status}>{status}</option>)}</select>
              <label htmlFor="personal-task-priority">Priority</label>
              <select id="personal-task-priority" value={personalTaskForm.priority} onChange={(event) => setPersonalTaskForm((form) => ({ ...form, priority: event.target.value as WorkTaskPriority }))}><option>Low</option><option>Medium</option><option>High</option></select>
              <div className="work-deadline-field"><DatePicker name="due_date" value={personalTaskForm.dueDate || null} onChange={(value) => setPersonalTaskForm((form) => ({ ...form, dueDate: value ?? '' }))} /></div>
              <label htmlFor="personal-task-description">Description</label>
              <textarea id="personal-task-description" maxLength={2000} value={personalTaskForm.description} onChange={(event) => setPersonalTaskForm((form) => ({ ...form, description: event.target.value }))} />
              {personalTaskError && <p className="work-form-error" role="alert">{personalTaskError}</p>}
              <div className="dialog-actions"><button className="button button-outline" type="button" onClick={() => setPersonalTaskFormOpen(false)} disabled={personalTaskSubmitting}>Cancel</button><button className="button button-primary" type="submit" disabled={personalTaskSubmitting}>{personalTaskSubmitting ? 'Saving...' : 'Save task'}</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
