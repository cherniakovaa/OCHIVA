import { useEffect, useState } from 'react'
import { Feedback } from '../../components/feedback/Notifications'
import { request } from '../../api/users'
import { getPersonalTasks } from '../../api/work'
import { type TrackingContext, unassigned } from './api'

export type WorkspaceOption = { id: number; name: string }
type TaskOption = { id: number; title: string; project_id: number | null }

type Props = {
  token: string
  workspaces: WorkspaceOption[]
  value: TrackingContext
  onChange: (context: TrackingContext) => void
  disabled?: boolean
}

export default function ContextFields({ token, workspaces, value, onChange, disabled }: Props) {
  const { workspace_id, project_id, personal_task_id, task_id } = value
  const [projects, setProjects] = useState<WorkspaceOption[]>([])
  const [personal, setPersonal] = useState<TaskOption[]>([])
  const [tasks, setTasks] = useState<TaskOption[]>([])
  const [workspaceError, setWorkspaceError] = useState('')
  const [taskError, setTaskError] = useState('')

  useEffect(() => {
    setProjects([]); setPersonal([]); setWorkspaceError('')
    if (!workspace_id) return
    const controller = new AbortController()
    Promise.all([
      request<WorkspaceOption[]>(`/api/projects?workspace_id=${workspace_id}`, token, { signal: controller.signal }),
      getPersonalTasks(workspace_id, token, controller.signal),
    ]).then(([projects, personal]) => {
      if (!controller.signal.aborted) { setProjects(projects); setPersonal(personal) }
    }).catch(() => { if (!controller.signal.aborted) setWorkspaceError('Could not load projects and personal tasks.') })
    return () => controller.abort()
  }, [token, workspace_id])

  useEffect(() => {
    setTasks([]); setTaskError('')
    if (!project_id || personal_task_id) return
    const controller = new AbortController()
    request<TaskOption[]>(`/api/projects/${project_id}/tasks`, token, { signal: controller.signal })
      .then(items => { if (!controller.signal.aborted) setTasks(items) })
      .catch(() => { if (!controller.signal.aborted) setTaskError('Could not load project tasks.') })
    return () => controller.abort()
  }, [token, project_id, personal_task_id])

  return <>
    <label className="settings-field">Workspace
      <select name="workspace_id" value={workspace_id ?? ''} disabled={disabled} onChange={event => {
        onChange({ ...unassigned, workspace_id: Number(event.currentTarget.value) || null })
      }}>
        <option value="">No Workspace</option>
        {workspace_id && !workspaces.some(item => item.id === workspace_id) && <option value={workspace_id}>Unavailable Workspace</option>}
        {workspaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    {workspace_id && <>
      <label className="settings-field">Project
        <select name="project_id" value={personal_task_id ? '' : project_id ?? ''} disabled={disabled} onChange={event => {
          onChange({ ...unassigned, workspace_id, project_id: Number(event.currentTarget.value) || null })
        }}>
          <option value="">No project</option>
          {project_id && !personal_task_id && !projects.some(item => item.id === project_id) && <option value={project_id}>Selected project</option>}
          {projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label className="settings-field">{project_id && !personal_task_id ? 'Project task' : 'Personal task'}
        {project_id && !personal_task_id ? <select name="task_id" value={task_id ?? ''} disabled={disabled} onChange={event => {
          onChange({ ...value, task_id: Number(event.currentTarget.value) || null })
        }}>
          <option value="">No task</option>
          {task_id && !tasks.some(item => item.id === task_id) && <option value={task_id}>Selected task</option>}
          {tasks.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select> : <select name="personal_task_id" value={personal_task_id ?? ''} disabled={disabled} onChange={event => {
          const item = personal.find(task => task.id === Number(event.currentTarget.value))
          onChange({ ...unassigned, workspace_id, project_id: item?.project_id ?? null, personal_task_id: item?.id ?? null })
        }}>
          <option value="">No task</option>
          {personal_task_id && !personal.some(item => item.id === personal_task_id) && <option value={personal_task_id}>Selected task</option>}
          {personal.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>}
      </label>
    </>}
    {(workspaceError || taskError) && <Feedback>{workspaceError || taskError}</Feedback>}
  </>
}
