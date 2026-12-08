import { Feedback } from '../../components/feedback/Notifications'
import { useEffect, useMemo, useState } from 'react'
import WorkspacePageHeading from '../../components/WorkspacePageHeading'
import { getStatisticsAccess } from './access'
import { fetchStatisticsPreview, type StatisticsPreviewData } from './statisticsApi'
import { scenarioLabels } from './mockData'
import type { ProjectStatistics as ProjectStatisticsData, StatisticsProject, StatisticsScenario, TaskStatus, WorkspaceStatistics as WorkspaceStatisticsData } from './types'

const statuses: TaskStatus[] = ['New', 'In Progress', 'In Testing', 'Needs Fixes', 'Done']
type Period = 'This week' | 'This month' | 'Last 3 months'

function formatMinutes(minutes: number) { return `${Math.floor(minutes / 60)}h ${minutes % 60}m` }

function StatCard({ label, value }: { label: string; value: string | number }) {
  return <section className="statistics-card"><span>{label}</span><strong>{value}</strong></section>
}

function BarChart({ values, suffix = '' }: { values: Array<{ label: string; value: number }>; suffix?: string }) {
  const max = Math.max(...values.map((item) => item.value), 1)
  return <div className="statistics-bars">{values.map((item) => <div className="statistics-bar-row" key={item.label} title={`${item.label}: ${item.value}${suffix}`}><span>{item.label}</span><div><i style={{ width: `${(item.value / max) * 100}%` }} /></div><b>{item.value}{suffix}</b></div>)}</div>
}

function StatusChart({ values }: { values: Record<TaskStatus, number> }) {
  const total = Object.values(values).reduce((sum, value) => sum + value, 0)
  return <div className="statistics-status-chart"><div className="statistics-donut" style={{ background: 'conic-gradient(#f5b971 0 20%, #89a8d8 20% 42%, #b491d8 42% 57%, #e58b8b 57% 65%, #8dc7a7 65% 100%)' }}><span>{total}</span></div><div className="statistics-legend">{statuses.map((status) => <div key={status}><i className={`statistics-dot status-${status.toLowerCase().replaceAll(' ', '-')}`} /><span>{status}</span><b>{values[status]}</b></div>)}</div></div>
}

function WorkspaceStatistics({ data, onSelectProject }: { data: WorkspaceStatisticsData; onSelectProject: (projectId: string) => void }) {
  return <><div className="statistics-grid"><StatCard label="Total projects" value={data.totalProjects} /><StatCard label="Total tasks" value={data.totalTasks} /><StatCard label="Completed tasks" value={data.completedTasks} /><StatCard label="Overdue tasks" value={data.overdueTasks} /><StatCard label="Total time spent" value={formatMinutes(data.totalTimeSpentMinutes)} /></div><div className="statistics-columns"><section className="panel statistics-panel"><h2>Project progress overview</h2><BarChart values={data.projectProgress} suffix="%" /><h2 className="statistics-subtitle">Active tasks by project</h2><BarChart values={data.activeTasksByProject} /></section><section className="panel statistics-panel"><h2>Workspace task status</h2><StatusChart values={{ New: 9, 'In Progress': 13, 'In Testing': 7, 'Needs Fixes': 1, Done: data.completedTasks }} /></section></div><section className="panel statistics-panel"><div className="statistics-section-heading"><h2>Projects overview</h2><span>Select a project for details</span></div><div className="statistics-table-wrap"><table className="statistics-table"><thead><tr><th>Project</th><th>Progress</th><th>Active tasks</th><th /></tr></thead><tbody>{data.projectProgress.map((project) => <tr key={project.label}><td>{project.label}</td><td>{project.value}%</td><td>{data.activeTasksByProject.find((item) => item.label === project.label)?.value ?? 0}</td><td><button className="statistics-link-button" type="button" onClick={() => onSelectProject(project.label)}>View details</button></td></tr>)}</tbody></table></div></section></>
}

function ProjectStatistics({ data, onBack }: { data: ProjectStatisticsData; onBack?: () => void }) {
  const completion = data.totalTasks ? Math.round((data.completedTasks / data.totalTasks) * 100) : 0
  return <><div className="statistics-detail-heading">{onBack && <button className="statistics-link-button" type="button" onClick={onBack}>← Workspace overview</button>}<span>{data.projectName}</span></div><div className="statistics-grid"><StatCard label="Total tasks" value={data.totalTasks} /><StatCard label="Completed tasks" value={data.completedTasks} /><StatCard label="Overdue tasks" value={data.overdueTasks} /><StatCard label="Total time spent" value={formatMinutes(data.totalTimeSpentMinutes)} /></div><div className="statistics-columns"><section className="panel statistics-panel"><h2>Task status distribution</h2><StatusChart values={data.taskStatusDistribution} /></section><section className="panel statistics-panel"><h2>Project completion</h2><div className="statistics-progress-copy"><strong>{completion}%</strong><span>{data.completedTasks} of {data.totalTasks} tasks completed</span></div><div className="statistics-progress"><i style={{ width: `${completion}%` }} /></div><h2 className="statistics-subtitle">Team workload</h2><BarChart values={data.teamWorkload} /></section></div></>
}

function PersonalStatistics({ data, tester = false }: { data: NonNullable<StatisticsPreviewData['personalStatistics'][string]>; tester?: boolean }) {
  return <><div className="statistics-grid"><StatCard label={tester ? 'Tasks awaiting testing' : 'My assigned tasks'} value={data.assignedTasks} /><StatCard label={tester ? 'My tested tasks' : 'My completed tasks'} value={data.completedTasks} /><StatCard label={tester ? 'Bugs reported by me' : 'My overdue tasks'} value={tester ? 3 : data.overdueTasks} /><StatCard label="My time spent" value={formatMinutes(data.timeSpentMinutes)} /></div><div className="statistics-columns"><section className="panel statistics-panel"><h2>{tester ? 'My testing tasks by status' : 'My tasks by status'}</h2><StatusChart values={data.tasksByStatus} /></section><section className="panel statistics-panel"><h2>{tester ? 'Bugs reported over time' : 'My completed tasks over time'}</h2><BarChart values={data.completedOverTime} /></section></div></>
}

function LoadingState() { return <section className="panel statistics-empty"><h2>Loading statistics...</h2><p>Preparing the selected workspace view.</p></section> }
function ErrorState({ onRetry }: { onRetry: () => void }) { return <section className="panel statistics-empty"><Feedback><strong>Unable to load statistics</strong><p>Try again when the data source is available.</p></Feedback><button className="button button-primary" type="button" onClick={onRetry}>Try again</button></section> }
function EmptyState({ text }: { text: string }) { return <section className="panel statistics-empty"><h2>No statistics available</h2><p>{text}</p></section> }

export default function StatisticsPage({ workspaceName, projects }: { workspaceName: string; projects: StatisticsProject[] }) {
  const [scenario, setScenario] = useState<StatisticsScenario>('project-pm')
  const [projectId, setProjectId] = useState('project-a')
  const [period, setPeriod] = useState<Period>('This month')
  const [showProjectDetails, setShowProjectDetails] = useState(false)
  const [data, setData] = useState<StatisticsPreviewData | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [retryToken, setRetryToken] = useState(0)
  const access = useMemo(() => getStatisticsAccess(scenario, projectId), [scenario, projectId])

  useEffect(() => { let active = true; setData(null); setLoadError(false); fetchStatisticsPreview().then((result) => { if (active) setData(result) }).catch(() => { if (active) setLoadError(true) }); return () => { active = false } }, [retryToken])
  const heading = access.workspaceAdmin && !showProjectDetails ? 'Workspace Overview' : access.canViewProject || showProjectDetails ? 'Project Statistics' : 'My Statistics'
  const header = <WorkspacePageHeading
    label={`Analytics · ${workspaceName}`}
    title={heading}
    description={data ? `Demo metrics are shown for ${projects.length ? 'the current workspace context' : 'the preview workspace'} until statistics APIs are available.` : undefined}
  />
  if (loadError) return <>{header}<div className="statistics-page"><ErrorState onRetry={() => setRetryToken((value) => value + 1)} /></div></>
  if (!data) return <>{header}<div className="statistics-page"><LoadingState /></div></>

  const selectedProject = data.projects.find((project) => project.id === projectId)
  const projectData = data.projectStatistics[projectId]
  const personalData = data.personalStatistics[projectId]
  const visibleProjectDetails = selectedProject && projectData
  return <>{header}<div className="statistics-page"><div className="statistics-toolbar"><label>Project<select value={projectId} onChange={(event) => { setProjectId(event.currentTarget.value); setShowProjectDetails(false) }}>{data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label><label>Period<select value={period} onChange={(event) => setPeriod(event.currentTarget.value as Period)}><option>This week</option><option>This month</option><option>Last 3 months</option></select></label>{import.meta.env.DEV && <label>Demo scenario<select value={scenario} onChange={(event) => { setScenario(event.currentTarget.value as StatisticsScenario); setShowProjectDetails(false) }}>{Object.entries(scenarioLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}</div><div className="statistics-demo-note">Data source: Demo data · Period: {period}</div>{access.workspaceAdmin && !showProjectDetails ? <WorkspaceStatistics data={data.workspace} onSelectProject={(name) => { const project = data.projects.find((item) => item.name === name); if (project) { setProjectId(project.id); setShowProjectDetails(true) } }} /> : access.canViewProject || showProjectDetails ? visibleProjectDetails ? <ProjectStatistics data={projectData} onBack={access.workspaceAdmin ? () => setShowProjectDetails(false) : undefined} /> : <EmptyState text="Select a project with available statistics." /> : access.canViewPersonal && personalData ? <PersonalStatistics data={personalData} tester={access.projectRole === 'Tester'} /> : <EmptyState text="Your current role does not have access to statistics in this project." />}</div></>
}
