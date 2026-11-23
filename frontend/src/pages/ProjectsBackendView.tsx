import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import type { ApiWorkspaceMember } from '../api/users'
import UserAvatar from '../components/UserAvatar'
import TaskAssigneePicker from '../components/TaskAssigneePicker'
import TaskAttachments from '../components/TaskAttachments'
import '../components/TaskAttachments.css'
import ProjectTaskBoard, { formatTaskDate, type ProjectTask, TaskPriorityBadge, taskPriorities, taskStatusOptions } from '../components/ProjectTaskBoard'
import { getMemberDisplayName, getMemberInitials } from '../components/memberProfile'

type ProjectProgress = { progress: number; total_tasks: number; completed_tasks: number }
type Project = ProjectProgress & { id: number; workspace_id: number; created_by: number; name: string; description: string | null; status: string; deadline: string | null; archived: boolean }
type Member = { id: number; project_id: number; user_id: number; username: string; role: string }

function ProjectProgressIndicator({ progress, completed_tasks, total_tasks }: ProjectProgress) {
  return (
    <div className="project-progress">
      <div className="project-progress-label"><span>Project progress</span><strong>{progress}%</strong></div>
      <progress className="project-progress-bar" aria-label="Project progress" value={progress} max={100} />
      <span>{total_tasks ? `${completed_tasks} of ${total_tasks} tasks completed` : 'No tasks yet'}</span>
    </div>
  )
}

const apiRoot = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/+$/, '').replace(/\/api$/, '');
const apiBase = `${apiRoot}/api`;
async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('access_token')
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { detail?: string | { msg: string }[] } | null
    const detail = body?.detail
    const message = Array.isArray(detail) ? detail.map(({ msg }) => msg).join(' ') : detail
    throw new Error(message || `Request failed (${response.status})`)
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>
}

export default function ProjectsBackendView({ workspaceId }: { workspaceId: number }) {
  const { projectId } = useParams()
  const navigate = useNavigate()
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
  const [projectDialog, setProjectDialog] = useState(false)
  const [taskDialog, setTaskDialog] = useState(false)
  const [editingProject, setEditingProject] = useState<Project | null>(null)
  const [editingTask, setEditingTask] = useState<ProjectTask | null>(null)
  const [taskEditing, setTaskEditing] = useState(false)
  const [taskError, setTaskError] = useState('')
  const [confirmTaskDelete, setConfirmTaskDelete] = useState(false)
  const taskDialogRef = useRef<HTMLDialogElement>(null)
  const [memberToRemove, setMemberToRemove] = useState<Member | null>(null)
  const [memberError, setMemberError] = useState('')
  const removeMemberDialog = useRef<HTMLDialogElement>(null)
  const addMemberDialog = useRef<HTMLDialogElement>(null)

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
        if (taskResult.status === 'fulfilled') setTasks(taskResult.value)
        setMembers(memberResult.status === 'fulfilled' ? memberResult.value : [])
        if (memberResult.status === 'rejected') throw memberResult.reason
        if (taskResult.status === 'rejected') throw taskResult.reason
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
    const dialog = taskDialogRef.current
    if (taskDialog && dialog && !dialog.open) dialog.showModal()
  }, [taskDialog])

  useEffect(() => {
    if (!taskDialog) return
    taskDialogRef.current?.querySelector<HTMLElement>(taskEditing ? '#task-title' : '.task-preview-edit')?.focus()
  }, [taskDialog, taskEditing])

  useEffect(() => {
    const dialog = removeMemberDialog.current
    if (memberToRemove && dialog && !dialog.open) dialog.showModal()
  }, [memberToRemove])

  async function saveProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const owner = form.get('owner_user_id')
    const payload = { name: String(form.get('name')).trim(), description: String(form.get('description') ?? '').trim() || null,
      status: String(form.get('status')), deadline: String(form.get('deadline') ?? '') || null,
      ...(editingProject ? {} : { workspace_id: workspaceId, owner_user_id: owner ? Number(owner) : null }) }
    await mutate(async () => {
      if (editingProject) await api(`/projects/${editingProject.id}`, { method: 'PATCH', body: JSON.stringify(payload) })
      else await api('/projects', { method: 'POST', body: JSON.stringify(payload) })
      setProjectDialog(false); setEditingProject(null); await refresh()
    })
  }

  async function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!projectId || tasks === null || saving) return
    const form = new FormData(event.currentTarget)
    const title = String(form.get('title')).trim()
    if (!title) {
      setTaskError('Enter a task name.')
      return
    }
    const status = String(form.get('status'))
    if (!taskStatusOptions(editingTask?.status).some((option) => option === status)) {
      setTaskError('Choose an available status.')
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
    }, setTaskError)
  }

  function openTask(task: ProjectTask | null) {
    setTaskError('')
    setConfirmTaskDelete(false)
    setEditingTask(task)
    setTaskEditing(task === null)
    setTaskDialog(true)
  }

  async function deleteTask() {
    if (!projectId || tasks === null || !editingTask || saving) return
    await mutate(async () => {
      await api(`/projects/${projectId}/tasks/${editingTask.id}`, { method: 'DELETE' })
      taskDialogRef.current?.close()
      setTasks((rows) => rows?.filter((task) => task.id !== editingTask.id) ?? null)
    }, setTaskError)
  }

  async function mutate(operation: () => Promise<void>, reportError = setError) {
    setSaving(true); reportError('')
    try { await operation() } catch (reason) { reportError(reason instanceof Error ? reason.message : 'Request failed') }
    finally { setSaving(false) }
  }

  const project = projects.find((item) => String(item.id) === projectId)
  const isWorkspaceAdmin = workspaceUsers.some((user) => user.user_id === currentUserId && user.role === 'Admin')
  const visibleProjects = projects.filter((item) => item.archived === showArchived)
  if (loading) return <section className="panel project-empty-state" aria-live="polite"><p>Loading projects…</p></section>

  if (!projectId) return <div className="projects-page">
    <div className="projects-heading"><div><span className="eyebrow">WORKSPACE</span><h1>Projects</h1></div></div>
    <div className="project-toolbar"><div /><div className="project-toolbar-actions">
      <button className="button button-outline archived-toggle" type="button" onClick={() => setShowArchived((value) => !value)}>{showArchived ? 'Back to projects' : 'Archived'}</button>
      <button className="button button-primary" type="button" onClick={() => { setEditingProject(null); setProjectDialog(true) }}>Create a project</button>
    </div></div>
    {error && <p role="alert" className="project-error">{error}</p>}
    {visibleProjects.length ? <div className="project-card-grid">{visibleProjects.map((item) => <article className="panel project-card" key={item.id}>
      <button className="project-card-overlay" type="button" aria-label={`Open project ${item.name}`} onClick={() => navigate(`/projects/${item.id}`)} />
      <div className="project-card-heading"><div className="project-open-link"><h2>{item.name}</h2><span>Open project</span></div>
        <span className={`project-detail-status status-${item.status.toLowerCase().replace(' ', '-')}`}>{item.status}</span></div>
      <ProjectProgressIndicator {...item} />
      <div className="project-card-footer"><div><span>Deadline</span><strong>{item.deadline || 'Not set'}</strong></div>
      </div></article>)}</div> : <section className="panel project-empty-state"><h2>{showArchived ? 'No archived projects' : 'No projects yet'}</h2><p>Create a project to start tracking its work.</p></section>}
    {projectDialog && <div className="dialog-backdrop"><section className="project-dialog" role="dialog" aria-modal="true"><h2>{editingProject ? 'Edit project' : 'Create a project'}</h2>
      <form onSubmit={(event) => void saveProject(event)}><label>Project name</label><input name="name" required maxLength={100} defaultValue={editingProject?.name ?? ''} />
        <label htmlFor="new-project-owner">Head of project</label>
        <select className="project-select" id="new-project-owner" name="owner_user_id" required={!isWorkspaceAdmin} defaultValue="">
          {isWorkspaceAdmin ? <option value="">Assign to me by default</option> : <option value="" disabled>Select head of project</option>}
          {workspaceUsers.map((user) => <option key={user.user_id} value={user.user_id}>{getMemberDisplayName(user)}{user.user_id === currentUserId ? ' (you)' : ''}</option>)}
        </select>
        <label>Status</label><select className="project-select" name="status" defaultValue={editingProject?.status ?? 'In progress'}><option>In progress</option><option>On hold</option><option>Completed</option></select>
        <label>Deadline</label><input name="deadline" type="date" defaultValue={editingProject?.deadline ?? ''} />
        <label htmlFor="new-project-description">Description</label><textarea id="new-project-description" name="description" defaultValue={editingProject?.description ?? ''} />
        <div className="dialog-actions"><button type="button" className="button button-outline" onClick={() => setProjectDialog(false)}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button></div></form></section></div>}
  </div>

  if (!project) return <section className="panel project-empty-state"><h1>Project not found</h1><p>{error || 'This project is unavailable.'}</p><button className="button button-primary" onClick={() => navigate('/projects')}>Back to projects</button></section>
  const completedTasks = tasks?.filter((task) => task.status === 'Done').length ?? project.completed_tasks
  const projectProgress = tasks === null ? project : {
    completed_tasks: completedTasks,
    total_tasks: tasks.length,
    progress: tasks.length ? Math.round(100 * completedTasks / tasks.length) : 0,
  }
  const currentRole = members.find((member) => member.user_id === currentUserId)?.role.toLowerCase()
  const canManageProject = currentRole === 'owner' || currentRole === 'pm'
  const canManageMembers = canManageProject
  const canManageRoles = currentRole === 'owner'
  const canDeleteProject = currentRole === 'owner'
  const owner = members.find((member) => member.role.toLowerCase() === 'owner')
  const orderedMembers = owner ? [owner, ...members.filter((member) => member.id !== owner.id)] : members
  const projectMemberIds = new Set(members.map((member) => member.user_id))
  const workspaceProfiles = new Map(workspaceUsers.map((user) => [user.user_id, user]))
  const assignees = new Map(members.map((member) => {
    const profile = workspaceProfiles.get(member.user_id)
    return [member.user_id, {
      name: getMemberDisplayName(profile ?? member),
      avatarUrl: profile?.avatar_url,
      cacheKey: `${member.user_id}:${profile?.updated_at}`,
    }] as const
  }))
  const availableMembers = workspaceUsers.filter((user) => !projectMemberIds.has(user.user_id))
  const selectedMember = availableMembers.find((user) => String(user.user_id) === selectedMemberId)

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedMember || !canManageMembers || saving) return
    const role = new FormData(event.currentTarget).get('role')
    await mutate(async () => {
      await api(`/projects/${projectId}/members`, {
        method: 'POST',
        body: JSON.stringify({ user_id: selectedMember.user_id, role }),
      })
      addMemberDialog.current?.close()
      await refresh()
    }, setMemberError)
  }

  async function removeMember() {
    if (!memberToRemove || !canManageMembers || saving) return
    await mutate(async () => {
      await api(`/projects/${projectId}/members/${memberToRemove.user_id}`, { method: 'DELETE' })
      removeMemberDialog.current?.close()
      setMemberToRemove(null)
      await refresh()
    }, setMemberError)
  }
  return <div className="project-detail-page"><button className="project-back-button" onClick={() => navigate('/projects')}>← All projects</button>
    {error && <p role="alert" className="project-error">{error}</p>}
    <header className="project-detail-heading">
      <h1>{project.name}</h1>
      <div className="project-detail-actions">{canManageProject && <><button className="button button-outline" onClick={() => { setEditingProject(project); setProjectDialog(true) }}>Edit project</button>
        <button className="button button-outline" onClick={() => void mutate(async () => { await api(`/projects/${project.id}`, { method: 'PATCH', body: JSON.stringify({ archived: !project.archived }) }); await refresh() })}>{project.archived ? 'Restore' : 'Archive'}</button></>}
        {canDeleteProject && <button className="button button-danger" onClick={() => void mutate(async () => { await api(`/projects/${project.id}`, { method: 'DELETE' }); navigate('/projects') })}>Delete</button>}</div>
    </header>
    <div className="panel project-detail-card">
      {project.description && <p className="project-detail-description">{project.description}</p>}
      <div className="project-detail-meta"><span className="project-detail-status">{project.status}</span><span>Deadline: {project.deadline ?? 'Not set'}</span>{project.archived && <span>Archived</span>}</div>
      <ProjectProgressIndicator {...projectProgress} />
    </div>
    <section className="project-detail-section" aria-labelledby="project-tasks-title">
      <header className="project-tasks-heading">
        <h2 id="project-tasks-title">Tasks</h2>
        <button className="button button-primary" type="button" aria-haspopup="dialog" disabled={tasks === null} onClick={() => openTask(null)}>Add task</button>
      </header>
      {tasks !== null && <ProjectTaskBoard tasks={tasks} assignees={assignees} onOpenTask={openTask} onAddTask={() => openTask(null)} />}
    </section>
     <section className="project-detail-section" aria-labelledby="project-members-title">
       <header className="project-tasks-heading">
         <h2 id="project-members-title">Project members</h2>
         {canManageMembers && availableMembers.length > 0 && (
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
       {canManageMembers && !error && availableMembers.length === 0 && (
         <p className="project-no-tasks">All workspace members are already in this project.</p>
       )}
       <ul className="project-member-list">
         {orderedMembers.map((member) => {
           const isOwner = member.role.toLowerCase() === 'owner'
           const profile = workspaceProfiles.get(member.user_id)
           const displayName = getMemberDisplayName(profile ?? member)
           return (
             <li className={isOwner ? 'project-member-row project-member-head' : 'project-member-row'} key={member.id}>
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
               <span className="project-member-role">{isOwner ? 'Head of project' : member.role}</span>
               {canManageMembers && !isOwner && (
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
    {canManageMembers && availableMembers.length > 0 && (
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
        {memberError && <p className="project-error" role="alert">{memberError}</p>}
        <form onSubmit={(event) => void addMember(event)}>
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
            {availableMembers.map((user) => <option key={user.user_id} value={user.user_id}>{getMemberDisplayName(user)}</option>)}
          </select>
          <label htmlFor="add-project-member-role">Project role</label>
          <select className="project-select" id="add-project-member-role" name="role" defaultValue="Employee" disabled={saving}>
            {canManageRoles && <option>PM</option>}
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
        </form>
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
        {memberError && <p className="project-error" role="alert">{memberError}</p>}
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
    {projectDialog && <div className="dialog-backdrop">
      <section className="project-dialog" role="dialog" aria-modal="true">
        <h2>Edit project</h2>
        <form onSubmit={(event) => void saveProject(event)}>
          <label>Project name</label><input name="name" required defaultValue={editingProject?.name ?? ''} />
          <label>Status</label><select className="project-select" name="status" defaultValue={editingProject?.status}><option>In progress</option><option>On hold</option><option>Completed</option></select>
          <label>Deadline</label><input name="deadline" type="date" defaultValue={editingProject?.deadline ?? ''} />
          <label htmlFor="edit-project-description">Description</label><textarea id="edit-project-description" name="description" defaultValue={editingProject?.description ?? ''} />
          <div className="dialog-actions"><button type="button" className="button button-outline" onClick={() => setProjectDialog(false)}>Cancel</button><button className="button button-primary" disabled={saving}>Save</button></div>
        </form>
      </section>
    </div>}
    {taskDialog && (
      <dialog
        className="project-dialog project-member-dialog project-task-dialog"
        ref={taskDialogRef}
        aria-labelledby="project-task-dialog-title"
        onCancel={(event) => { if (saving) event.preventDefault() }}
        onClose={() => setTaskDialog(false)}
      >
        <header className="task-preview-heading">
          <h2 id="project-task-dialog-title">
            {taskEditing ? (editingTask ? 'Edit task' : 'Add task') : editingTask?.title}
          </h2>
          {editingTask && !taskEditing && (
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
        {taskError && <p className="project-error" role="alert">{taskError}</p>}
        {editingTask && !taskEditing ? (
          <>
            <dl className="task-preview-details">
              <div><dt>Status</dt><dd>{editingTask.status}</dd></div>
              <div><dt>Priority</dt><dd><TaskPriorityBadge priority={editingTask.priority} /></dd></div>
              <div>
                <dt>Deadline</dt>
                <dd>{editingTask.due_date ? <time dateTime={editingTask.due_date}>{formatTaskDate(editingTask.due_date)}</time> : 'Not set'}</dd>
              </div>
            </dl>
            {editingTask.description && <p className="task-preview-description">{editingTask.description}</p>}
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
                          <span>{name}</span>
                        </li>
                      )
                    })}
                  </ul>
                ) : 'Unassigned'}</dd>
              </div>
            </dl>
            <TaskAttachments
              key={editingTask.id}
              projectId={project.id}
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
            <div className="dialog-actions">
              <button type="button" className="button button-outline" onClick={() => taskDialogRef.current?.close()}>Close</button>
            </div>
          </>
        ) : <form onSubmit={(event) => void saveTask(event)}>
          <label htmlFor="task-title">Task name</label>
          <input id="task-title" name="title" required maxLength={120} defaultValue={editingTask?.title ?? ''} disabled={saving} />
          <label htmlFor="task-status">Status</label>
          <select id="task-status" className="project-select" name="status" defaultValue={editingTask?.status ?? 'New'} disabled={saving} aria-describedby={editingTask?.status === 'In Testing' ? 'task-review-note' : undefined}>
            {taskStatusOptions(editingTask?.status).map((status) => <option key={status}>{status}</option>)}
          </select>
          {editingTask?.status === 'In Testing' && <p id="task-review-note" className="task-review-note">Returning a task for fixes requires a saved comment. Task comments are currently unavailable.</p>}
          <label htmlFor="task-priority">Priority</label>
          <select id="task-priority" className="project-select" name="priority" defaultValue={editingTask?.priority ?? 'Medium'} disabled={saving}>
            {taskPriorities.map((priority) => <option key={priority}>{priority}</option>)}
          </select>
          <label htmlFor="task-deadline">Deadline</label>
          <input id="task-deadline" name="due_date" type="date" defaultValue={editingTask?.due_date ?? ''} disabled={saving} />
          <TaskAssigneePicker members={assignees} initialIds={editingTask?.assignee_ids} disabled={saving} />
          <label htmlFor="task-description">Description</label>
          <textarea id="task-description" name="description" maxLength={2000} defaultValue={editingTask?.description ?? ''} disabled={saving} />
          {confirmTaskDelete && <p role="status">Permanently delete this task?</p>}
          <div className="dialog-actions">
            {editingTask && (
              <button type="button" className="button button-danger" disabled={saving} onClick={() => {
                if (confirmTaskDelete) void deleteTask()
                else setConfirmTaskDelete(true)
              }}>
                {confirmTaskDelete ? 'Confirm delete' : 'Delete task'}
              </button>
            )}
            <button type="button" className="button button-outline" disabled={saving} onClick={() => {
              if (confirmTaskDelete) setConfirmTaskDelete(false)
              else if (editingTask) {
                setTaskError('')
                setTaskEditing(false)
              } else taskDialogRef.current?.close()
            }}>Cancel</button>
            <button className="button button-primary" disabled={saving || confirmTaskDelete}>Save task</button>
          </div>
        </form>}
      </dialog>
    )}
  </div>
}
