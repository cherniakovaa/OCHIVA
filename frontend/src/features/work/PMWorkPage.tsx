import { useEffect, useMemo, useState } from 'react'
import { getPMWork, type PMWorkResponse, type ProjectManager } from '../../api/work'
import { getWorkspaceMembers, type ApiWorkspaceMember } from '../../api/users'
import WorkPage from './WorkPage'
import UserAvatar from '../../components/UserAvatar'
import { getMemberInitials } from '../../components/memberProfile'
import type { WorkPersonalTask, WorkProject, WorkProjectTask } from './types'

type Props = { workspaceId?: number | null; workspaceName: string }

const PERSONAL_TASK_ID_OFFSET = 1_000_000_000

function managerName(manager: ProjectManager) {
  return [manager.first_name, manager.last_name].filter(Boolean).join(' ') || manager.username
}

type WorkAssignee = { name: string; position?: string; avatarUrl?: string | null; cacheKey: string }

function memberName(member: ApiWorkspaceMember) {
  return [member.first_name, member.last_name].filter(Boolean).join(' ') || member.username
}

function mapManagerTasks(manager: ProjectManager, assigneeDirectory: ReadonlyMap<number, WorkAssignee>) {
  const projects: WorkProject[] = manager.projects.map((project) => ({ id: project.id, name: project.name }))
  const projectById = new Map(projects.map((project) => [project.id, project]))
  const name = managerName(manager)
  const personalTasks: WorkPersonalTask[] = manager.personal_tasks.map((task) => ({
    kind: 'personal',
    id: task.id + PERSONAL_TASK_ID_OFFSET,
    apiId: task.id,
    project: task.project_id === null ? null : projectById.get(task.project_id) ?? (task.project_name ? { id: task.project_id, name: task.project_name } : null),
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: task.due_date,
    ownerId: manager.user_id,
    ownerName: name,
    createdAt: task.created_at,
    updatedAt: task.updated_at,
  }))
  const projectTasks = [...manager.managed_project_tasks, ...manager.assigned_to_pm]
    .filter((task, index, tasks) => tasks.findIndex((candidate) => candidate.id === task.id) === index)
    .map<WorkProjectTask>((task) => ({
      kind: 'project',
      id: task.id,
      apiId: task.id,
      project: projectById.get(task.project_id ?? -1) ?? { id: task.project_id ?? 0, name: task.project_name ?? 'Project' },
      title: task.title,
      description: task.description,
      status: task.status,
      priority: task.priority,
      dueDate: task.due_date,
      assignees: task.assignee_ids.map((id) => assigneeDirectory.get(id)?.name ?? `User #${id}`),
      assigneeIds: task.assignee_ids,
      createdById: task.created_by,
      createdAt: task.created_at,
      updatedAt: task.updated_at,
    }))
  return { projects, tasks: [...personalTasks, ...projectTasks] }
}

export default function PMWorkPage({ workspaceId, workspaceName }: Props) {
  const [selectedManagerId, setSelectedManagerId] = useState('all')
  const [data, setData] = useState<PMWorkResponse | null>(null)
  const [assigneeDirectory, setAssigneeDirectory] = useState<ReadonlyMap<number, WorkAssignee>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!workspaceId) {
      setData(null)
      setLoading(false)
      return
    }
    const token = localStorage.getItem('access_token')
    if (!token) {
      setError('Your session has expired. Please sign in again.')
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    Promise.all([
      getPMWork(workspaceId, token, undefined, controller.signal),
      getWorkspaceMembers(workspaceId, token, controller.signal),
    ])
      .then(([pmWorkResponse, members]) => {
        setData(pmWorkResponse)
        setAssigneeDirectory(new Map(members.map((member) => [member.user_id, {
          name: memberName(member),
          position: member.qualification || member.role,
          avatarUrl: member.avatar_url,
          cacheKey: `pm-work-member-${member.user_id}`,
        }])))
      })
      .catch((requestError: unknown) => {
        if (requestError instanceof DOMException && requestError.name === 'AbortError') return
        setError(requestError instanceof Error ? requestError.message : 'Could not load PM Work.')
      })
      .finally(() => setLoading(false))
    return () => controller.abort()
  }, [workspaceId])

  const managers = useMemo(() => {
    const availableManagers = data?.project_managers ?? []
    return selectedManagerId === 'all'
      ? availableManagers
      : availableManagers.filter((manager) => String(manager.user_id) === selectedManagerId)
  }, [data, selectedManagerId])

  return (
    <div className="work-page pm-work-page">
      <div className="content-heading work-page-heading">
        <div>
          <span className="eyebrow">{workspaceName} · ADMINISTRATION</span>
          <h1>PM Work</h1>
          <p>Monitor the work of Project Managers in this Workspace.</p>
        </div>
        <label className="pm-work-manager-picker">
          <span>Project Manager</span>
          <select value={selectedManagerId} onChange={(event) => setSelectedManagerId(event.target.value)}>
            <option value="all">All Project Managers</option>
            {(data?.project_managers ?? []).map((manager) => <option key={manager.user_id} value={manager.user_id}>{managerName(manager)}</option>)}
          </select>
        </label>
      </div>

      {loading && <p className="work-empty-state" role="status">Loading PM work...</p>}
      {error && <p className="work-empty-state" role="alert">{error}</p>}
      {!loading && !error && !managers.length && <p className="work-empty-state">No Project Managers found in this Workspace.</p>}
      <div className="pm-work-manager-list">
        {!loading && !error && managers.map((manager) => {
          const mapped = mapManagerTasks(manager, assigneeDirectory)
          const name = managerName(manager)
          return (
            <section className="pm-work-manager-section" key={manager.user_id} aria-labelledby={`pm-work-manager-${manager.user_id}`}>
              <header className="pm-work-manager-heading">
                <div className="pm-work-manager-identity">
                  <UserAvatar
                    className="pm-work-manager-avatar"
                    avatarUrl={manager.avatar_url}
                    cacheKey={`pm-work-manager-${manager.user_id}`}
                    alt={`${name} profile photo`}
                    initials={getMemberInitials(name)}
                  />
                  <div>
                    <span className="panel-kicker">PROJECT MANAGER</span>
                    <h2 id={`pm-work-manager-${manager.user_id}`}>{name}</h2>
                  </div>
                </div>
                <div className="pm-work-manager-summary">
                  <span>{manager.projects.length} projects · {mapped.tasks.length} tasks</span>
                  <div className="pm-work-manager-projects" aria-label={`Projects managed by ${name}`}>
                    {manager.projects.map((project) => <span key={project.id}>{project.name}</span>)}
                  </div>
                </div>
              </header>
              <WorkPage
                workspaceName={workspaceName}
                role="Admin"
                ownerId={manager.user_id}
                ownerName={name}
                ownerAvatarUrl={manager.avatar_url}
                initialTasks={mapped.tasks}
                initialFilter="all"
                assigneeDirectory={assigneeDirectory}
                allowCreate={false}
                allowMove={false}
                showHeader={false}
              />
            </section>
          )
        })}
      </div>
    </div>
  )
}
