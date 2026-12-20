import { Feedback } from '../components/feedback/Notifications'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { getMyWork, reportPeriod, taskLink, type MyWorkResponse } from '../api/work'
import DashboardSummaryCard, { DashboardSummaryStats } from '../components/DashboardSummaryCard'
import DatePicker from '../components/DatePicker'
import WorkspacePageHeading from '../components/WorkspacePageHeading'
import { formatTaskDate, TaskPriorityBadge, taskStatuses } from '../components/ProjectTaskBoard'
import DashboardCalendarPreview from '../features/calendar/DashboardCalendarPreview'
import { getDateKey } from '../features/calendar/calendarUtils'
import { formatDuration } from '../features/time-tracking/api'
import { useTodayTimeSummary } from '../features/time-tracking/DashboardTimeSummary'

type OverviewTask = (MyWorkResponse['project_tasks'][number] | MyWorkResponse['personal_tasks'][number]) & {
  kind: 'project' | 'personal'
  project_name: string | null
}

export default function EmployeeOverview({ workspaceId, mode, accessToken }: {
  workspaceId: number
  mode: 'dashboard' | 'reports'
  accessToken: string | null
}) {
  const [period, setPeriod] = useState(reportPeriod)
  const [projectId, setProjectId] = useState('')
  const [status, setStatus] = useState('')
  const [work, setWork] = useState<MyWorkResponse | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const dashboard = mode === 'dashboard'
  const todayTime = useTodayTimeSummary(dashboard ? accessToken : null)

  useEffect(() => {
    const controller = new AbortController()
    const token = localStorage.getItem('access_token')
    setError('')
    setWork(null)
    if (!token) {
      setError('Your session has expired. Please sign in again.')
      return () => controller.abort()
    }
    getMyWork(workspaceId, token, controller.signal).then((result) => {
      if (!controller.signal.aborted) setWork(result)
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load work statistics.')
    })
    return () => controller.abort()
  }, [workspaceId, retry])

  const projects = work?.projects ?? []
  const projectsById = new Map(projects.map((project) => [project.id, project.name]))
  const tasks: OverviewTask[] = work ? [
    ...work.project_tasks.map((task) => ({ ...task, kind: 'project' as const })),
    ...work.personal_tasks.map((task) => ({
      ...task, kind: 'personal' as const, project_name: task.project_id ? projectsById.get(task.project_id) ?? null : null,
    })),
  ] : []
  const today = getDateKey(new Date())
  const active = tasks.filter((task) => task.status !== 'Done')
  const overdue = (task: OverviewTask) => task.status !== 'Done' && task.due_date !== null && task.due_date < today
  const statusOrder = { 'In Progress': 0, 'Needs Fixes': 1, 'In Testing': 2, New: 3, Done: 4 }
  const priorityOrder = { High: 0, Medium: 1, Low: 2 }
  const focus = [...active].sort((first, second) => statusOrder[first.status] - statusOrder[second.status]
    || (first.due_date ?? '9999').localeCompare(second.due_date ?? '9999')
    || priorityOrder[first.priority] - priorityOrder[second.priority]).slice(0, 3)
  const validPeriod = Boolean(period.start && period.end && period.start <= period.end)
  const reportTasks = tasks.filter((task) => {
    const created = task.created_at.slice(0, 10)
    return created >= period.start && created <= period.end
      && (!projectId || String(task.project_id) === projectId) && (!status || task.status === status)
  })
  const completed = reportTasks.filter((task) => task.status === 'Done')
  const todayTimeValue = todayTime.state.status === 'ready'
    ? formatDuration(todayTime.state.workingSeconds)
    : todayTime.state.status === 'empty' ? '00:00:00'
      : todayTime.state.status === 'error' ? 'Unavailable' : 'Loading…'
  const completionByProject = new Map<number | null, { key: number | string; label: string; count: number }>()
  for (const task of completed) {
    const group = completionByProject.get(task.project_id)
    if (group) group.count += 1
    else completionByProject.set(task.project_id, { key: task.project_id ?? 'personal', label: task.project_name ?? 'Personal tasks', count: 1 })
  }
  const metrics: [string, string | number][] = dashboard ? [
    ["Today's work time", todayTimeValue], ['My active tasks', active.length],
    ['Completed this month', '—'], ['Overdue tasks', active.filter(overdue).length],
  ] : [
    ['Assigned tasks', reportTasks.length], ['Completed tasks', completed.length],
    ['Active tasks', reportTasks.length - completed.length], ['Overdue tasks', reportTasks.filter(overdue).length],
    ['Recorded work time', 'Unavailable'], ['On-time completion', 'Unavailable'], ['Tasks returned for fixes', 'Unavailable'],
  ]

  const retryButton = <button type="button" className="button button-outline button-small" onClick={() => setRetry((value) => value + 1)}>Try again</button>

  if (dashboard) return <div className="dashboard-overview">
    <WorkspacePageHeading label="Personal overview" title="Dashboard" />
    <div className="overview-grid">
      <DashboardSummaryCard
        label="Tasks and time"
        title="My work"
        className="dashboard-work-card"
        actions={[
          { to: '/my-work', label: 'View My Work' },
          { to: '/reports', label: 'View Reports' },
        ]}
        busy={!work && !error}
      >
        {error ? <Feedback><p>{error}</p>{retryButton}</Feedback> : !work ? <p className="dashboard-summary-status" role="status">Loading work statistics…</p> : <>
          <DashboardSummaryStats metrics={metrics} />
          {todayTime.state.status === 'loading' && <p className="dashboard-summary-status" role="status">Loading today’s work time…</p>}
          {todayTime.state.status === 'empty' && <p className="dashboard-summary-status">No work time recorded today.</p>}
          {todayTime.state.status === 'error' && <Feedback>
            <p>{todayTime.state.message}</p>
            <button type="button" className="button button-outline button-small" onClick={todayTime.retry}>Retry work time</button>
          </Feedback>}
          <AssignedTaskPreview tasks={focus} />
        </>}
      </DashboardSummaryCard>
      <DashboardCalendarPreview workspaceId={workspaceId} />
    </div>
  </div>

  return <div className="dashboard-overview">
    <WorkspacePageHeading label="Work activity" title="Reports" />
    <div className="work-filters">
      <div><DatePicker label="From" value={period.start} onChange={(value) => setPeriod((current) => ({ ...current, start: value ?? '' }))} /></div>
      <div><DatePicker label="To" value={period.end} onChange={(value) => setPeriod((current) => ({ ...current, end: value ?? '' }))} /></div>
      <div><label htmlFor="reports-filter-project">Project</label><select id="reports-filter-project" className="project-select" value={projectId} onChange={(event) => setProjectId(event.currentTarget.value)}>
        <option value="">All projects and personal tasks</option>{projects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}
      </select></div>
      <div><label htmlFor="reports-filter-current-task-status">Current task status</label><select id="reports-filter-current-task-status" className="project-select" value={status} onChange={(event) => setStatus(event.currentTarget.value)}>
        <option value="">All statuses</option>{taskStatuses.map((item) => <option key={item}>{item}</option>)}
      </select></div>
    </div>
    {!validPeriod ? <Feedback>Choose a valid start and end date.</Feedback> :
      error ? <Feedback><p>{error}</p>{retryButton}</Feedback> :
      !work ? <p role="status">Loading work statistics…</p> : <>
        <dl className="work-metrics">{metrics.map(([label, value]) => <div className="panel" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <p className="dashboard-summary-status">The date range filters tasks by creation date. Work time and completion history are unavailable.</p>
        <div className="work-summary">
          <CompletionSummary title="Completed tasks over time" rows={[]} empty="Completion dates are unavailable." />
          <CompletionSummary title="Completion by project" rows={[...completionByProject.values()]} />
        </div>
      </>}
  </div>
}

function AssignedTaskPreview({ tasks }: { tasks: OverviewTask[] }) {
  return <div className="dashboard-work-tasks">
    <h3>Assigned to me</h3>
    {tasks.length ? <ul>{tasks.map((task) => <li key={`${task.kind}:${task.id}`}>
      <Link className="dashboard-summary-row" to={taskLink(task.id, task.kind === 'personal' ? null : task.project_id)}>
        <span className="dashboard-summary-row-copy">
          <strong>{task.title}</strong>
          <small>{task.project_name ?? 'Personal task'} · {task.status}</small>
        </span>
        <span className="dashboard-work-task-meta">
          <TaskPriorityBadge priority={task.priority} />
          {task.due_date && <time dateTime={task.due_date}>{formatTaskDate(task.due_date)}</time>}
        </span>
      </Link>
    </li>)}</ul> : <p className="dashboard-summary-status">No active tasks assigned to you.</p>}
  </div>
}

function CompletionSummary({ title, rows, empty = 'No completed tasks match these filters.' }: { title: string; empty?: string; rows: { key: string | number; label: string; count: number }[] }) {
  const max = rows.reduce((largest, row) => Math.max(largest, row.count), 1)
  return <section className="panel work-summary-card"><h2>{title}</h2>
    {rows.length ? <ul>{rows.map(({ key, label, count }) => <li key={key}>
      <span>{label}</span><progress aria-label={`${label}: ${count} completed`} value={count} max={max} /><strong>{count}</strong>
    </li>)}</ul> : <p>{empty}</p>}
  </section>
}
