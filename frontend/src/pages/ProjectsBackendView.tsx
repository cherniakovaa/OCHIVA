import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import type { ApiWorkspaceMember } from '../api/users'
import UserAvatar from '../components/UserAvatar'
import { getMemberDisplayName, getMemberInitials } from '../components/memberProfile'

type Project = { id: number; workspace_id: number; created_by: number; name: string; description: string | null; status: string; progress: number; deadline: string | null; archived: boolean }
type Task = { id: number; project_id: number; title: string; description: string | null; status: string; priority: string; due_date: string | null; assignee_id: number | null }
type Member = { id: number; project_id: number; user_id: number; username: string; role: string }

const apiBase = 'http://localhost:8000/api'
async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('access_token')
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { detail?: string } | null
    throw new Error(body?.detail ?? `Request failed (${response.status})`)
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>
}

export default function ProjectsBackendView({ workspaceId }: { workspaceId: number }) {
  const { projectId } = useParams()
  const navigate = useNavigate()
  const [projects, setProjects] = useState<Project[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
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
  const [editingTask, setEditingTask] = useState<Task | null>(null)
  const [editingMember, setEditingMember] = useState<Member | null>(null)
  const [draftRole, setDraftRole] = useState('')
  const [memberError, setMemberError] = useState('')
  const memberDialog = useRef<HTMLDialogElement>(null)
  const addMemberDialog = useRef<HTMLDialogElement>(null)

  async function refresh() {
    setLoading(true)
    setSelectedMemberId('')
    setError('')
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
        const [taskRows, memberRows] = await Promise.all([
          api<Task[]>(`/projects/${projectId}/tasks`), api<Member[]>(`/projects/${projectId}/members`),
        ])
        setTasks(taskRows)
        setMembers(memberRows)
      } else {
        setTasks([])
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
    const dialog = memberDialog.current
    if (editingMember && dialog && !dialog.open) dialog.showModal()
  }, [editingMember])

  async function saveProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const payload = { name: String(form.get('name')).trim(), description: String(form.get('description') ?? '').trim() || null,
      status: String(form.get('status')), deadline: String(form.get('deadline') ?? '') || null,
      ...(editingProject ? {} : { workspace_id: workspaceId }) }
    await mutate(async () => {
      if (editingProject) await api(`/projects/${editingProject.id}`, { method: 'PATCH', body: JSON.stringify(payload) })
      else await api('/projects', { method: 'POST', body: JSON.stringify(payload) })
      setProjectDialog(false); setEditingProject(null); await refresh()
    })
  }

  async function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!projectId) return
    const form = new FormData(event.currentTarget)
    const assignee = String(form.get('assignee_id') ?? '')
    const payload = { title: String(form.get('title')).trim(), description: String(form.get('description') ?? '').trim() || null,
      status: String(form.get('status')), priority: String(form.get('priority')),
      due_date: String(form.get('due_date') ?? '') || null, assignee_id: assignee ? Number(assignee) : null }
    await mutate(async () => {
      if (editingTask) await api(`/projects/${projectId}/tasks/${editingTask.id}`, { method: 'PATCH', body: JSON.stringify(payload) })
      else await api(`/projects/${projectId}/tasks`, { method: 'POST', body: JSON.stringify(payload) })
      setTaskDialog(false); setEditingTask(null); await refresh()
    })
  }

  async function mutate(operation: () => Promise<void>, reportError = setError) {
    setSaving(true); reportError('')
    try { await operation() } catch (reason) { reportError(reason instanceof Error ? reason.message : 'Request failed') }
    finally { setSaving(false) }
  }

  const project = projects.find((item) => String(item.id) === projectId)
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
      <label className="project-progress-label"><span>Project progress</span><output>{item.progress}%</output></label>
      <input className="project-progress-input" aria-label={`Progress for ${item.name}`} type="range" min="0" max="100" value={item.progress} onChange={(event) => { const progress = Number(event.currentTarget.value); void mutate(async () => { await api(`/projects/${item.id}`, { method: 'PATCH', body: JSON.stringify({ progress }) }); await refresh() }) }} />
      <div className="project-card-footer"><div><span>Deadline</span><strong>{item.deadline || 'Not set'}</strong></div>
      </div></article>)}</div> : <section className="panel project-empty-state"><h2>{showArchived ? 'No archived projects' : 'No projects yet'}</h2><p>Create a project to start tracking its work.</p></section>}
    {projectDialog && <div className="dialog-backdrop"><section className="project-dialog" role="dialog" aria-modal="true"><h2>{editingProject ? 'Edit project' : 'Create a project'}</h2>
      <form onSubmit={(event) => void saveProject(event)}><label>Project name</label><input name="name" required maxLength={100} defaultValue={editingProject?.name ?? ''} />
        <label>Description</label><textarea name="description" defaultValue={editingProject?.description ?? ''} />
        <label>Status</label><select className="project-select" name="status" defaultValue={editingProject?.status ?? 'In progress'}><option>In progress</option><option>On hold</option><option>Completed</option></select>
        <label>Deadline</label><input name="deadline" type="date" defaultValue={editingProject?.deadline ?? ''} />
        <div className="dialog-actions"><button type="button" className="button button-outline" onClick={() => setProjectDialog(false)}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button></div></form></section></div>}
  </div>

  if (!project) return <section className="panel project-empty-state"><h1>Project not found</h1><p>{error || 'This project is unavailable.'}</p><button className="button button-primary" onClick={() => navigate('/projects')}>Back to projects</button></section>
  const currentRole = members.find((member) => member.user_id === currentUserId)?.role.toLowerCase()
  const canManageProject = currentRole === 'owner' || currentRole === 'pm'
  const canManageMembers = canManageProject
  const canManageRoles = currentRole === 'owner'
  const canDeleteProject = currentRole === 'owner' || project.created_by === currentUserId
  const projectMemberIds = new Set(members.map((member) => member.user_id))
  const workspaceProfiles = new Map(workspaceUsers.map((user) => [user.user_id, user]))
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

  function editMember(member: Member) {
    setDraftRole(member.role)
    setMemberError('')
    setEditingMember(member)
  }

  async function saveMemberRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingMember || !canManageRoles || saving || draftRole === editingMember.role) return
    await mutate(async () => {
      await api(`/projects/${projectId}/members/${editingMember.user_id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: draftRole }),
      })
      memberDialog.current?.close()
      setEditingMember(null)
      await refresh()
    }, setMemberError)
  }

  async function removeMember() {
    if (!editingMember || !canManageMembers || saving) return
    if (!window.confirm(`Remove ${editingMember.username} from this project?`)) return
    await mutate(async () => {
      await api(`/projects/${projectId}/members/${editingMember.user_id}`, { method: 'DELETE' })
      memberDialog.current?.close()
      setEditingMember(null)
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
      <p className="project-detail-progress">Progress: {project.progress}%</p>
    </div>
    <section className="project-detail-section" aria-labelledby="project-tasks-title">
      <header className="project-tasks-heading">
        <h2 id="project-tasks-title">Tasks <span>{tasks.filter((task) => task.status === 'Done').length} completed · {tasks.length} total</span></h2>
        <button className="button button-primary" onClick={() => { setEditingTask(null); setTaskDialog(true) }}>Add task</button>
      </header>
      <div className="panel project-tasks-card">
      {tasks.length ? <ul className="project-task-list">{tasks.map((task) => <li key={task.id}><label className="project-task-main"><input type="checkbox" checked={task.status === 'Done'} aria-label={`Mark ${task.title} complete`} onChange={(event) => void mutate(async () => { await api(`/projects/${project.id}/tasks/${task.id}`, { method: 'PATCH', body: JSON.stringify({ status: event.currentTarget.checked ? 'Done' : 'New' }) }); await refresh() })} /><span className="project-task-copy"><strong>{task.title}</strong>{task.description && <small>{task.description}</small>}</span></label>
        <select className="project-select" aria-label={`Status for ${task.title}`} value={task.status} onChange={(event) => void mutate(async () => { await api(`/projects/${project.id}/tasks/${task.id}`, { method: 'PATCH', body: JSON.stringify({ status: event.currentTarget.value }) }); await refresh() })}><option>New</option><option>In Progress</option><option>In Testing</option><option>Needs Fixes</option><option>Done</option></select>
        <select className="project-select" aria-label={`Priority for ${task.title}`} value={task.priority} onChange={(event) => void mutate(async () => { await api(`/projects/${project.id}/tasks/${task.id}`, { method: 'PATCH', body: JSON.stringify({ priority: event.currentTarget.value }) }); await refresh() })}><option>Low</option><option>Medium</option><option>High</option></select>
        {task.due_date && <time>{task.due_date}</time>}<button className="project-task-action" onClick={() => { setEditingTask(task); setTaskDialog(true) }}>Edit</button><button className="project-task-delete" aria-label={`Delete task ${task.title}`} onClick={() => void mutate(async () => { await api(`/projects/${project.id}/tasks/${task.id}`, { method: 'DELETE' }); await refresh() })}>×</button>
      </li>)}</ul> : <p className="project-no-tasks">No tasks yet. Add the first task to start planning this project.</p>}
      </div>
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
         {members.map((member) => {
           const isOwner = member.user_id === project.created_by
           const profile = workspaceProfiles.get(member.user_id)
           const displayName = getMemberDisplayName(profile ?? member)
           return (
             <li className="project-member-row" key={member.id}>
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
               <span className={isOwner ? 'project-member-role project-member-owner' : 'project-member-role'}>
                 {member.role}
               </span>
               {canManageMembers && !isOwner && (
                 <button
                   className="project-member-edit"
                   type="button"
                   aria-label={`Edit ${displayName}`}
                   onClick={() => editMember(member)}
                   disabled={saving}
                 >
                   Edit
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
    {editingMember && (
      <dialog
        className="project-dialog project-member-dialog"
        ref={memberDialog}
        aria-labelledby="project-member-dialog-title"
        onClose={() => setEditingMember(null)}
        onCancel={(event) => { if (saving) event.preventDefault() }}
      >
        <h2 id="project-member-dialog-title">Edit project member</h2>
        <p>{getMemberDisplayName(workspaceProfiles.get(editingMember.user_id) ?? editingMember)}</p>
        {memberError && <p className="project-error" role="alert">{memberError}</p>}
        <form onSubmit={(event) => void saveMemberRole(event)}>
          {canManageRoles ? (
            <>
              <label htmlFor="project-member-role">Project role</label>
              <select
                className="project-select"
                id="project-member-role"
                value={draftRole}
                onChange={(event) => setDraftRole(event.currentTarget.value)}
                disabled={saving}
              >
                <option>PM</option>
                <option>Employee</option>
                <option>Tester</option>
              </select>
            </>
          ) : (
            <p className="project-member-current-role">Project role: {editingMember.role}</p>
          )}
          <div className="dialog-actions">
            <button className="button button-outline" type="button" onClick={() => memberDialog.current?.close()} disabled={saving}>
              {canManageRoles ? 'Cancel' : 'Close'}
            </button>
            {canManageRoles && (
              <button className="button button-primary" type="submit" disabled={saving || draftRole === editingMember.role}>
                Save changes
              </button>
            )}
          </div>
        </form>
        <div className="project-member-dialog-footer">
          <button className="button button-danger" type="button" onClick={() => void removeMember()} disabled={saving}>
            Remove from project
          </button>
        </div>
      </dialog>
    )}
    {projectDialog && <div className="dialog-backdrop"><section className="project-dialog" role="dialog" aria-modal="true"><h2>Edit project</h2><form onSubmit={(event) => void saveProject(event)}><label>Project name</label><input name="name" required defaultValue={editingProject?.name ?? ''} /><label>Description</label><textarea name="description" defaultValue={editingProject?.description ?? ''} /><label>Status</label><select className="project-select" name="status" defaultValue={editingProject?.status}><option>In progress</option><option>On hold</option><option>Completed</option></select><label>Deadline</label><input name="deadline" type="date" defaultValue={editingProject?.deadline ?? ''} /><div className="dialog-actions"><button type="button" onClick={() => setProjectDialog(false)}>Cancel</button><button className="button button-primary" disabled={saving}>Save</button></div></form></section></div>}
    {taskDialog && <div className="dialog-backdrop"><section className="project-dialog" role="dialog" aria-modal="true"><h2>{editingTask ? 'Edit task' : 'Add task'}</h2><form onSubmit={(event) => void saveTask(event)}><label>Task name</label><input name="title" required defaultValue={editingTask?.title ?? ''} /><label>Description</label><textarea name="description" defaultValue={editingTask?.description ?? ''} /><label>Status</label><select className="project-select" name="status" defaultValue={editingTask?.status ?? 'New'}><option>New</option><option>In Progress</option><option>In Testing</option><option>Needs Fixes</option><option>Done</option></select><label>Priority</label><select className="project-select" name="priority" defaultValue={editingTask?.priority ?? 'Medium'}><option>Low</option><option>Medium</option><option>High</option></select><label>Deadline</label><input name="due_date" type="date" defaultValue={editingTask?.due_date ?? ''} /><label>Assignee</label><select className="project-select" name="assignee_id" defaultValue={editingTask?.assignee_id ?? ''}><option value="">Unassigned</option>{members.map((member) => <option key={member.user_id} value={member.user_id}>{member.username}</option>)}</select><div className="dialog-actions"><button type="button" onClick={() => setTaskDialog(false)}>Cancel</button><button className="button button-primary" disabled={saving}>Save task</button></div></form></section></div>}
  </div>
}
