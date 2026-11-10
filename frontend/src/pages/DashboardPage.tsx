import { type CSSProperties, type FormEvent, type ReactNode, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'
import { getCurrentUser, getMyWorkspaces } from '../api/users'
import UsersPage from './UsersPage'
import StatisticsPage from '../features/statistics/StatisticsPage'
import CalendarPage from '../features/calendar/CalendarPage'
import { calendarMockEvents } from '../features/calendar/calendarMockData'
import { getTaskUrgency } from '../features/calendar/calendarUtils'

type View = 'dashboard' | 'projects' | 'users' | 'reports' | 'settings' | 'notifications' | 'chat' | 'calendar'
type Workspace = { id: number; name: string }
type WorkspaceState = { workspaceName?: string }
type ProjectStatus = 'In progress' | 'On hold' | 'Completed'
type ProjectTask = { id: string; title: string; done: boolean; description?: string; dueDate?: string; assignee?: string; priority?: 'Low' | 'Medium' | 'High' }
type Project = { id: string; name: string; description?: string; status: ProjectStatus; progress: number; deadline: string; archived: boolean; tasks?: ProjectTask[] }
type CurrentUser = { id: number; username: string; email: string }

function getStoredProjects() {
  try {
    const stored = localStorage.getItem('ochiva_projects_by_workspace')
    return stored ? JSON.parse(stored) as Record<string, Project[]> : {}
  } catch {
    return {}
  }
}

function getStoredWorkers() {
  try {
    const stored = localStorage.getItem('ochiva_workers_by_workspace')
    return stored ? JSON.parse(stored) as Record<string, string[]> : {}
  } catch {
    return {}
  }
}

const sidebarItems: { id: View; label: string; icon: IconName }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'projects', label: 'Projects', icon: 'projects' },
  { id: 'users', label: 'Users', icon: 'users' },
  { id: 'reports', label: 'Reports', icon: 'reports' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
]

const routeViews: Record<string, View> = {
  '/dashboard': 'dashboard',
  '/projects': 'projects',
  '/users': 'users',
  '/reports': 'reports',
  '/settings': 'settings',
  '/notifications': 'notifications',
  '/chat': 'chat',
  '/calendar': 'calendar',
}

function getInitialWorkspace(locationName: string) {
  const fallback = [{ id: 1, name: 'OCHIVA Studio' }]
  try {
    const stored = localStorage.getItem('ochiva_workspaces')
    const workspaces = stored ? JSON.parse(stored) as Workspace[] : fallback
    if (!Array.isArray(workspaces) || workspaces.length === 0) return fallback
    if (locationName && !workspaces.some((workspace) => workspace.name === locationName)) {
      return [...workspaces, { id: Date.now(), name: locationName }]
    }
    return workspaces
  } catch {
    return fallback
  }
}

export default function DashboardPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const projectId = location.pathname.match(/^\/projects\/([^/]+)$/)?.[1]
  const locationState = location.state as WorkspaceState | null
  const onboardingWorkspace = locationState?.workspaceName?.trim() ?? ''
  const [workspaces, setWorkspaces] = useState<Workspace[]>(() => getInitialWorkspace(onboardingWorkspace))
  const [workspaceName, setWorkspaceName] = useState(() => {
    if (onboardingWorkspace) return onboardingWorkspace
    const savedActive = localStorage.getItem('ochiva_active_workspace')
    return savedActive || getInitialWorkspace('').at(0)?.name || 'OCHIVA Studio'
  })
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false)
  const [creatingWorkspace, setCreatingWorkspace] = useState(false)
  const [newWorkspaceName, setNewWorkspaceName] = useState('')
  const activeView = projectId ? 'projects' : routeViews[location.pathname] ?? 'dashboard'
  const [workspaceSearch, setWorkspaceSearch] = useState('')
  const [timerRunning, setTimerRunning] = useState(false)
  const [timerSeconds, setTimerSeconds] = useState(0)
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null)
  const [projectsByWorkspace, setProjectsByWorkspace] = useState<Record<string, Project[]>>(getStoredProjects)
  const [workersByWorkspace, setWorkersByWorkspace] = useState<Record<string, string[]>>(getStoredWorkers)
  const projects = projectsByWorkspace[workspaceName] ?? []
  const workers = Array.from(new Set([
    ...(workersByWorkspace[workspaceName] ?? []),
    ...projects.flatMap((project) => (project.tasks ?? []).map((task) => task.assignee).filter((name): name is string => Boolean(name?.trim()))),
  ]))

  useEffect(() => {
    const token = localStorage.getItem('access_token')
    if (!token) return
    const controller = new AbortController()
    Promise.all([getCurrentUser(token, controller.signal), getMyWorkspaces(token, controller.signal)])
      .then(([user, memberships]) => {
        const storedTimer = localStorage.getItem(`ochiva_work_timer_${user.id}`)
        if (storedTimer) {
          try {
            const timer = JSON.parse(storedTimer) as { seconds?: number; running?: boolean }
            setTimerSeconds(Number.isFinite(timer.seconds) ? timer.seconds! : 0)
            setTimerRunning(Boolean(timer.running))
          } catch {
            localStorage.removeItem(`ochiva_work_timer_${user.id}`)
          }
        }
        setCurrentUser(user)
        const actualWorkspaces = memberships.map(({ workspace }) => ({ id: workspace.id, name: workspace.name }))
        setWorkspaces(actualWorkspaces)
        if (actualWorkspaces.length) {
          setWorkspaceName((selectedName) => actualWorkspaces.some((workspace) => workspace.name === selectedName) ? selectedName : actualWorkspaces[0].name)
        }
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    localStorage.setItem('ochiva_workspaces', JSON.stringify(workspaces))
    localStorage.setItem('ochiva_active_workspace', workspaceName)
  }, [workspaces, workspaceName])

  useEffect(() => {
    localStorage.setItem('ochiva_projects_by_workspace', JSON.stringify(projectsByWorkspace))
  }, [projectsByWorkspace])

  useEffect(() => {
    localStorage.setItem('ochiva_workers_by_workspace', JSON.stringify(workersByWorkspace))
  }, [workersByWorkspace])

  useEffect(() => {
    if (currentUser) localStorage.setItem(`ochiva_work_timer_${currentUser.id}`, JSON.stringify({ seconds: timerSeconds, running: timerRunning }))
  }, [currentUser, timerRunning, timerSeconds])

  useEffect(() => {
    if (!timerRunning) return
    const intervalId = window.setInterval(() => setTimerSeconds((seconds) => seconds + 1), 1000)
    return () => window.clearInterval(intervalId)
  }, [timerRunning])

  function addWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = newWorkspaceName.trim()
    if (!name) return
    const workspace = { id: Date.now(), name }
    setWorkspaces((current) => [...current, workspace])
    setWorkspaceName(name)
    setNewWorkspaceName('')
    setCreatingWorkspace(false)
    setWorkspaceMenuOpen(false)
  }

  function logOut() {
    localStorage.removeItem('access_token')
    navigate('/login')
  }

  function navigateToView(view: View) {
    const destination = view === 'dashboard' ? '/dashboard' : `/${view}`
    if (location.pathname !== destination) navigate(destination)
  }

  function addProject(project: Omit<Project, 'id' | 'archived'>) {
    setProjectsByWorkspace((current) => ({
      ...current,
      [workspaceName]: [...(current[workspaceName] ?? []), { ...project, id: crypto.randomUUID(), archived: false }],
    }))
  }

  function updateProject(projectId: string, updates: Partial<Project>) {
    setProjectsByWorkspace((current) => ({
      ...current,
      [workspaceName]: (current[workspaceName] ?? []).map((project) =>
        project.id === projectId ? { ...project, ...updates } : project,
      ),
    }))
  }

  function deleteProject(projectId: string) {
    setProjectsByWorkspace((current) => ({
      ...current,
      [workspaceName]: (current[workspaceName] ?? []).filter((project) => project.id !== projectId),
    }))
    navigate('/projects')
  }

  function addWorker(workerName: string) {
    const normalizedName = workerName.trim()
    if (!normalizedName) return
    setWorkersByWorkspace((current) => {
      const existing = current[workspaceName] ?? []
      if (existing.some((worker) => worker.toLocaleLowerCase() === normalizedName.toLocaleLowerCase())) return current
      return { ...current, [workspaceName]: [...existing, normalizedName] }
    })
  }

  const formattedTime = [Math.floor(timerSeconds / 3600), Math.floor((timerSeconds % 3600) / 60), timerSeconds % 60]
    .map((value) => String(value).padStart(2, '0'))
    .join(':')

  return (
    <main className="admin-shell">
      <header className="admin-topbar">
        <Link className="admin-brand" to="/" aria-label="OCHIVA home">
          <img src={ochivaLogo} alt="OCHIVA" />
        </Link>

        <div className="workspace-picker-wrap">
          <button
            className="workspace-picker"
            type="button"
            aria-expanded={workspaceMenuOpen}
            onClick={() => setWorkspaceMenuOpen((open) => !open)}
          >
            <span className="workspace-picker-name">{workspaceName}</span>
            <Icon name="chevrons" />
          </button>
          {workspaceMenuOpen && (
            <div className="workspace-menu">
              <span className="menu-caption">YOUR WORKSPACES</span>
              {workspaces.map((workspace) => (
                <button
                  className={`workspace-menu-item${workspace.name === workspaceName ? ' is-current' : ''}`}
                  key={workspace.id}
                  type="button"
                  onClick={() => {
                    setWorkspaceName(workspace.name)
                    setWorkspaceMenuOpen(false)
                  }}
                >
                  <span className="workspace-menu-avatar">{workspace.name.charAt(0).toUpperCase()}</span>
                  {workspace.name}
                  {workspace.name === workspaceName && <Icon name="check" />}
                </button>
              ))}
              {creatingWorkspace ? (
                <form className="new-workspace-form" onSubmit={addWorkspace}>
                  <input
                    autoFocus
                    aria-label="New workspace name"
                    placeholder="Workspace name"
                    value={newWorkspaceName}
                    onChange={(event) => setNewWorkspaceName(event.currentTarget.value)}
                  />
                  <button className="icon-button compact-icon-button" type="submit" aria-label="Create workspace"><Icon name="check" /></button>
                </form>
              ) : (
                <button className="workspace-create-button" type="button" onClick={() => setCreatingWorkspace(true)}>
                  <Icon name="plus" /> Create a workspace
                </button>
              )}
            </div>
          )}
        </div>

        <label className="workspace-search">
          <Icon name="search" />
          <input
            aria-label="Search this workspace"
            placeholder="Search this workspace..."
            value={workspaceSearch}
            onChange={(event) => setWorkspaceSearch(event.currentTarget.value)}
          />
          <kbd>⌘ K</kbd>
        </label>

        <div className="work-timer" aria-live="polite">
          <Icon name="clock" />
          <span className="timer-label">Work time</span>
          <strong>{formattedTime}</strong>
          <button
            className={`timer-toggle${timerRunning ? ' is-running' : ''}`}
            type="button"
            aria-label={timerRunning ? 'Stop work timer' : 'Start work timer'}
            title={timerRunning ? 'Stop timer' : 'Start timer'}
            onClick={() => setTimerRunning((running) => !running)}
          >
            <Icon name={timerRunning ? 'pause' : 'play'} />
          </button>
        </div>

        <div className="topbar-tools" aria-label="Workspace tools">
          <button className={`icon-button topbar-icon${activeView === 'notifications' ? ' is-active' : ''}`} type="button" aria-label="Notifications" onClick={() => navigateToView('notifications')}>
            <Icon name="bell" />
            <span className="notification-dot" />
          </button>
          <button className={`icon-button topbar-icon${activeView === 'chat' ? ' is-active' : ''}`} type="button" aria-label="Chat" onClick={() => navigateToView('chat')}>
            <Icon name="chat" />
          </button>
          <button className={`icon-button topbar-icon${activeView === 'calendar' ? ' is-active' : ''}`} type="button" aria-label="Calendar" onClick={() => navigateToView('calendar')}>
            <Icon name="calendar" />
          </button>
        </div>
      </header>

      <div className="admin-body">
        <aside className="admin-sidebar" aria-label="Workspace navigation">
          <div className="sidebar-workspace-label">WORKSPACE</div>
          <nav className="sidebar-nav">
            {sidebarItems.map((item) => (
              <button
                className={`sidebar-link${activeView === item.id ? ' is-active' : ''}`}
                key={item.id}
                type="button"
                aria-current={activeView === item.id ? 'page' : undefined}
                onClick={() => navigateToView(item.id)}
              >
                <Icon name={item.icon} />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="sidebar-bottom">
            <div className="sidebar-profile">
              <div className="profile-avatar">A</div>
              <div className="profile-copy">
                <strong>Workspace Admin</strong>
                <span>Administrator</span>
              </div>
              <button className="icon-button profile-menu-button" type="button" aria-label="Profile options"><Icon name="more" /></button>
            </div>
            <button className="sidebar-link" type="button" onClick={() => navigateToView('settings')}><Icon name="sliders" /><span>Personalize</span></button>
            <button className="sidebar-link" type="button" onClick={logOut}><Icon name="logout" /><span>Log out</span></button>
          </div>
        </aside>

        <section className="admin-content">
          {activeView === 'dashboard' ? (
            <DashboardOverview
              workspaceName={workspaceName}
              onOpenCalendar={() => navigateToView('calendar')}
            />
          ) : activeView === 'projects' ? (
            projectId ? (
              <ProjectDetailView
                project={projects.find((project) => project.id === projectId)}
                workers={workers}
                onAddWorker={addWorker}
                onBack={() => navigate('/projects')}
                onUpdate={(updates) => updateProject(projectId, updates)}
                onDelete={() => deleteProject(projectId)}
              />
            ) : (
              <ProjectsView projects={projects} onCreateProject={addProject} onUpdateProject={updateProject} />
            )
          ) : activeView === 'users' ? (
            <UsersPage workspaceName={workspaceName} />
          ) : activeView === 'reports' ? (
            <StatisticsPage workspaceName={workspaceName} projects={projects} />
          ) : activeView === 'calendar' ? (
            <CalendarPage workspaceName={workspaceName} />
          ) : (
            <WorkspaceSection view={activeView} workspaceName={workspaceName} />
          )}
        </section>
      </div>
    </main>
  )
}

function DashboardOverview({ workspaceName, onOpenCalendar }: { workspaceName: string; onOpenCalendar: () => void }) {
  return (
    <div className="dashboard-overview">
      <div className="content-heading">
        <div>
          <span className="eyebrow">ADMIN OVERVIEW</span>
          <h1>{workspaceName}</h1>
          <p>Here’s what’s happening across your workspace.</p>
        </div>
      </div>

      <div className="overview-grid">
        <FutureDashboardCard title="Activity" label="TEAM PULSE" description="Team activity and active member insights will appear here." icon="dashboard" />
        <FutureDashboardCard title="Work time" label="TEAM EFFORT" description="Tracked hours and workload reports will appear here." icon="clock" />
        <FutureDashboardCard title="Manage members" label="PEOPLE & ACCESS" description="Workspace members, roles, and access controls will appear here." icon="users" />
        <CalendarPreview onOpenCalendar={onOpenCalendar} />
      </div>
    </div>
  )
}

function CalendarPreview({ onOpenCalendar }: { onOpenCalendar: () => void }) {
  return <section className="panel dashboard-calendar-preview" aria-labelledby="dashboard-calendar-title"><div className="dashboard-calendar-heading"><div><span className="panel-kicker">UPCOMING</span><h2 id="dashboard-calendar-title">Calendar</h2></div><button className="statistics-link-button" type="button" onClick={onOpenCalendar}>View all</button></div><div className="dashboard-calendar-events">{calendarMockEvents.slice(0, 3).map((event) => { const urgency = event.type === 'task' ? getTaskUrgency(event.date) : null; return <button className="dashboard-calendar-event" type="button" key={event.id} onClick={onOpenCalendar}><span className={`dashboard-calendar-event-date is-${event.type}${urgency ? ` is-${urgency}` : ''}`}>{new Date(`${event.date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span><span className="dashboard-calendar-event-copy"><strong>{event.title}</strong><small>{event.projectName}{event.time ? ` · ${event.time}` : ''}</small></span><span className={`dashboard-calendar-event-dot is-${event.type}${urgency ? ` is-${urgency}` : ''}`} /></button> })}</div></section>
}

function FutureDashboardCard({ title, label, description, icon }: { title: string; label: string; description: string; icon: IconName }) {
  return (
    <section className="panel future-dashboard-card" aria-label={title}>
      <span className="panel-kicker">{label}</span>
      <span className="future-card-icon"><Icon name={icon} /></span>
      <h2>{title}</h2>
      <p>{description}</p>
    </section>
  )
}

function ProjectsView({
  projects,
  onCreateProject,
  onUpdateProject,
}: {
  projects: Project[]
  onCreateProject: (project: Omit<Project, 'id' | 'archived'>) => void
  onUpdateProject: (projectId: string, updates: Partial<Project>) => void
}) {
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'All statuses' | ProjectStatus>('All statuses')
  const [showArchived, setShowArchived] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const activeProjects = projects.filter((project) => !project.archived)
  const archivedCount = projects.filter((project) => project.archived).length
  const visibleProjects = projects.filter((project) => {
    const matchesArchive = project.archived === showArchived
    const matchesQuery = project.name.toLowerCase().includes(query.trim().toLowerCase())
    const matchesStatus = statusFilter === 'All statuses' || project.status === statusFilter
    return matchesArchive && matchesQuery && matchesStatus
  })
  const statusCounts = {
    'In progress': activeProjects.filter((project) => project.status === 'In progress').length,
    'On hold': activeProjects.filter((project) => project.status === 'On hold').length,
    Completed: activeProjects.filter((project) => project.status === 'Completed').length,
  }

  function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const name = String(formData.get('name') ?? '').trim()
    if (!name) return
    onCreateProject({
      name,
      description: String(formData.get('description') ?? '').trim(),
      status: String(formData.get('status') ?? 'In progress') as ProjectStatus,
      progress: 0,
      deadline: String(formData.get('deadline') ?? ''),
    })
    setCreateOpen(false)
  }

  return (
    <div className="projects-page">
      <div className="project-summary-grid">
        <section className="panel project-summary-card project-status-summary" aria-labelledby="project-status-summary-title">
          <h2 id="project-status-summary-title">Project status</h2>
          <div className="project-active-total"><strong>{statusCounts['In progress']}</strong><span>In progress</span></div>
          <div className="project-status-rows">
            <div><span className="project-status-dot on-hold" /><span>On hold</span><strong>{statusCounts['On hold']}</strong></div>
            <div><span className="project-status-dot completed" /><span>Completed</span><strong>{statusCounts.Completed}</strong></div>
          </div>
        </section>

        <section className="panel project-summary-card" aria-labelledby="project-time-summary-title">
          <div className="project-summary-heading"><h2 id="project-time-summary-title">Work time</h2><span>THIS WEEK</span></div>
          <div className="project-summary-empty"><Icon name="clock" /><p>No tracked time yet</p></div>
        </section>

        <section className="panel project-summary-card" aria-labelledby="project-task-summary-title">
          <div className="project-summary-heading"><h2 id="project-task-summary-title">Task health</h2><span>THIS WEEK</span></div>
          <div className="project-summary-empty"><Icon name="dashboard" /><p>Task data will appear here</p></div>
        </section>
      </div>

      <div className="projects-heading">
        <div><span className="eyebrow">WORKSPACE</span><h1>Projects</h1></div>
      </div>

      <div className="project-toolbar">
        <div className="project-search-wrap">
          <label className="project-search">
            <Icon name="search" />
            <input data-testid="projects-search" aria-label="Search projects" placeholder="Search projects..." value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
          </label>
          <div className="project-filter-wrap">
            <button className={`project-filter-button${filterOpen ? ' is-active' : ''}`} type="button" aria-label="Filter projects by status" aria-expanded={filterOpen} onClick={() => setFilterOpen((open) => !open)}><Icon name="filter" /></button>
            {filterOpen && (
              <div className="project-filter-menu" role="group" aria-label="Project status filter">
                {(['All statuses', 'In progress', 'On hold', 'Completed'] as const).map((status) => (
                  <button key={status} type="button" aria-pressed={statusFilter === status} onClick={() => { setStatusFilter(status); setFilterOpen(false) }}>{status}</button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="project-toolbar-actions">
          <button className={`button button-outline archived-toggle${showArchived ? ' is-selected' : ''}`} type="button" aria-pressed={showArchived} onClick={() => setShowArchived((archived) => !archived)}>
            <Icon name="projects" />{showArchived ? 'Back to projects' : `Archived${archivedCount ? ` (${archivedCount})` : ''}`}
          </button>
          <button className="button button-primary" type="button" data-testid="project-create-open" onClick={() => setCreateOpen(true)}><Icon name="plus" />Create a project</button>
        </div>
      </div>

      {visibleProjects.length ? (
        <div className="project-card-grid">
          {visibleProjects.map((project) => (
            <article className="panel project-card" key={project.id}>
              <Link className="project-card-overlay" to={`/projects/${project.id}`} aria-label={`Open project ${project.name}`}><span className="visually-hidden">Open project {project.name}</span></Link>
              <div className="project-card-heading">
                <div className="project-open-link" aria-hidden="true">
                  <h2>{project.name}</h2><span>Open project <Icon name="arrow" /></span>
                </div>
                <label className={`project-status-select status-${project.status.toLowerCase().replace(' ', '-')}`}>
                  <span className="visually-hidden">Status for {project.name}</span>
                  <select aria-label={`Status for ${project.name}`} value={project.status} onChange={(event) => onUpdateProject(project.id, { status: event.currentTarget.value as ProjectStatus })}>
                    <option>In progress</option><option>On hold</option><option>Completed</option>
                  </select>
                  <Icon name="chevron" />
                </label>
              </div>
              <label className="project-progress-label" htmlFor={`progress-${project.id}`}>
                <span>Project progress</span><output>{project.progress}%</output>
              </label>
              <input id={`progress-${project.id}`} className="project-progress-input" aria-label={`Progress for ${project.name}`} type="range" min="0" max="100" value={project.progress} onChange={(event) => onUpdateProject(project.id, { progress: Number(event.currentTarget.value) })} style={{ '--progress': `${project.progress}%` } as CSSProperties} />
              <div className="project-card-footer">
                <div><span>Deadline</span><strong>{project.deadline ? new Date(`${project.deadline}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not set'}</strong></div>
                <button className="project-archive-button" type="button" onClick={() => onUpdateProject(project.id, { archived: !project.archived })}>{project.archived ? 'Restore' : 'Archive'}</button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <section className="panel project-empty-state">
          <span className="future-card-icon"><Icon name="projects" /></span>
          <h2>{showArchived ? 'No archived projects' : query || statusFilter !== 'All statuses' ? 'No matching projects' : 'No projects yet'}</h2>
          <p>{showArchived ? 'Archived projects will appear here.' : query || statusFilter !== 'All statuses' ? 'Try a different search or status filter.' : 'Create a project to start tracking its status, progress, and deadline.'}</p>
          {!showArchived && !query && statusFilter === 'All statuses' && <button className="button button-primary" type="button" onClick={() => setCreateOpen(true)}><Icon name="plus" />Create a project</button>}
        </section>
      )}

      {createOpen && (
        <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCreateOpen(false) }}>
          <section className="project-dialog" role="dialog" aria-modal="true" aria-labelledby="project-dialog-title">
            <button className="icon-button dialog-close" type="button" aria-label="Close dialog" onClick={() => setCreateOpen(false)}><Icon name="close" /></button>
            <span className="panel-kicker">PROJECTS</span>
            <h2 id="project-dialog-title">Create a project</h2>
            <p>Add the project details you know. You can update them later.</p>
            <form data-testid="project-create-form" onSubmit={createProject}>
              <label htmlFor="project-name">Project name</label>
              <input id="project-name" data-testid="project-name" name="name" autoFocus required maxLength={80} placeholder="Enter a project name" />
              <label htmlFor="project-description">Description <span>(optional)</span></label>
              <textarea id="project-description" name="description" maxLength={500} placeholder="What is this project about?" />
              <label htmlFor="project-status">Status</label>
              <select id="project-status" name="status" defaultValue="In progress"><option>In progress</option><option>On hold</option><option>Completed</option></select>
              <label htmlFor="project-deadline">Deadline <span>(optional)</span></label>
              <input id="project-deadline" name="deadline" type="date" />
              <div className="dialog-actions">
                <button className="button button-outline" type="button" onClick={() => setCreateOpen(false)}>Cancel</button>
                <button className="button button-primary" type="submit" data-testid="project-submit">Create project</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}

function ProjectDetailView({
  project,
  workers,
  onAddWorker,
  onBack,
  onUpdate,
  onDelete,
}: {
  project: Project | undefined
  workers: string[]
  onAddWorker: (workerName: string) => void
  onBack: () => void
  onUpdate: (updates: Partial<Project>) => void
  onDelete: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [taskEditorOpen, setTaskEditorOpen] = useState(false)
  const [taskBeingEdited, setTaskBeingEdited] = useState<ProjectTask | null>(null)
  const [taskQuery, setTaskQuery] = useState('')
  const [taskFilter, setTaskFilter] = useState<'All tasks' | 'Open' | 'Completed'>('All tasks')
  if (!project) return <section className="panel project-empty-state"><h1>Project not found</h1><p>It may have been deleted or moved.</p><button className="button button-primary" type="button" onClick={onBack}>Back to projects</button></section>
  const projectName = project.name
  const tasks = project.tasks ?? []
  const visibleTasks = tasks.filter((task) => {
    const matchesText = `${task.title} ${task.description ?? ''} ${task.assignee ?? ''}`.toLowerCase().includes(taskQuery.trim().toLowerCase())
    const matchesFilter = taskFilter === 'All tasks' || (taskFilter === 'Completed' ? task.done : !task.done)
    return matchesText && matchesFilter
  })

  function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const title = String(data.get('title') ?? '').trim()
    if (!title) return
    const newAssignee = String(data.get('newAssignee') ?? '').trim()
    const assignee = newAssignee || String(data.get('assignee') ?? '').trim()
    if (newAssignee) onAddWorker(newAssignee)
    const task = {
      id: taskBeingEdited?.id ?? crypto.randomUUID(),
      title,
      description: String(data.get('description') ?? '').trim(),
      dueDate: String(data.get('dueDate') ?? ''),
      assignee,
      priority: String(data.get('priority') ?? 'Medium') as ProjectTask['priority'],
      done: taskBeingEdited?.done ?? false,
    }
    onUpdate({ tasks: taskBeingEdited ? tasks.map((item) => item.id === task.id ? task : item) : [...tasks, task] })
    setTaskEditorOpen(false)
    setTaskBeingEdited(null)
  }

  function confirmDelete() {
    if (window.confirm(`Delete “${projectName}” and its tasks? This cannot be undone.`)) onDelete()
  }

  return (
    <div className="project-detail-page">
      <button className="project-back-button" type="button" onClick={onBack}><Icon name="arrow" /> All projects</button>
      <section className="panel project-detail-card">
        <div className="project-detail-heading">
          <div><span className="eyebrow">PROJECT</span><h1>{project.name}</h1></div>
          <div className="project-detail-actions">
            <button className="button button-outline" type="button" onClick={() => setEditing(true)}>Edit project</button>
            <button className="button button-outline" type="button" onClick={() => onUpdate({ archived: !project.archived })}>{project.archived ? 'Restore' : 'Archive'}</button>
            <button className="button button-danger" type="button" onClick={confirmDelete}>Delete</button>
          </div>
        </div>
        {project.description && <p className="project-detail-description">{project.description}</p>}
        <div className="project-detail-meta">
          <span className={`project-detail-status status-${project.status.toLowerCase().replace(' ', '-')}`}>{project.status}</span>
          <span>Deadline: {project.deadline ? new Date(`${project.deadline}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not set'}</span>
          {project.archived && <span className="project-archived-label">Archived</span>}
        </div>
        <label className="project-progress-label" htmlFor="detail-project-progress"><span>Project progress</span><output>{project.progress}%</output></label>
        <input id="detail-project-progress" className="project-progress-input" aria-label="Project progress" type="range" min="0" max="100" value={project.progress} onChange={(event) => onUpdate({ progress: Number(event.currentTarget.value) })} style={{ '--progress': `${project.progress}%` } as CSSProperties} />
      </section>
      <section className="panel project-tasks-card" aria-labelledby="project-tasks-title">
        <div className="project-tasks-heading"><div><span className="eyebrow">PROJECT WORK</span><h2 id="project-tasks-title">Tasks <span>{tasks.filter((task) => task.done).length} completed · {tasks.length} total</span></h2></div><button className="button button-primary" type="button" onClick={() => { setTaskBeingEdited(null); setTaskEditorOpen(true) }}><Icon name="plus" />Add task</button></div>
        <div className="project-task-controls"><label className="project-task-search"><Icon name="search" /><input aria-label="Search tasks" placeholder="Search tasks..." value={taskQuery} onChange={(event) => setTaskQuery(event.currentTarget.value)} /></label><label className="project-task-filter"><span className="visually-hidden">Filter tasks</span><select value={taskFilter} onChange={(event) => setTaskFilter(event.currentTarget.value as typeof taskFilter)}><option>All tasks</option><option>Open</option><option>Completed</option></select></label></div>
        {tasks.length ? visibleTasks.length ? <ul className="project-task-list">{visibleTasks.map((task) => <li key={task.id}>
          <label className="project-task-main"><input type="checkbox" checked={task.done} aria-label={`Mark ${task.title} ${task.done ? 'open' : 'complete'}`} onChange={(event) => onUpdate({ tasks: tasks.map((item) => item.id === task.id ? { ...item, done: event.currentTarget.checked } : item) })} /><span className="project-task-copy"><strong className={task.done ? 'is-done' : ''}>{task.title}</strong>{task.description && <small>{task.description}</small>}</span></label>
          {task.assignee && <span className="task-assignee" title={`Assigned to ${task.assignee}`}>{task.assignee}</span>}
          <span className={`task-priority priority-${(task.priority ?? 'Medium').toLowerCase()}`}>{task.priority ?? 'Medium'}</span>
          {task.dueDate && <time className="project-task-date" dateTime={task.dueDate}>{new Date(`${task.dueDate}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</time>}
          <button className="project-task-action" type="button" aria-label={`Edit task ${task.title}`} onClick={() => { setTaskBeingEdited(task); setTaskEditorOpen(true) }}>Edit</button>
          <button className="project-task-delete" type="button" aria-label={`Delete task ${task.title}`} onClick={() => onUpdate({ tasks: tasks.filter((item) => item.id !== task.id) })}><Icon name="close" /></button>
        </li>)}</ul> : <p className="project-no-tasks">No tasks match this search or filter.</p> : <p className="project-no-tasks">No tasks yet. Add the first task to start planning this project.</p>}
      </section>
      {editing && <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditing(false) }}>
        <section className="project-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-project-title">
          <button className="icon-button dialog-close" type="button" aria-label="Close dialog" onClick={() => setEditing(false)}><Icon name="close" /></button>
          <span className="panel-kicker">PROJECTS</span><h2 id="edit-project-title">Edit project</h2><p>Update the project details.</p>
          <form onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); onUpdate({ name: String(data.get('name')).trim(), description: String(data.get('description') ?? '').trim(), status: String(data.get('status')) as ProjectStatus, deadline: String(data.get('deadline') ?? '') }); setEditing(false) }}>
            <label htmlFor="edit-project-name">Project name</label><input id="edit-project-name" name="name" required maxLength={80} defaultValue={project.name} />
            <label htmlFor="edit-project-description">Description <span>(optional)</span></label><textarea id="edit-project-description" name="description" maxLength={500} defaultValue={project.description ?? ''} />
            <label htmlFor="edit-project-status">Status</label><select id="edit-project-status" name="status" defaultValue={project.status}><option>In progress</option><option>On hold</option><option>Completed</option></select>
            <label htmlFor="edit-project-deadline">Deadline <span>(optional)</span></label><input id="edit-project-deadline" name="deadline" type="date" defaultValue={project.deadline} />
            <div className="dialog-actions"><button className="button button-outline" type="button" onClick={() => setEditing(false)}>Cancel</button><button className="button button-primary" type="submit">Save changes</button></div>
          </form>
        </section>
      </div>}
      {taskEditorOpen && <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) { setTaskEditorOpen(false); setTaskBeingEdited(null) } }}>
        <section className="project-dialog" role="dialog" aria-modal="true" aria-labelledby="task-dialog-title">
          <button className="icon-button dialog-close" type="button" aria-label="Close dialog" onClick={() => { setTaskEditorOpen(false); setTaskBeingEdited(null) }}><Icon name="close" /></button>
          <span className="panel-kicker">{project.name}</span><h2 id="task-dialog-title">{taskBeingEdited ? 'Edit task' : 'Add a task'}</h2><p>Keep the task details and deadline in one place.</p>
          <form onSubmit={saveTask}>
            <label htmlFor="task-title">Task name</label><input id="task-title" name="title" autoFocus required maxLength={120} defaultValue={taskBeingEdited?.title ?? ''} />
            <label htmlFor="task-description">Description <span>(optional)</span></label><textarea id="task-description" name="description" maxLength={500} defaultValue={taskBeingEdited?.description ?? ''} />
            <label htmlFor="task-assignee">Assign to a worker</label>
            <select id="task-assignee" name="assignee" defaultValue={taskBeingEdited?.assignee ?? ''}>
              <option value="">Unassigned</option>
              {workers.map((worker) => <option key={worker} value={worker}>{worker}</option>)}
            </select>
            <label htmlFor="new-task-worker">Add a worker by name <span>(optional)</span></label>
            <input id="new-task-worker" name="newAssignee" maxLength={120} placeholder="Enter worker name" defaultValue="" />
            <label htmlFor="task-priority">Priority</label><select id="task-priority" name="priority" defaultValue={taskBeingEdited?.priority ?? 'Medium'}><option>Low</option><option>Medium</option><option>High</option></select>
            <label htmlFor="task-due-date">Due date <span>(optional)</span></label><input id="task-due-date" name="dueDate" type="date" defaultValue={taskBeingEdited?.dueDate ?? ''} />
            <div className="dialog-actions"><button className="button button-outline" type="button" onClick={() => { setTaskEditorOpen(false); setTaskBeingEdited(null) }}>Cancel</button><button className="button button-primary" type="submit">{taskBeingEdited ? 'Save task' : 'Add task'}</button></div>
          </form>
        </section>
      </div>}
    </div>
  )
}

function WorkspaceSection({ view, workspaceName }: { view: View; workspaceName: string }) {
  if (view === 'dashboard' || view === 'users') return null
  const content: Record<Exclude<View, 'dashboard' | 'users'>, { title: string; description: string; icon: IconName }> = {
    projects: { title: 'Projects', description: 'Projects in your workspace will show up here.', icon: 'projects' },
    reports: { title: 'Reports', description: 'Workspace activity and time reports will show up here.', icon: 'reports' },
    settings: { title: 'Workspace settings', description: 'Manage workspace preferences and member access.', icon: 'settings' },
    notifications: { title: 'Notifications', description: 'You’re all caught up. New workspace updates will appear here.', icon: 'bell' },
    chat: { title: 'Workspace chat', description: 'Your workspace conversations will show up here.', icon: 'chat' },
    calendar: { title: 'Workspace calendar', description: 'Upcoming workspace events will show up here.', icon: 'calendar' },
  }
  const { title, description, icon } = content[view]
  return (
    <div className="workspace-placeholder">
      <span className="eyebrow">{workspaceName}</span>
      <div className="placeholder-icon"><Icon name={icon} /></div>
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
  )
}

type IconName = 'dashboard' | 'projects' | 'users' | 'reports' | 'settings' | 'notifications' | 'chat' | 'calendar' | 'search' | 'clock' | 'play' | 'pause' | 'chevrons' | 'chevron' | 'check' | 'plus' | 'bell' | 'arrow' | 'filter' | 'sliders' | 'logout' | 'more' | 'close'

function Icon({ name }: { name: IconName }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, strokeWidth: 1.7, viewBox: '0 0 24 24', 'aria-hidden': true as const }
  const paths: Record<IconName, ReactNode> = {
    dashboard: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>,
    projects: <><path d="M3.5 7.5h6l2 2h9v9.5h-17z" /><path d="M3.5 7.5V5h6l2 2" /></>,
    users: <><circle cx="9" cy="8" r="3.2" /><path d="M3.5 20v-1.4A4.6 4.6 0 0 1 8.1 14h1.8a4.6 4.6 0 0 1 4.6 4.6V20z" /><path d="M16 5.2a3.2 3.2 0 0 1 0 6.2M17 14h.8a3.7 3.7 0 0 1 3.7 3.7V20h-4" /></>,
    reports: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
    settings: <><path d="M4 6.5h2.5m3 0H20M4 12h7m3 0h6M4 17.5h1m3 0h12" /><circle cx="8" cy="6.5" r="1.5" /><circle cx="12.5" cy="12" r="1.5" /><circle cx="6.5" cy="17.5" r="1.5" /></>,
    notifications: <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
    chat: <><path d="M5 4h14a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-6l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" /><circle cx="8.5" cy="10" r=".7" fill="currentColor" stroke="none" /><circle cx="12" cy="10" r=".7" fill="currentColor" stroke="none" /><circle cx="15.5" cy="10" r=".7" fill="currentColor" stroke="none" /></>,
    calendar: <><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.5 15.5 4.2 4.2" /></>,
    clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.2 2" /></>,
    play: <path d="m8 5 11 7-11 7z" />,
    pause: <><path d="M8 5h3v14H8zM15 5h3v14h-3z" /></>,
    chevrons: <><path d="m8 9 4-4 4 4M8 15l4 4 4-4" /></>,
    chevron: <path d="m8 10 4 4 4-4" />,
    check: <path d="m5 12 4 4L19 6" />,
    plus: <path d="M12 5v14M5 12h14" />,
    bell: <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
    arrow: <><path d="M5 12h13M13 6l6 6-6 6" /></>,
    filter: <><path d="M4 6h16M7 12h10m-7 6h4" /></>,
    sliders: <><path d="M4 7h9m4 0h3M4 17h3m4 0h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
    logout: <><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M15 16l4-4-4-4M19 12H9" /></>,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
  }
  return <svg {...common}>{paths[name]}</svg>
}
