import { Feedback, useNotify } from '../components/feedback/Notifications'
import { showApiFieldFeedback, showFieldFeedback } from '../components/feedback/formValidation'
import ValidatedForm from '../components/feedback/ValidatedForm'
import { api } from '../api/client'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { workspacePositionLabel, type ApiWorkspaceMember, type WorkspaceRole } from '../api/users'
import UserAvatar from '../components/UserAvatar'
import DatePicker from '../components/DatePicker'
import WorkspacePageHeading from '../components/WorkspacePageHeading'
import { getDateKey } from '../features/calendar/calendarUtils'
import TaskAssigneePicker from '../components/TaskAssigneePicker'
import TaskVisibilityFields, { visibilityLabels } from '../components/TaskVisibilityFields'
import { assignedTaskTransition } from '../components/taskWorkflow'
import TaskAttachments from '../components/TaskAttachments'
import { openTimerFor, unassigned } from '../features/time-tracking/api'
import '../components/TaskAttachments.css'
import ProjectTaskBoard, { canMoveTaskTo, formatTaskDate, type ProjectTask, TaskPriorityBadge, taskPriorities, taskStatuses, taskStatusOptions } from '../components/ProjectTaskBoard'
import { getMemberDisplayName, getMemberInitials } from '../components/memberProfile'

type ProjectProgress = { progress: number; total_tasks: number; completed_tasks: number }
type Project = ProjectProgress & { id: number; workspace_id: number; created_by: number; name: string; description: string | null; status: string; deadline: string | null; archived: boolean }
type ProjectMemberRole = 'PM' | 'Employee' | 'Tester'
type Member = { id: number; project_id: number; user_id: number; username: string; role: string; is_project_head: boolean }

const projectStatuses = ['In progress', 'On hold', 'Completed'] as const
function displayProjectStatus(project: Project, today: string) {
  return project.status === 'In progress' && project.deadline && project.deadline < today ? 'Overdue' : project.status
}
type ProjectChanges = Partial<Pick<Project, 'name' | 'description' | 'status' | 'deadline' | 'archived'>>
type ProjectAction = 'archive' | 'restore' | 'delete'

function ProjectIcon({ name }: { name: 'edit' | 'archive' | 'restore' | 'delete' }) {
  const paths = {
    edit: 'm14 6 4 4M4 20l1-5L16 4a2.8 2.8 0 0 1 4 4L9 19l-5 1Z',
    archive: 'M3 4h18v5H3zM5 9v11h14V9m-9 4h4',
    restore: 'M3 4h18v5H3zM5 9v11h14V9m-7 8v-5m-2 2 2-2 2 2',
    delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7',
  }
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
}

function ProjectProgressIndicator({ progress, completed_tasks, total_tasks }: ProjectProgress) {
  return (
    <div className="project-progress">
      <div className="project-progress-label"><span>Project progress</span><strong>{progress}%</strong></div>
      <progress className="project-progress-bar" aria-label="Project progress" value={progress} max={100} />
      <span>{total_tasks ? `${completed_tasks} of ${total_tasks} tasks completed` : 'No tasks yet'}</span>
    </div>
  )
}

export default function ProjectsBackendView({ workspaceId, workspaceName, workspaceRole }: { workspaceId: number; workspaceName: string; workspaceRole?: WorkspaceRole }) {
  const { projectId } = useParams()
  const navigate = useNavigate()
  const [query, setQuery] = useSearchParams()
  const selectedTaskId = query.get('task')
  const notify = useNotify()
  const [projects, setProjects] = useState<Project[]>([])
  const [tasks, setTasks] = useState<ProjectTask[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [workspaceUsers, setWorkspaceUsers] = useState<ApiWorkspaceMember[]>([])
  const [selectedMemberId, setSelectedMemberId] = useState('')
  const [currentUserId, setCurrentUserId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [today, setToday] = useState(() => getDateKey(new Date()))
  const [projectDialog, setProjectDialog] = useState(false)
  const [taskDialog, setTaskDialog] = useState(false)
  const [initialTaskStatus, setInitialTaskStatus] = useState<ProjectTask['status']>('New')
  const [projectEdit, setProjectEdit] = useState<'name' | 'description' | null>(null)
  const [projectAction, setProjectAction] = useState<ProjectAction | null>(null)
  const [projectError, setProjectError] = useState('')
  const confirmationRef = useRef<HTMLDialogElement>(null)
  const projectEditRef = useRef<HTMLDialogElement>(null)
  const nameEditButton = useRef<HTMLButtonElement>(null)
  const descriptionEditButton = useRef<HTMLButtonElement>(null)
  const [editingTask, setEditingTask] = useState<ProjectTask | null>(null)
  const [taskEditing, setTaskEditing] = useState(false)
  const [returnReason, setReturnReason] = useState('')
  const [taskError, setTaskError] = useState('')
  const [taskMoveError, setTaskMoveError] = useState('')
  const [confirmTaskDelete, setConfirmTaskDelete] = useState(false)
  const [taskDeleteError, setTaskDeleteError] = useState('')
  const taskDeleteDialogRef = useRef<HTMLDialogElement>(null)
  const taskDialogRef = useRef<HTMLDialogElement>(null)
  const tasksHeadingRef = useRef<HTMLHeadingElement>(null)
  const [memberToRemove, setMemberToRemove] = useState<Member | null>(null)
  const [memberError, setMemberError] = useState('')
  const removeMemberDialog = useRef<HTMLDialogElement>(null)
  const addMemberDialog = useRef<HTMLDialogElement>(null)
  const headsDialog = useRef<HTMLDialogElement>(null)
  const [selectedHeadIds, setSelectedHeadIds] = useState<number[]>([])
  const [continuingRoles, setContinuingRoles] = useState<Record<number, ProjectMemberRole | ''>>({})
  const [headsError, setHeadsError] = useState('')

  async function refresh() {
    setLoading(true)
    setSelectedMemberId('')
    setError('')
    setTasks(null)
    try {
      const result = await api<Project[]>(`/projects?workspace_id=${workspaceId}`)
      setProjects(result)
      const [users, currentUser] = await Promise.all([
        api<ApiWorkspaceMember[]>(`/workspaces/${workspaceId}/members`),
        api<{ id: number }>('/users/me'),
      ])
      setWorkspaceUsers(users)
      setCurrentUserId(currentUser.id)
      if (projectId) {
        const project = await api<Project>(`/projects/${projectId}`)
        if (project.workspace_id !== workspaceId) throw new Error('Project not found in this workspace')
        const [taskResult, memberResult] = await Promise.allSettled([
          api<ProjectTask[]>(`/projects/${projectId}/tasks`), api<Member[]>(`/projects/${projectId}/members`),
        ])
        setMembers(memberResult.status === 'fulfilled' ? memberResult.value : [])
        if (memberResult.status === 'rejected') throw memberResult.reason
        if (taskResult.status === 'rejected') throw taskResult.reason
        setTasks(taskResult.value)
      } else {
        setMembers([])
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load projects')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void refresh() }, [workspaceId, projectId])

  useEffect(() => {
    let timer: number
    function updateToday() {
      const now = new Date()
      setToday(getDateKey(now))
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
      timer = window.setTimeout(updateToday, midnight.getTime() - now.getTime())
    }
    updateToday()
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    const dialog = taskDialogRef.current
    if (taskDialog && dialog && !dialog.open) dialog.showModal()
  }, [taskDialog])

  useEffect(() => {
    const dialog = taskDeleteDialogRef.current
    if (confirmTaskDelete && dialog && !dialog.open) dialog.showModal()
  }, [confirmTaskDelete])

  useEffect(() => {
    if (!taskDialog) return
    taskDialogRef.current?.querySelector<HTMLElement>(taskEditing ? '#task-title' : '.task-preview-edit')?.focus()
  }, [taskDialog, taskEditing])

  useEffect(() => {
    const dialog = removeMemberDialog.current
    if (memberToRemove && dialog && !dialog.open) dialog.showModal()
  }, [memberToRemove])

  useEffect(() => {
    const dialog = confirmationRef.current
    if (projectAction && dialog && !dialog.open) dialog.showModal()
  }, [projectAction])

  useEffect(() => {
    const dialog = projectEditRef.current
    if (projectEdit && dialog && !dialog.open) dialog.showModal()
  }, [projectEdit])

  useEffect(() => {
    if (!selectedTaskId || tasks === null) return
    const selected = tasks.find((task) => String(task.id) === selectedTaskId)
    if (selected) openTask(selected)
    else setTaskMoveError('Task not found or no longer accessible.')
  }, [selectedTaskId, tasks === null])

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (!String(form.get('name') ?? '').trim()) {
      showFieldFeedback(event.currentTarget, 'name', 'Enter a project name.')
      return
    }
    const owner = form.get('owner_user_id')
    const payload = { name: String(form.get('name')).trim(), description: String(form.get('description') ?? '').trim() || null,
      status: String(form.get('status')), deadline: String(form.get('deadline') ?? '') || null,
      workspace_id: workspaceId, owner_user_id: owner ? Number(owner) : null }
    await mutate(async () => {
      await api('/projects', { method: 'POST', body: JSON.stringify(payload) })
      setProjectDialog(false); await refresh()
      notify({ variant: 'success', title: 'Project created' })
    }, setError, event.currentTarget)
  }

  async function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!projectId || tasks === null || saving || (editingTask ? !canManageProject : !canCreateTask)) return
    const form = new FormData(event.currentTarget)
    const title = String(form.get('title')).trim()
    if (!title) {
      showFieldFeedback(event.currentTarget, 'title', 'Enter a task name.')
      return
    }
    const status = String(form.get('status'))
    if (!availableTaskStatuses.some((option) => option === status)) {
      showFieldFeedback(event.currentTarget, 'status', 'Choose an available status.')
      return
    }
    const assigneeIds = form.getAll('assignee_ids').map(Number).sort((a, b) => a - b)
    const previousAssignees = editingTask?.assignee_ids ?? []
    const assigneesChanged = assigneeIds.length !== previousAssignees.length
      || assigneeIds.some((id, index) => id !== previousAssignees[index])
    const payload = { title, description: String(form.get('description') ?? '').trim() || null,
      priority: String(form.get('priority')),
      ...(status !== editingTask?.status ? { status } : {}),
      due_date: String(form.get('due_date') ?? '') || null,
      ...(supportsTester ? { tester_id: Number(form.get('tester_id')) || null } : {}),
      ...(supportsVisibility ? { visibility: form.get('visibility'), viewer_ids: form.getAll('viewer_ids').map(Number) } : {}),
      ...(!editingTask || assigneesChanged ? { assignee_ids: assigneeIds } : {}),
    }
    await mutate(async () => {
      const path = `/projects/${projectId}/tasks`
      const saved = await api<ProjectTask>(editingTask ? `${path}/${editingTask.id}` : path, {
        method: editingTask ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      })
      if (editingTask) {
        setEditingTask(saved)
        setTaskEditing(false)
      } else {
        taskDialogRef.current?.close()
      }
      setTasks((rows) => rows && (editingTask ? rows.map((task) => task.id === saved.id ? saved : task) : [...rows, saved]))
      notify({ variant: 'success', title: editingTask ? 'Task updated' : 'Task created' })
    }, setTaskError, event.currentTarget)
  }

  function openTask(task: ProjectTask | null, status: ProjectTask['status'] = 'New') {
    if (!task && !canCreateTask) return
    setInitialTaskStatus(status)
    setTaskError('')
    setReturnReason('')
    setConfirmTaskDelete(false)
    setEditingTask(task)
    setTaskEditing(task === null)
    setTaskDialog(true)
  }

  async function deleteTask() {
    if (!projectId || tasks === null || !editingTask || !confirmTaskDelete || saving || !canManageProject) return
    const taskId = editingTask.id
    await mutate(async () => {
      await api(`/projects/${projectId}/tasks/${taskId}`, { method: 'DELETE' })
      taskDeleteDialogRef.current?.close()
      taskDialogRef.current?.close()
      setTasks((rows) => rows?.filter((task) => task.id !== taskId) ?? null)
      notify({ variant: 'success', title: 'Task deleted', message: editingTask.title })
      requestAnimationFrame(() => tasksHeadingRef.current?.focus())
    }, setTaskDeleteError)
  }

  function mayDrag(task: ProjectTask, status: ProjectTask['status']) {
    return canManageProject ? canMoveTaskTo(task.status, status) : assignedTaskTransition(task, currentUserId, currentRole) === status
  }

  function moveTask(taskId: number, status: ProjectTask['status'], reason?: string) {
    const task = tasks?.find((row) => row.id === taskId)
    if (!projectId || saving || !task || (!mayDrag(task, status) && !(reason && canReturnForFixes && task.id === editingTask?.id))) return
    void mutate(async () => {
      const updated = await api<ProjectTask>(`/projects/${projectId}/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, ...(reason ? { reason } : {}) }),
      })
      setTasks((rows) => rows?.map((row) => row.id === updated.id ? updated : row) ?? null)
      if (editingTask?.id === updated.id) {
        setEditingTask(updated)
        setReturnReason('')
      }
    }, editingTask ? setTaskError : setTaskMoveError)
  }

  async function mutate(operation: () => Promise<void>, reportError = setError, form?: HTMLFormElement) {
    setSaving(true); reportError('')
    try { await operation() } catch (reason) {
      if (!form || !showApiFieldFeedback(form, reason)) reportError(reason instanceof Error ? reason.message : 'Request failed')
    }
    finally { setSaving(false) }
  }

  const project = projects.find((item) => String(item.id) === projectId)
  const isWorkspaceAdmin = workspaceRole === 'Admin'
  const canCreateProject = isWorkspaceAdmin || workspaceRole === 'PM'
  const eligibleHeads = workspaceUsers.filter((user) => user.role === 'Admin' || user.role === 'PM')
  const visibleProjects = projects.filter((item) => item.archived === showArchived)
  if (loading) return <div className="projects-page">
    <WorkspacePageHeading label={workspaceName} title="Projects" />
    <section className="panel project-empty-state" aria-live="polite"><p>Loading projects…</p></section>
  </div>

  if (!projectId) return <div className="projects-page">
    <WorkspacePageHeading label={workspaceName} title="Projects">
      <div className="project-toolbar-actions">
        <button className="button button-outline archived-toggle" type="button" onClick={() => setShowArchived((value) => !value)}>{showArchived ? 'Back to projects' : 'Archived'}</button>
        {canCreateProject && <button className="button button-primary" type="button" onClick={() => setProjectDialog(true)}>Create a project</button>}
      </div>
    </WorkspacePageHeading>
    {error && <Feedback>{error}</Feedback>}
    {visibleProjects.length ? <div className="project-card-grid">{visibleProjects.map((item) => <article className="panel project-card" key={item.id}>
      <button className="project-card-overlay" type="button" aria-label={`Open project ${item.name}`} onClick={() => navigate(`/projects/${item.id}`)} />
      <div className="project-card-heading"><div className="project-open-link"><h2>{item.name}</h2><span>Open project</span></div>
        <span className="project-detail-status status-control" data-status={displayProjectStatus(item, today)}>{displayProjectStatus(item, today)}</span></div>
      <ProjectProgressIndicator {...item} />
      <div className="project-card-footer"><div><span>Deadline</span><strong>{item.deadline || 'Not set'}</strong></div>
      </div></article>)}</div> : <section className="panel project-empty-state"><h2>{showArchived ? 'No archived projects' : 'No projects yet'}</h2><p>{canCreateProject && !showArchived ? 'Create a project to start tracking its work.' : 'Projects appear here once you have access.'}</p></section>}
    {canCreateProject && projectDialog && <div className="dialog-backdrop"><section className="project-dialog" role="dialog" aria-modal="true"><h2>Create a project</h2>
      <ValidatedForm onSubmit={(event) => void createProject(event)}><label htmlFor="new-project-name">Project name</label><input id="new-project-name" name="name" required maxLength={100} data-required-message="Enter a project name." />
        <label htmlFor="new-project-owner">Head of project</label>
        <select className="project-select" id="new-project-owner" name="owner_user_id" required={!isWorkspaceAdmin} defaultValue="" data-required-message="Select a project head.">
          {isWorkspaceAdmin ? <option value="">Assign to me by default</option> : <option value="" disabled>Select head of project</option>}
          {eligibleHeads.map((user) => <option key={user.user_id} value={user.user_id}>{getMemberDisplayName(user)} · {workspacePositionLabel(user)}{user.user_id === currentUserId ? ' (you)' : ''}</option>)}
        </select>
        <label>Status</label><select className="project-select status-control" name="status" defaultValue={projectStatuses[0]}>{projectStatuses.map((status) => <option key={status} value={status}>{status}</option>)}</select>
        <DatePicker name="deadline" disabled={saving} />
        <label htmlFor="new-project-description">Description</label><textarea id="new-project-description" name="description" />
        <div className="dialog-actions"><button type="button" className="button button-outline" onClick={() => setProjectDialog(false)}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button></div></ValidatedForm></section></div>}
  </div>

  if (!project) return <section className="panel project-empty-state"><h1>Project not found</h1><p>{error || 'This project is unavailable.'}</p><button className="button button-primary" onClick={() => navigate('/projects')}>Back to projects</button></section>
  const completedTasks = tasks?.filter((task) => task.status === 'Done').length ?? project.completed_tasks
  const projectProgress = tasks === null ? project : {
    completed_tasks: completedTasks,
    total_tasks: tasks.length,
    progress: tasks.length ? Math.round(100 * completedTasks / tasks.length) : 0,
  }
  const currentRole = members.find((member) => member.user_id === currentUserId)?.role.toLowerCase()
  const currentMember = members.find((member) => member.user_id === currentUserId)
  const hasHeadPermissions = Boolean(currentMember?.is_project_head || (currentRole && isWorkspaceAdmin))
  const canManageProject = hasHeadPermissions || currentRole === 'pm'
  const canManageMembers = canManageProject
  const canAddMembers = canManageMembers
  const canDeleteProject = hasHeadPermissions
  const canCreateTask = hasHeadPermissions
  const supportsTester = Boolean(tasks?.some((task) => task.tester_id !== undefined))
  const supportsVisibility = Boolean(tasks?.some((task) => task.visibility !== undefined))
  const canReturnForFixes = editingTask?.status === 'In Testing' && editingTask.tester_id === currentUserId && currentRole === 'tester'
  const nextAssignedStatus = editingTask && !canManageProject ? assignedTaskTransition(editingTask, currentUserId, currentRole) : undefined
  const availableTaskStatuses = editingTask ? taskStatusOptions(editingTask.status) : taskStatuses
  const projectMemberIds = new Set(members.map((member) => member.user_id))
  const workspaceProfiles = new Map(workspaceUsers.map((user) => [user.user_id, user]))
  const heads = members.filter((member) => member.is_project_head)
  const legacyHeadsToResolve = heads.filter((member) =>
    member.role.toLowerCase() === 'owner' && !selectedHeadIds.includes(member.user_id),
  )
  const orderedMembers = [
    ...heads,
    ...members.filter((member) => !member.is_project_head && workspaceProfiles.get(member.user_id)?.role !== 'Admin'),
  ]
  const canEditHeads = hasHeadPermissions
  const assignees = new Map(members.map((member) => {
    const profile = workspaceProfiles.get(member.user_id)
    return [member.user_id, {
      name: getMemberDisplayName(profile ?? member),
      position: profile ? workspacePositionLabel(profile) : undefined,
      avatarUrl: profile?.avatar_url,
      cacheKey: `${member.user_id}:${profile?.updated_at}`,
    }] as const
  }))
  const availableMembers = workspaceUsers.filter((user) => !projectMemberIds.has(user.user_id))
  const selectedMember = availableMembers.find((user) => String(user.user_id) === selectedMemberId)

  function openHeadsEditor() {
    setSelectedHeadIds(eligibleHeads.filter((user) => heads.some((head) => head.user_id === user.user_id)).map((user) => user.user_id))
    setContinuingRoles({})
    setHeadsError('')
    headsDialog.current?.showModal()
  }

  async function saveHeads(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEditHeads || saving || selectedHeadIds.length === 0) return
    const roleResolutions: Record<number, ProjectMemberRole> = {}
    for (const head of legacyHeadsToResolve) {
      const role = continuingRoles[head.user_id]
      if (!role) {
        setHeadsError('Choose a continuing project role for each legacy Owner head being removed.')
        return
      }
      roleResolutions[head.user_id] = role
    }
    await mutate(async () => {
      const updated = await api<Member[]>(`/projects/${projectId}/heads`, {
        method: 'PUT',
        body: JSON.stringify({ user_ids: selectedHeadIds, role_resolutions: roleResolutions }),
      })
      headsDialog.current?.close()
      setMembers(updated)
      notify({ variant: 'success', title: 'Project heads updated' })
    }, setHeadsError, event.currentTarget)
  }

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedMember || !canAddMembers || saving) return
    const role = new FormData(event.currentTarget).get('role')
    await mutate(async () => {
      await api(`/projects/${projectId}/members`, {
        method: 'POST',
        body: JSON.stringify({ user_id: selectedMember.user_id, role }),
      })
      addMemberDialog.current?.close()
      await refresh()
      notify({ variant: 'success', title: 'Project member added' })
    }, setMemberError, event.currentTarget)
  }

  async function removeMember() {
    if (!memberToRemove || !canManageMembers || saving) return
    await mutate(async () => {
      await api(`/projects/${projectId}/members/${memberToRemove.user_id}`, { method: 'DELETE' })
      removeMemberDialog.current?.close()
      setMemberToRemove(null)
      await refresh()
      notify({ variant: 'success', title: 'Project member removed' })
    }, setMemberError)
  }

  const currentProject = project
  const archiveAction = project.archived ? 'restore' : 'archive'
  const archiveLabel = project.archived ? 'Restore project' : 'Archive project'
  const displayedStatus = displayProjectStatus(project, today)

  async function patchProject(changes: ProjectChanges) {
    const updated = await api<Project>(`/projects/${currentProject.id}`, { method: 'PATCH', body: JSON.stringify(changes) })
    setProjects((rows) => rows.map((row) => row.id === updated.id ? updated : row))
  }

  function changeProject(changes: ProjectChanges) {
    if (!canManageProject || saving) return
    void mutate(() => patchProject(changes), setProjectError)
  }

  function closeProjectEdit(field: 'name' | 'description') {
    setProjectEdit(null)
    setProjectError('')
    requestAnimationFrame(() => (field === 'name' ? nameEditButton : descriptionEditButton).current?.focus())
  }

  function saveProjectEdit(event: FormEvent<HTMLFormElement>, field: 'name' | 'description') {
    event.preventDefault()
    if (!canManageProject || saving) return
    const value = String(new FormData(event.currentTarget).get(field) ?? '')
    if (field === 'name' && !value.trim()) {
      showFieldFeedback(event.currentTarget, 'name', 'Enter a project name.')
      return
    }
    const changes = field === 'name' ? { name: value.trim() } : { description: value.trim() ? value : null }
    void mutate(async () => {
      await patchProject(changes)
      projectEditRef.current?.close()
      notify({ variant: 'success', title: 'Project updated' })
    }, setProjectError, event.currentTarget)
  }

  function confirmProjectAction() {
    if (saving || !projectAction || (projectAction === 'delete' ? !canDeleteProject : !canManageProject)) return
    const action = projectAction
    void mutate(async () => {
      if (action === 'delete') {
        await api(`/projects/${currentProject.id}`, { method: 'DELETE' })
        confirmationRef.current?.close()
        notify({ variant: 'success', title: 'Project deleted', message: currentProject.name })
        navigate('/projects', { replace: true })
      } else {
        await patchProject({ archived: action === 'archive' })
        notify({ variant: 'success', title: action === 'archive' ? 'Project archived' : 'Project restored' })
        confirmationRef.current?.close()
      }
    }, setProjectError)
  }

  function editProjectField(field: 'name' | 'description') {
    setProjectError('')
    setProjectEdit(field)
  }

  function requestProjectAction(action: ProjectAction) {
    setProjectError('')
    setProjectAction(action)
  }

  return <div className="project-detail-page"><button className="project-back-button" onClick={() => navigate('/projects')}>← All projects</button>
    {error && <Feedback>{error}</Feedback>}
    {projectError && !projectAction && !projectEdit && <Feedback>{projectError}</Feedback>}
    <header className="project-detail-heading">
      <div className="project-title">
        <h1>{project.name}</h1>
        {canManageProject && <button ref={nameEditButton} type="button" className="icon-button" aria-label="Edit project name" title="Edit project name" aria-haspopup="dialog" disabled={saving} onClick={() => editProjectField('name')}><ProjectIcon name="edit" /></button>}
      </div>
      {(canManageProject || canDeleteProject) && <div className="project-detail-actions">
        {canManageProject && <button type="button" className="icon-button" aria-label={archiveLabel} title={archiveLabel} disabled={saving} onClick={() => requestProjectAction(archiveAction)}><ProjectIcon name={archiveAction} /></button>}
        {canDeleteProject && <button type="button" className="icon-button project-delete-icon" aria-label="Delete project" title="Delete project" disabled={saving} onClick={() => requestProjectAction('delete')}><ProjectIcon name="delete" /></button>}
      </div>}
    </header>
    <div className="panel project-detail-card" aria-busy={saving}>
      <div className="project-detail-fields">
        <div className="project-detail-field">
          {canManageProject ? <>
            <label htmlFor="detail-project-status">Status</label>
            <select id="detail-project-status" className="project-select status-control" data-status={displayedStatus} value={displayedStatus} disabled={saving} onChange={(event) => {
              const status = projectStatuses.find((option) => option === event.currentTarget.value)
              if (status && status !== project.status) changeProject({ status })
            }}>
              {displayedStatus === 'Overdue' && <option value="Overdue" disabled hidden>Overdue</option>}
              {projectStatuses.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </> : <><span>Status</span><span className="project-detail-status status-control" data-status={displayedStatus}>{displayedStatus}</span></>}
        </div>
        <div className="project-detail-field">
          {canManageProject ? <>
            <DatePicker value={project.deadline} disabled={saving} onChange={(deadline) => changeProject({ deadline })} />
          </> : <><span>Deadline</span>{project.deadline ? <time dateTime={project.deadline}>{formatTaskDate(project.deadline)}</time> : <span>No deadline set</span>}</>}
        </div>
        {project.archived && <span className="project-archived-label">Archived</span>}
      </div>
      <div className="project-description-heading">
        <h2>Description</h2>
        {canManageProject && <button ref={descriptionEditButton} type="button" className="icon-button" aria-label="Edit project description" title="Edit project description" aria-haspopup="dialog" disabled={saving} onClick={() => editProjectField('description')}><ProjectIcon name="edit" /></button>}
      </div>
      <p className="project-detail-description">{project.description || 'No description provided.'}</p>
      <ProjectProgressIndicator {...projectProgress} />
    </div>
    {canManageProject && projectEdit && <dialog ref={projectEditRef} className="project-dialog project-member-dialog project-edit-dialog"
      aria-labelledby="project-edit-title"
      onCancel={(event) => { if (saving) event.preventDefault() }}
      onClose={() => closeProjectEdit(projectEdit)}>
      <h2 id="project-edit-title">{projectEdit === 'name' ? 'Edit project name' : 'Edit project description'}</h2>
      <ValidatedForm onSubmit={(event) => saveProjectEdit(event, projectEdit)}>
        {projectEdit === 'name'
          ? <input name="name" aria-label="Project name" required maxLength={100} defaultValue={project.name} autoFocus readOnly={saving} />
          : <textarea name="description" aria-label="Project description" maxLength={2000} rows={4} defaultValue={project.description ?? ''} autoFocus readOnly={saving} />}
        {projectError && <Feedback>{projectError}</Feedback>}
        <div className="dialog-actions">
          <button type="button" className="button button-outline button-small" disabled={saving} onClick={() => projectEditRef.current?.close()}>Cancel</button>
          <button type="submit" className="button button-primary button-small" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </ValidatedForm>
    </dialog>}
    {projectAction && <dialog ref={confirmationRef} className="project-dialog project-member-dialog project-confirmation"
      aria-labelledby="project-confirmation-title" aria-describedby="project-confirmation-copy"
      onCancel={(event) => { if (saving) event.preventDefault() }}
      onClose={() => { setProjectAction(null); setProjectError('') }}>
      <h2 id="project-confirmation-title">{projectAction === 'delete' ? 'Delete Project?' : projectAction === 'archive' ? 'Archive Project?' : 'Restore Project?'}</h2>
      <p id="project-confirmation-copy">{projectAction === 'delete'
        ? `Delete "${project.name}"? This may remove associated data and cannot be undone.`
        : projectAction === 'archive'
          ? `Archive "${project.name}"? It will move to Archived and no longer appear in the active project list.`
          : `Restore "${project.name}" to the active project list?`}</p>
      {projectError && <Feedback>{projectError}</Feedback>}
      <div className="dialog-actions">
        <button type="button" className="button button-outline button-small" autoFocus disabled={saving} onClick={() => confirmationRef.current?.close()}>Cancel</button>
        <button type="button" className={`button button-small ${projectAction === 'delete' ? 'button-danger' : 'button-primary'}`}
          disabled={saving} onClick={confirmProjectAction}>
          {saving ? 'Submitting…' : projectAction === 'delete' ? 'Delete Project' : projectAction === 'archive' ? 'Archive Project' : 'Restore Project'}
        </button>
      </div>
    </dialog>}
    <section className="project-detail-section" aria-labelledby="project-tasks-title">
      <header className="project-tasks-heading">
        <h2 ref={tasksHeadingRef} id="project-tasks-title" tabIndex={-1}>Tasks</h2>
      </header>
      {taskMoveError && <Feedback>{taskMoveError}</Feedback>}
      {tasks !== null && <ProjectTaskBoard tasks={tasks} assignees={assignees} onOpenTask={openTask}
        onAddTask={canCreateTask ? (status) => openTask(null, status) : undefined}
        canMove={mayDrag} onMoveTask={saving ? undefined : moveTask} />}
    </section>
     <section className="project-detail-section" aria-labelledby="project-members-title">
       <header className="project-tasks-heading">
         <h2 id="project-members-title">Project members</h2>
         {canAddMembers && availableMembers.length > 0 && (
           <button
             className="button button-primary"
             type="button"
             aria-haspopup="dialog"
             onClick={() => {
               setMemberError('')
               addMemberDialog.current?.showModal()
             }}
           >
             Add member
           </button>
         )}
       </header>
       <div className="panel project-tasks-card">
       {canAddMembers && !error && availableMembers.length === 0 && (
         <p className="project-no-tasks">All workspace members are already in this project.</p>
       )}
       <ul className="project-member-list">
         {orderedMembers.map((member) => {
           const isHead = member.is_project_head
           const profile = workspaceProfiles.get(member.user_id)
           const displayName = getMemberDisplayName(profile ?? member)
           return (
             <li className={isHead ? 'project-member-row project-member-head' : 'project-member-row'} key={member.id}>
               <span className="project-member-name">
                 <UserAvatar
                   className="users-avatar"
                   avatarUrl={profile?.avatar_url}
                   cacheKey={`${member.user_id}:${profile?.updated_at}`}
                   initials={getMemberInitials(displayName)}
                   alt={`${displayName} profile photo`}
                 />
                 <span>{displayName}</span>
               </span>
               <span className="project-member-role">{isHead ? 'Head of project' : profile ? workspacePositionLabel(profile) : member.role}</span>
               {isHead && canEditHeads && (
                 <button className="icon-button project-head-edit" type="button" aria-label="Edit project heads"
                   title="Edit project heads" aria-haspopup="dialog" disabled={saving} onClick={openHeadsEditor}>
                   <ProjectIcon name="edit" />
                 </button>
               )}
               {canManageMembers && !isHead && (
                 <button
                   className="project-member-remove"
                   type="button"
                   aria-label={`Remove ${displayName} from project`}
                   title="Remove from project"
                   onClick={() => { setMemberError(''); setMemberToRemove(member) }}
                   disabled={saving}
                 >
                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7" /></svg>
                 </button>
               )}
             </li>
           )
         })}
       </ul>
       </div>
     </section>
    {canEditHeads && (
      <dialog ref={headsDialog} className="project-dialog project-member-dialog project-confirmation"
        aria-labelledby="project-heads-title" aria-describedby="project-heads-copy"
        onCancel={(event) => { if (saving) event.preventDefault() }}>
        <h2 id="project-heads-title">Edit project heads</h2>
        <p id="project-heads-copy">Select at least one Workspace Admin or Project Manager. A head's existing project role is preserved. Choose a continuing role when removing a legacy Owner head.</p>
        <ValidatedForm onSubmit={(event) => void saveHeads(event)}>
          <div className="project-head-options" role="group" aria-label="Workspace members">
            {eligibleHeads.map((member) => (
              <label key={member.user_id} className="project-head-option">
                <input type="checkbox" checked={selectedHeadIds.includes(member.user_id)} disabled={saving}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked
                    setSelectedHeadIds((ids) => checked ? [...ids, member.user_id] : ids.filter((id) => id !== member.user_id))
                  }} />
                <span><strong>{getMemberDisplayName(member)}</strong><small>{member.email}</small></span>
              </label>
            ))}
          </div>
          {legacyHeadsToResolve.map((head) => (
            <label key={head.user_id} className="project-head-option">
              <span><strong>Continuing role for {getMemberDisplayName(workspaceProfiles.get(head.user_id) ?? head)}</strong>
                <small>The legacy Owner role does not record this member's previous project role.</small></span>
              <select className="project-select" required disabled={saving}
                value={continuingRoles[head.user_id] ?? ''}
                onChange={(event) => setContinuingRoles((roles) => ({
                  ...roles,
                  [head.user_id]: event.currentTarget.value as ProjectMemberRole | '',
                }))}>
                <option value="">Choose a project role</option>
                <option value="PM">PM</option>
                <option value="Employee">Employee</option>
                <option value="Tester">Tester</option>
              </select>
            </label>
          ))}
          {headsError && <Feedback>{headsError}</Feedback>}
          <div className="dialog-actions">
            <button className="button button-outline" type="button" disabled={saving} onClick={() => headsDialog.current?.close()}>Cancel</button>
            <button className="button button-primary" type="submit" disabled={saving || selectedHeadIds.length === 0}>{saving ? 'Saving…' : 'Save project heads'}</button>
          </div>
        </ValidatedForm>
      </dialog>
    )}
    {canAddMembers && availableMembers.length > 0 && (
      <dialog
        className="project-dialog project-member-dialog"
        ref={addMemberDialog}
        aria-labelledby="add-project-member-title"
        onCancel={(event) => { if (saving) event.preventDefault() }}
        onClose={(event) => {
          event.currentTarget.querySelector('form')?.reset()
          setSelectedMemberId('')
        }}
      >
        <h2 id="add-project-member-title">Add project member</h2>
        {memberError && <Feedback>{memberError}</Feedback>}
        <ValidatedForm onSubmit={(event) => void addMember(event)}>
          <label htmlFor="project-member-user">Workspace member</label>
          <select
            className="project-select"
            id="project-member-user"
            value={selectedMemberId}
            onChange={(event) => setSelectedMemberId(event.currentTarget.value)}
            disabled={saving}
            required
          >
            <option value="" disabled>Select workspace member</option>
            {availableMembers.map((user) => <option key={user.user_id} value={user.user_id}>{getMemberDisplayName(user)} · {workspacePositionLabel(user)}</option>)}
          </select>
          <label htmlFor="add-project-member-role">Project role</label>
          <select className="project-select" id="add-project-member-role" name="role" defaultValue="Employee" disabled={saving}>
            {hasHeadPermissions && <option>PM</option>}
            <option>Employee</option>
            <option>Tester</option>
          </select>
          <div className="dialog-actions">
            <button className="button button-outline" type="button" onClick={() => addMemberDialog.current?.close()} disabled={saving}>
              Cancel
            </button>
            <button className="button button-primary" type="submit" disabled={!selectedMember || saving}>
              Add member
            </button>
          </div>
        </ValidatedForm>
      </dialog>
    )}
    {memberToRemove && (
      <dialog
        className="project-dialog project-member-dialog"
        ref={removeMemberDialog}
        aria-labelledby="project-member-dialog-title"
        aria-describedby="remove-project-member-description"
        onClose={() => setMemberToRemove(null)}
        onCancel={(event) => { if (saving) event.preventDefault() }}
      >
        <h2 id="project-member-dialog-title">Remove project member?</h2>
        <p id="remove-project-member-description">
          Are you sure you want to remove <strong>{getMemberDisplayName(workspaceProfiles.get(memberToRemove.user_id) ?? memberToRemove)}</strong> from this project?
        </p>
        {memberError && <Feedback>{memberError}</Feedback>}
        <div className="dialog-actions">
          <button className="button button-outline" type="button" onClick={() => removeMemberDialog.current?.close()} disabled={saving}>
            Cancel
          </button>
          <button className="button button-danger" type="button" onClick={() => void removeMember()} disabled={saving}>
            Remove from project
          </button>
        </div>
      </dialog>
    )}
    {taskDialog && (
      <dialog
        className="project-dialog project-member-dialog project-task-dialog"
        ref={taskDialogRef}
        aria-labelledby="project-task-dialog-title"
        onCancel={(event) => { if (saving) event.preventDefault() }}
        onClose={() => {
          setTaskDialog(false)
          setEditingTask(null)
          if (selectedTaskId) setQuery((params) => { params.delete('task'); return params }, { replace: true })
        }}
      >
        <header className="task-preview-heading">
          <h2 id="project-task-dialog-title">
            {taskEditing ? (editingTask ? 'Edit task' : 'Add task') : editingTask?.title}
          </h2>
          {editingTask && !taskEditing && canManageProject && (
            <button
              className="button button-outline button-small task-preview-edit"
              type="button"
              aria-label="Edit task"
              title="Edit task"
              onClick={() => setTaskEditing(true)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m14 6 4 4M4 20l1-5L16 4a2.8 2.8 0 0 1 4 4L9 19l-5 1Z" />
              </svg>
            </button>
          )}
        </header>
        {taskError && <Feedback>{taskError}</Feedback>}
        {editingTask && !taskEditing ? (
          <>
            <dl className="task-preview-details">
              <div><dt>Status</dt><dd>{editingTask.status}</dd></div>
              {editingTask.visibility && <div><dt>Visibility</dt><dd>{visibilityLabels[editingTask.visibility]}</dd></div>}
              <div><dt>Priority</dt><dd><TaskPriorityBadge priority={editingTask.priority} /></dd></div>
              <div>
                <dt>Deadline</dt>
                <dd>{editingTask.due_date ? <time dateTime={editingTask.due_date}>{formatTaskDate(editingTask.due_date)}</time> : 'Not set'}</dd>
              </div>
            </dl>
            {editingTask.description && <p className="task-preview-description">{editingTask.description}</p>}
            <div className="dialog-actions">
              <button type="button" className="button button-outline" onClick={() => openTimerFor({
                ...unassigned, workspace_id: workspaceId, project_id: project.id, task_id: editingTask.id,
              })}>Track time</button>
            </div>
            <dl className="task-preview-assignees">
              <div>
                <dt>Assignees</dt>
                <dd>{editingTask.assignee_ids.length ? (
                  <ul>
                    {editingTask.assignee_ids.map((id) => {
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
            </dl>
            {editingTask.tester_id != null && <dl className="task-preview-assignees"><div><dt>Tester</dt><dd>{assignees.get(editingTask.tester_id)?.name ?? 'Project member'}</dd></div></dl>}
            <TaskAttachments
              key={editingTask.id}
              taskPath={`/projects/${project.id}/tasks/${editingTask.id}`}
              taskId={editingTask.id}
              currentUserId={currentUserId}
              canManageProject={canManageProject}
            />
            <p className="task-preview-meta">
              Created by {assignees.get(editingTask.created_by)?.name ?? 'Former project member'}
              {' · '}<time dateTime={editingTask.created_at}>{formatTaskDate(editingTask.created_at)}</time>
              {editingTask.updated_at.slice(0, 10) !== editingTask.created_at.slice(0, 10) && (
                <> {'· Updated '}<time dateTime={editingTask.updated_at}>{formatTaskDate(editingTask.updated_at)}</time></>
              )}
            </p>
            {canReturnForFixes && <ValidatedForm onSubmit={(event) => { event.preventDefault(); if (returnReason.trim()) moveTask(editingTask.id, 'Needs Fixes', returnReason.trim()) }}>
              <label htmlFor="task-review-reason">Reason for returning the task</label>
              <textarea id="task-review-reason" value={returnReason} onChange={(event) => setReturnReason(event.currentTarget.value)} required maxLength={2000} disabled={saving} />
              <button type="submit" className="button button-outline button-small" disabled={saving || !returnReason.trim()}>Return for fixes</button>
            </ValidatedForm>}
            <div className="dialog-actions">
              {canManageProject && <button type="button" className="button button-danger" aria-haspopup="dialog" disabled={saving} onClick={() => setConfirmTaskDelete(true)}>Delete Task</button>}
              {nextAssignedStatus && <button type="button" className="button button-primary" disabled={saving} onClick={() => moveTask(editingTask.id, nextAssignedStatus)}>{nextAssignedStatus === 'In Testing' ? 'Submit for testing' : nextAssignedStatus === 'Done' ? 'Mark as done' : 'Start work'}</button>}
              <button type="button" className="button button-outline" onClick={() => taskDialogRef.current?.close()}>Close</button>
            </div>
          </>
        ) : <ValidatedForm onSubmit={(event) => void saveTask(event)}>
          <label htmlFor="task-title">Task name</label>
          <input id="task-title" name="title" required maxLength={120} defaultValue={editingTask?.title ?? ''} disabled={saving} />
          <label htmlFor="task-status">Status</label>
          <select id="task-status" className="project-select status-control" name="status" defaultValue={editingTask?.status ?? initialTaskStatus} disabled={saving}>
            {availableTaskStatuses.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
          <label htmlFor="task-priority">Priority</label>
          <select id="task-priority" className="project-select" name="priority" defaultValue={editingTask?.priority ?? 'Medium'} disabled={saving}>
            {taskPriorities.map((priority) => <option key={priority}>{priority}</option>)}
          </select>
          <DatePicker name="due_date" defaultValue={editingTask?.due_date} disabled={saving} />
          <TaskAssigneePicker members={assignees} initialIds={editingTask?.assignee_ids} disabled={saving} />
          {supportsTester && <><label htmlFor="task-tester">Tester (optional)</label>
          <select id="task-tester" name="tester_id" className="project-select" defaultValue={editingTask?.tester_id ?? ''} disabled={saving}>
            <option value="">No tester assigned</option>
            {members.filter((member) => member.role.toLowerCase() === 'tester').map((member) => <option key={member.user_id} value={member.user_id}>{assignees.get(member.user_id)?.name ?? member.username}</option>)}
          </select></>}
          {supportsVisibility && <TaskVisibilityFields task={editingTask} people={assignees} disabled={saving} />}
          <label htmlFor="task-description">Description</label>
          <textarea id="task-description" name="description" maxLength={2000} defaultValue={editingTask?.description ?? ''} disabled={saving} />
          <div className="dialog-actions">
            {editingTask && (
              <button type="button" className="button button-danger" aria-haspopup="dialog" disabled={saving} onClick={() => setConfirmTaskDelete(true)}>Delete Task</button>
            )}
            <button type="button" className="button button-outline" disabled={saving} onClick={() => {
              if (editingTask) {
                setTaskError('')
                setTaskEditing(false)
              } else taskDialogRef.current?.close()
            }}>Cancel</button>
            <button className="button button-primary" disabled={saving}>Save task</button>
          </div>
        </ValidatedForm>}
      </dialog>
    )}
    {taskDialog && confirmTaskDelete && editingTask && (
      <dialog ref={taskDeleteDialogRef} className="project-dialog project-member-dialog project-confirmation"
        aria-labelledby="task-delete-title" aria-describedby="task-delete-copy"
        onCancel={(event) => { if (saving) event.preventDefault() }}
        onClose={() => { setConfirmTaskDelete(false); setTaskDeleteError('') }}>
        <h2 id="task-delete-title">Delete Task?</h2>
        <p id="task-delete-copy">Are you sure you want to delete "{editingTask.title}"? This cannot be undone.</p>
        {taskDeleteError && <Feedback>{taskDeleteError}</Feedback>}
        <div className="dialog-actions">
          <button type="button" className="button button-outline button-small" autoFocus disabled={saving} onClick={() => taskDeleteDialogRef.current?.close()}>Cancel</button>
          <button type="button" className="button button-danger button-small" disabled={saving} onClick={() => void deleteTask()}>
            {saving ? 'Deleting…' : 'Delete Task'}
          </button>
        </div>
      </dialog>
    )}
  </div>
}
