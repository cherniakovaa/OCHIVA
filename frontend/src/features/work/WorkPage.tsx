import { Feedback, useNotify } from '../../components/feedback/Notifications'
import { showApiFieldFeedback, showFieldFeedback } from '../../components/feedback/formValidation'
import ValidatedForm from '../../components/feedback/ValidatedForm'
﻿import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  createPersonalTask, deletePersonalTask, getMyWork, taskLink, updatePersonalTask, updatePersonalTaskStatus,
  type PersonalTask, type PersonalTaskPayload,
} from '../../api/work'
import { getWorkspaceMembers, workspacePositionLabel, type WorkspaceRole } from '../../api/users'
import { api } from '../../api/client'
import ProjectTaskBoard, {
  canMoveTaskTo, formatTaskDate, TaskPriorityBadge, type ProjectTask, type TaskPeople,
} from '../../components/ProjectTaskBoard'
import DatePicker from '../../components/DatePicker'
import WorkspacePageHeading from '../../components/WorkspacePageHeading'
import UserAvatar from '../../components/UserAvatar'
import { getMemberDisplayName, getMemberInitials } from '../../components/memberProfile'
import { assignedTaskTransition } from '../../components/taskWorkflow'
import { getDateKey } from '../calendar/calendarUtils'
import { formatDuration, openTimerFor, unassigned } from '../time-tracking/api'
import { workTaskPriorities, workTaskStatuses, type WorkPersonalTask, type WorkProject, type WorkTask, type WorkTaskStatus } from './types'

type Props = {
  workspaceId?: number | null
  role: WorkspaceRole
  ownerId: number
  ownerName: string
  ownerAvatarUrl?: string | null
  initialTasks?: WorkTask[]
  initialFilter?: TaskFilter
  allowCreate?: boolean
  allowMove?: boolean
  showHeader?: boolean
  assigneeDirectory?: TaskPeople
  trackedSecondsByPersonalTask?: ReadonlyMap<number, number>
  trackedTimeLoading?: boolean
  trackedTimeError?: boolean
}

type TaskFilter = 'all' | 'project' | 'personal'
type StatusFilter = '' | WorkTaskStatus | 'overdue'

type TaskDialog =
  | { mode: 'preview'; task: WorkTask }
  | { mode: 'edit'; task: WorkPersonalTask }
  | { mode: 'create'; status: WorkTaskStatus }

function SummaryCard({ label, value, tone }: { label: string; value: number; tone?: 'accent' | 'danger' }) {
  return <div className={`work-summary-card${tone ? ` is-${tone}` : ''}`}><span>{label}</span><strong>{value}</strong></div>
}

function mapPersonalTask(task: PersonalTask, projects: Map<number, WorkProject>, ownerName: string): WorkPersonalTask {
  return {
    kind: 'personal',
    id: -task.id,
    apiId: task.id,
    project: task.project_id === null ? null : projects.get(task.project_id) ?? null,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: task.due_date,
    ownerId: task.owner_id,
    ownerName,
    createdAt: task.created_at,
    updatedAt: task.updated_at,
    visibility: task.visibility,
  }
}

export default function WorkPage({
  workspaceId, role, ownerId, ownerName, ownerAvatarUrl, initialTasks, assigneeDirectory,
  trackedSecondsByPersonalTask, trackedTimeLoading = false, trackedTimeError = false,
  initialFilter = 'all', allowCreate = true, allowMove = true, showHeader = true,
}: Props) {
  const [filter, setFilter] = useState<TaskFilter>(initialFilter)
  const [status, setStatus] = useState<StatusFilter>('')
  const [deadline, setDeadline] = useState<string | null>(null)
  const [tasks, setTasks] = useState<WorkTask[]>([])
  const [projects, setProjects] = useState<WorkProject[]>([])
  const [people, setPeople] = useState<TaskPeople>(new Map())
  const [loading, setLoading] = useState(initialTasks === undefined)
  const notify = useNotify()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [dialog, setDialog] = useState<TaskDialog | null>(null)
  const [dialogError, setDialogError] = useState('')
  const [saving, setSaving] = useState(false)
  const [savingTaskIds, setSavingTaskIds] = useState<ReadonlySet<number>>(() => new Set())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useSearchParams()
  const linkedPersonalTask = showHeader ? query.get('task') : null
  const monitoring = initialTasks !== undefined

  useEffect(() => {
    if (monitoring || !workspaceId) return
    const token = localStorage.getItem('access_token')
    if (!token) {
      setError('Your session has expired. Please sign in again.')
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setError('')
    Promise.all([
      getMyWork(workspaceId, token, controller.signal),
      getWorkspaceMembers(workspaceId, token, controller.signal),
    ]).then(([data, members]) => {
      if (controller.signal.aborted) return
      const projectById = new Map(data.projects.map((project) => [project.id, project]))
      setProjects(data.projects)
      setTasks([
        ...data.personal_tasks.map((task) => mapPersonalTask(task, projectById, ownerName)),
      ])
      setPeople(new Map(members.map((member) => [member.user_id, {
        name: getMemberDisplayName(member), position: workspacePositionLabel(member), avatarUrl: member.avatar_url,
        cacheKey: `${member.user_id}:${member.updated_at}`,
      }])))
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load your work.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [monitoring, ownerName, revision, workspaceId])

  useEffect(() => {
    if (!dialog || dialogRef.current?.open) return
    dialogRef.current?.showModal()
  }, [dialog])

  useEffect(() => {
    if (!linkedPersonalTask || loading || error || monitoring) return
    const task = tasks.find((item) => item.kind === 'personal' && String(item.apiId) === linkedPersonalTask)
    if (task) {
      setDialog({ mode: 'preview', task })
      setDialogError('')
      setConfirmDelete(false)
    }
  }, [linkedPersonalTask, loading, error, monitoring, tasks])

  const availableTasks = initialTasks ?? tasks
  const assignees = new Map(assigneeDirectory ?? people)
  assignees.set(ownerId, {
    name: ownerName, position: workspacePositionLabel({ role }), avatarUrl: ownerAvatarUrl,
    cacheKey: assignees.get(ownerId)?.cacheKey ?? String(ownerId),
  })
  const today = getDateKey(new Date())
  const isOverdue = (task: WorkTask) => task.dueDate !== null && task.dueDate < today && task.status !== 'Done'
  const filtered = availableTasks.filter((task) => (
    (filter === 'all' || filter === task.kind)
    && (status === 'overdue' ? isOverdue(task) : !status || task.status === status)
    && (!deadline || task.dueDate === deadline)
  ))
  const boardTasks = filtered.map<ProjectTask>((task) => ({
    id: task.id, project_id: task.project?.id ?? null, title: task.title, description: task.description ?? null,
    status: task.status, priority: task.priority, due_date: task.dueDate,
    assignee_ids: task.kind === 'personal' ? [task.ownerId] : task.assigneeIds ?? [],
    created_by: task.kind === 'personal' ? task.ownerId : 0, created_at: task.updatedAt, updated_at: task.updatedAt,
    source_kind: task.kind,
    tracked_label: task.kind === 'personal' && !trackedTimeLoading
      ? trackedTimeError ? 'Unavailable' : formatDuration(trackedSecondsByPersonalTask?.get(task.apiId) ?? 0)
      : undefined,
    source_label: task.kind === 'personal'
      ? (task.project ? `Personal task · ${task.project.name}` : 'Personal task')
      : `Project task · ${task.project.name}`,
    visibility: task.kind === 'personal' && role === 'PM' ? task.visibility : undefined,
  }))
  const activeTask = dialog && dialog.mode !== 'create' ? dialog.task : undefined
  const canEdit = !monitoring && allowCreate && activeTask?.kind === 'personal' && activeTask.ownerId === ownerId
  const missingLink = linkedPersonalTask && !loading && !error
    && !tasks.some((task) => task.kind === 'personal' && String(task.apiId) === linkedPersonalTask)

  function openTask(task: WorkTask) {
    setDialogError('')
    setConfirmDelete(false)
    setDialog({ mode: 'preview', task })
  }

  function addTask(initialStatus: WorkTaskStatus = 'New') {
    setDialogError('')
    setConfirmDelete(false)
    setDialog({ mode: 'create', status: initialStatus })
  }

  function closeDialog() {
    setDialog(null)
    if (linkedPersonalTask) setQuery((params) => { params.delete('task'); return params }, { replace: true })
  }

  async function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const token = localStorage.getItem('access_token')
    if (!dialog || !allowCreate || monitoring || !workspaceId || !token || saving || (activeTask && !canEdit)) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const title = String(fields.get('title') ?? '').trim()
    if (!title) {
      showFieldFeedback(form, 'title', 'Enter a task name.')
      return
    }
    const payload: PersonalTaskPayload = {
      title,
      project_id: Number(fields.get('project_id')) || null,
      status: fields.get('status') as PersonalTaskPayload['status'],
      priority: fields.get('priority') as PersonalTaskPayload['priority'],
      due_date: String(fields.get('due_date') ?? '') || null,
      description: String(fields.get('description') ?? '').trim() || null,
      ...(role === 'PM' && { visibility: fields.get('visibility') as PersonalTaskPayload['visibility'] }),
    }
    setSaving(true)
    setDialogError('')
    try {
      const saved = activeTask
        ? await updatePersonalTask(workspaceId, activeTask.apiId, payload, token)
        : await createPersonalTask(workspaceId, payload, token)
      const task = mapPersonalTask(saved, new Map(projects.map((project) => [project.id, project])), ownerName)
      setTasks((current) => activeTask ? current.map((item) => item.id === task.id ? task : item) : [task, ...current])
      if (!activeTask) {
        setFilter('personal')
        setStatus('')
        setDeadline(null)
      }
      openTask(task)
      notify({ variant: 'success', title: activeTask ? 'Personal task updated' : 'Personal task created' })
    } catch (reason) {
      if (showApiFieldFeedback(form, reason)) return
      setDialogError(reason instanceof Error ? reason.message : 'Could not save the task.')
    } finally {
      setSaving(false)
    }
  }

  async function deleteTask() {
    const token = localStorage.getItem('access_token')
    if (!activeTask || !canEdit || !workspaceId || !token || saving) return
    setSaving(true)
    setDialogError('')
    try {
      await deletePersonalTask(workspaceId, activeTask.apiId, token)
      setTasks((current) => current.filter(({ id }) => id !== activeTask.id))
      dialogRef.current?.close()
      notify({ variant: 'success', title: 'Personal task deleted' })
    } catch (reason) {
      setDialogError(reason instanceof Error ? reason.message : 'Could not delete the task.')
    } finally {
      setSaving(false)
    }
  }

  function canMove(task: ProjectTask, destination: WorkTaskStatus) {
    if (!allowMove || monitoring) return false
    if (task.source_kind === 'personal') return task.assignee_ids.includes(ownerId) && canMoveTaskTo(task.status, destination)
    return assignedTaskTransition(task, ownerId) === destination
  }

  async function moveTask(id: number, destination: WorkTaskStatus) {
    const task = tasks.find((item) => item.id === id)
    const boardTask = boardTasks.find((item) => item.id === id)
    const token = localStorage.getItem('access_token')
    if (!task || !boardTask || !canMove(boardTask, destination) || !workspaceId || !token || saving) return
    setSaving(true)
    setSavingTaskIds((current) => new Set(current).add(id))
    setError('')
    try {
      const saved = task.kind === 'personal'
        ? await updatePersonalTaskStatus(workspaceId, task.apiId, destination, token)
        : await api<ProjectTask>(`/projects/${task.project.id}/tasks/${task.apiId}`, { method: 'PATCH', body: JSON.stringify({ status: destination }) })
      setTasks((current) => current.map((item) => item.id === id ? { ...item, status: saved.status, updatedAt: saved.updated_at } : item))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not move the task.')
    } finally {
      setSavingTaskIds((current) => {
        const next = new Set(current)
        next.delete(id)
        return next
      })
      setSaving(false)
    }
  }

  return (
    <div className="work-page">
      {showHeader && <WorkspacePageHeading label="Task board" title="My Work">
        {allowCreate && <button className="button button-primary" type="button" disabled={!workspaceId || loading} onClick={() => addTask()}>Add personal task</button>}
      </WorkspacePageHeading>}
      <section className="work-summary-grid" aria-label="Work summary">
        <SummaryCard label="Active tasks" value={availableTasks.filter((task) => task.status !== 'Done').length} tone="accent" />
        <SummaryCard label="Personal tasks" value={availableTasks.filter((task) => task.kind === 'personal').length} />
        <SummaryCard label="Overdue" value={availableTasks.filter(isOverdue).length} tone={availableTasks.some(isOverdue) ? 'danger' : undefined} />
      </section>
      {error && <div className="work-error" role="alert"><p className="project-error">{error}</p>
        <button className="button button-outline button-small" type="button" onClick={() => setRevision((value) => value + 1)}>Try again</button>
      </div>}
      {missingLink && <p className="project-error" role="alert">This personal task is unavailable.</p>}
      <section className="panel work-tasks-panel" aria-label="My tasks">
        <header className="work-panel-heading">
          <div><span className="panel-kicker">Work overview</span><h2>My tasks</h2></div>
          <div className="work-filters work-board-filters">
            <label>Type<select className="project-select" aria-label="Filter tasks by type" value={filter} onChange={(event) => setFilter(event.currentTarget.value as TaskFilter)}>
              <option value="all">All tasks</option>
              <option value="project">Project tasks</option>
              <option value="personal">Personal tasks</option>
            </select></label>
            <label>Status<select className="project-select" aria-label="Filter tasks by status" value={status} onChange={(event) => setStatus(event.currentTarget.value as StatusFilter)}>
              <option value="">All statuses</option>
              {workTaskStatuses.map((item) => <option key={item}>{item}</option>)}
              <option value="overdue">Overdue</option>
            </select></label>
            <div><DatePicker label="Deadline" value={deadline} onChange={setDeadline} /></div>
          </div>
        </header>
        {loading ? <p className="work-empty-state" role="status">Loading your work…</p> : (
          <>
            {!filtered.length && !error && <p className="work-empty-state">{availableTasks.length ? 'No tasks match the selected filters.' : 'No tasks yet.'}</p>}
            <ProjectTaskBoard tasks={boardTasks} assignees={assignees} savingTaskIds={savingTaskIds}
              onOpenTask={(boardTask) => { const task = availableTasks.find(({ id }) => id === boardTask.id); if (task) openTask(task) }}
              onAddTask={allowCreate && workspaceId ? addTask : undefined}
              readOnly={monitoring} canMove={canMove}
              onMoveTask={allowMove && !saving ? (id, next) => void moveTask(id, next) : undefined}
            />
          </>
        )}
      </section>

      {dialog && <dialog ref={dialogRef} className="project-dialog project-member-dialog project-task-dialog work-preview-dialog"
        aria-label={dialog.mode === 'preview' ? dialog.task.title : dialog.mode === 'edit' ? 'Edit personal task' : 'Add personal task'}
        onCancel={(event) => { if (saving) event.preventDefault() }} onClose={closeDialog}>
        <header className="task-preview-heading"><h2>{dialog.mode === 'preview' ? dialog.task.title : dialog.mode === 'edit' ? 'Edit personal task' : 'Add personal task'}</h2>
          {dialog.mode === 'preview' && dialog.task.kind === 'personal' && canEdit && <button className="button button-outline button-small" type="button"
            onClick={() => { if (dialog.task.kind === 'personal') { setDialogError(''); setDialog({ mode: 'edit', task: dialog.task }) } }}>Edit task</button>}
        </header>
        {dialogError && <Feedback>{dialogError}</Feedback>}
        {dialog.mode === 'preview' ? (
          <>
            <dl className="task-preview-details">
              <div><dt>Status</dt><dd>{dialog.task.status}</dd></div>
              <div><dt>Priority</dt><dd><TaskPriorityBadge priority={dialog.task.priority} /></dd></div>
              <div><dt>Deadline</dt><dd>{dialog.task.dueDate ? formatTaskDate(dialog.task.dueDate) : 'Not set'}</dd></div>
              <div><dt>Type</dt><dd>{dialog.task.kind === 'personal' ? 'Personal task' : 'Project task'}</dd></div>
              {dialog.task.project && <div><dt>Project</dt><dd>{dialog.task.project.name}</dd></div>}
            </dl>
            {dialog.task.description && <p className="task-preview-description">{dialog.task.description}</p>}
            <dl className="task-preview-assignees">
              <div>
                <dt>{dialog.task.kind === 'personal' ? 'Owner' : 'Assignees'}</dt>
                <dd>
                  {dialog.task.kind === 'personal' ? (
                    <ul>
                      <li>
                        <UserAvatar
                          className="users-avatar"
                          avatarUrl={assignees.get(dialog.task.ownerId)?.avatarUrl}
                          cacheKey={assignees.get(dialog.task.ownerId)?.cacheKey ?? String(dialog.task.ownerId)}
                          initials={getMemberInitials(dialog.task.ownerName)}
                          alt={dialog.task.ownerName}
                        />
                        <span>{dialog.task.ownerName}{assignees.get(dialog.task.ownerId)?.position && ` · ${assignees.get(dialog.task.ownerId)?.position}`}</span>
                      </li>
                    </ul>
                  ) : dialog.task.assigneeIds?.length ? (
                    <ul>
                      {dialog.task.assigneeIds.map((id) => {
                        const member = assignees.get(id)
                        const name = member?.name ?? 'Project member'
                        return <li key={id}>
                          <UserAvatar
                            className="users-avatar"
                            avatarUrl={member?.avatarUrl}
                            cacheKey={member?.cacheKey ?? String(id)}
                            initials={getMemberInitials(name)}
                            alt={name}
                          />
                          <span>{name}{member?.position && ` · ${member.position}`}</span>
                        </li>
                      })}
                    </ul>
                  ) : 'Unassigned'}
                </dd>
              </div>
            </dl>
            {dialog.task.kind === 'personal' && <dl className="task-preview-details">
              <div><dt>Access</dt><dd>{role === 'PM' || monitoring ? 'Owner and workspace admins in PM Work' : 'Owner only'}</dd></div>
            </dl>}
            <p className="task-preview-meta">
              Created by {dialog.task.kind === 'personal' ? dialog.task.ownerName : (dialog.task.createdById ? assignees.get(dialog.task.createdById)?.name ?? 'Project member' : 'Project member')}
              {dialog.task.createdAt && ` · ${formatTaskDate(dialog.task.createdAt)}`}
              {dialog.task.createdAt && dialog.task.updatedAt !== dialog.task.createdAt && ` · Updated ${formatTaskDate(dialog.task.updatedAt)}`}
            </p>
            {confirmDelete && <p role="status">Delete this personal task?</p>}
            <div className="dialog-actions">
              {!monitoring && workspaceId && <button className="button button-outline" type="button" onClick={() => {
                const task = dialog.task
                openTimerFor({
                  ...unassigned, workspace_id: workspaceId, project_id: task.project?.id ?? null,
                  task_id: task.kind === 'project' ? task.apiId : null,
                  personal_task_id: task.kind === 'personal' ? task.apiId : null,
                })
              }}>Track time</button>}
              {canEdit && <button className="button button-danger" type="button" disabled={saving}
                onClick={() => confirmDelete ? void deleteTask() : setConfirmDelete(true)}>{confirmDelete ? 'Confirm deletion' : 'Delete task'}</button>}
              {!monitoring && dialog.task.kind === 'project' && <Link className="button button-primary" to={taskLink(dialog.task.apiId, dialog.task.project.id)}>Open in project</Link>}
              <button className="button button-outline" type="button" disabled={saving}
                onClick={() => confirmDelete ? setConfirmDelete(false) : dialogRef.current?.close()}>{confirmDelete ? 'Cancel' : 'Close'}</button>
            </div>
          </>
        ) : <ValidatedForm key={dialog.mode} onSubmit={(event) => void saveTask(event)}>
          <label htmlFor="work-task-name">Task name</label>
          <input id="work-task-name" name="title" defaultValue={activeTask?.title} required maxLength={120} disabled={saving} autoFocus />
          <label htmlFor="work-task-status">Status</label>
          <select id="work-task-status" className="project-select status-control" name="status" defaultValue={dialog.mode === 'create' ? dialog.status : activeTask?.status} disabled={saving}>
            {workTaskStatuses.map((item) => <option key={item}>{item}</option>)}
          </select>
          <label htmlFor="work-task-priority">Priority</label>
          <select id="work-task-priority" className="project-select" name="priority" defaultValue={activeTask?.priority ?? 'Medium'} disabled={saving}>
            {workTaskPriorities.map((item) => <option key={item}>{item}</option>)}
          </select>
          <DatePicker name="due_date" defaultValue={activeTask?.dueDate} disabled={saving} />
          <label htmlFor="work-task-project">Project (optional)</label>
          <select id="work-task-project" className="project-select" name="project_id" defaultValue={activeTask?.project?.id ?? ''} disabled={saving}>
            <option value="">No project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
          {role === 'PM' && <fieldset className="task-visibility-options" disabled={saving}>
            <legend>Who can see this task?</legend>
            <label className="task-visibility-option">
              <input type="radio" name="visibility" value="work" defaultChecked={activeTask?.kind !== 'personal' || activeTask.visibility === 'work'} />
              <span>Work task — visible to Workspace Admin</span>
            </label>
            <label className="task-visibility-option">
              <input type="radio" name="visibility" value="private" defaultChecked={activeTask?.kind === 'personal' && activeTask.visibility === 'private'} />
              <span>Private task — visible only to me</span>
            </label>
          </fieldset>}
          <label htmlFor="work-task-description">Description</label>
          <textarea id="work-task-description" name="description" maxLength={2000} defaultValue={activeTask?.description ?? ''} disabled={saving} />
          <div className="dialog-actions">
            <button className="button button-outline" type="button" disabled={saving} onClick={() => activeTask ? openTask(activeTask) : dialogRef.current?.close()}>Cancel</button>
            <button className="button button-primary" disabled={saving}>{saving ? 'Saving…' : 'Save task'}</button>
          </div>
        </ValidatedForm>}
      </dialog>}
    </div>
  )
}
