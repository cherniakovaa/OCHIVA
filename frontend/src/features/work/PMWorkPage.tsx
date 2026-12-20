import { Feedback } from '../../components/feedback/Notifications'
import { useEffect, useMemo, useState } from 'react'
import { getPMWork, type PMWorkResponse, type ProjectManager } from '../../api/work'
import WorkPage from './WorkPage'
import UserAvatar from '../../components/UserAvatar'
import WorkspacePageHeading from '../../components/WorkspacePageHeading'
import { getMemberInitials } from '../../components/memberProfile'
import type { WorkPersonalTask, WorkProject } from './types'

type Props = { workspaceId?: number | null; workspaceName: string }

function managerName(manager: ProjectManager) {
  return [manager.first_name, manager.last_name].filter(Boolean).join(' ') || manager.username
}

function mapManagerTasks(manager: ProjectManager) {
  const projects: WorkProject[] = manager.projects.map((project) => ({ id: project.id, name: project.name }))
  const projectById = new Map(projects.map((project) => [project.id, project]))
  const name = managerName(manager)
  const personalTasks: WorkPersonalTask[] = manager.personal_tasks.map((task) => ({
    kind: 'personal',
    id: -task.id,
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
    visibility: task.visibility ?? 'work',
  }))
  return { projects, tasks: personalTasks }
}

export default function PMWorkPage({ workspaceId, workspaceName }: Props) {
  const [selectedManagerId, setSelectedManagerId] = useState('all')
  const [data, setData] = useState<PMWorkResponse | null>(null)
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
    ])
      .then(([pmWorkResponse]) => {
        if (controller.signal.aborted) return
        setData(pmWorkResponse)
      })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return
        setError(requestError instanceof Error ? requestError.message : 'Could not load PM Work.')
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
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
      <WorkspacePageHeading label={`${workspaceName} · Administration`} title="PM Work" description="Monitor the work of project managers and project heads in this workspace.">
        <label className="pm-work-manager-picker">
          <span>Project Manager</span>
          <select value={selectedManagerId} onChange={(event) => setSelectedManagerId(event.target.value)}>
            <option value="all">All Project Managers</option>
            {(data?.project_managers ?? []).map((manager) => <option key={manager.user_id} value={manager.user_id}>{managerName(manager)}</option>)}
          </select>
        </label>
      </WorkspacePageHeading>

      {loading && <p className="work-empty-state" role="status">Loading PM work...</p>}
      {error && <Feedback>{error}</Feedback>}
      {!loading && !error && !managers.length && <p className="work-empty-state">No Project Managers or Project Heads found in this Workspace.</p>}
      <div className="pm-work-manager-list">
        {!loading && !error && managers.map((manager) => {
          const mapped = mapManagerTasks(manager)
          const name = managerName(manager)
          return (
            <section className="pm-work-manager-section" key={manager.user_id} aria-labelledby={`pm-work-manager-${manager.user_id}`}>
              <header className="pm-work-manager-heading">
                <div className="pm-work-manager-identity">
                  <UserAvatar
                    className="users-avatar pm-work-manager-avatar"
                    avatarUrl={manager.avatar_url}
                    cacheKey={`pm-work-manager-${manager.user_id}`}
                    alt={`${name} profile photo`}
                    initials={getMemberInitials(name)}
                  />
                  <div>
                    <span className="panel-kicker">Project manager or head</span>
                    <h2 id={`pm-work-manager-${manager.user_id}`}>{name}</h2>
                  </div>
                </div>
                <div className="pm-work-manager-summary">
                  <span>{mapped.tasks.length} personal work tasks</span>
                  <div className="pm-work-manager-projects" aria-label={`Projects managed by ${name}`}>
                    {manager.projects.map((project) => <span key={project.id}>{project.name}</span>)}
                  </div>
                </div>
              </header>
              <WorkPage
                role="PM"
                ownerId={manager.user_id}
                ownerName={name}
                ownerAvatarUrl={manager.avatar_url}
                initialTasks={mapped.tasks}
                initialFilter="all"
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
