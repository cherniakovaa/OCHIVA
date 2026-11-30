import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'
import {
  ApiError, createWorkspace, getCurrentUser, getMyWorkspaces, getWorkspaceMembers,
  getWorkspaceSettings, getWorkspaceStats, workspacePositionLabel,
  type ApiUser, type ApiWorkspaceMember, type ApiWorkspaceSettings, type ApiWorkspaceStats, type WorkspacePosition,
} from '../api/users'
import UsersPage from './UsersPage'
import SettingsPage from './SettingsPage'
import UserAvatar from '../components/UserAvatar'
import { getMemberDisplayName, getMemberInitials } from '../components/memberProfile'
import StatisticsPage from '../features/statistics/StatisticsPage'
import CalendarPage from '../features/calendar/CalendarPage'
import type { CalendarEvent } from '../features/calendar/calendarTypes'
import { formatCalendarDate, getCalendarEventClass, getDateKey } from '../features/calendar/calendarUtils'
import { useCalendarEvents } from '../features/calendar/useCalendarEvents'
import ProjectsBackendView from './ProjectsBackendView'
import WorkPage from '../features/work/WorkPage'
import PMWorkPage from '../features/work/PMWorkPage'

type View = 'dashboard' | 'projects' | 'my-work' | 'pm-work' | 'users' | 'reports' | 'settings' | 'notifications' | 'chat' | 'calendar'
type Workspace = { id: number; name: string }
type WorkspaceState = {
  workspaceName?: string
  workspaceId?: number
  calendarEvent?: { id: string; date: string; workspaceId: number | null }
}
type CurrentUser = ApiUser

const baseSidebarItems: { id: View; label: string; icon: IconName }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'projects', label: 'Projects', icon: 'projects' },
  { id: 'users', label: 'Users', icon: 'users' },
  { id: 'reports', label: 'Reports', icon: 'reports' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
]

function getSidebarItems(role?: WorkspacePosition['role'], hasProjectManagers = false) {
  if (role !== 'Admin' && role !== 'PM') return baseSidebarItems
  const workItems: { id: 'my-work' | 'pm-work'; label: string; icon: 'reports' }[] = [{ id: 'my-work', label: 'My Work', icon: 'reports' }]
  if (role === 'Admin' && hasProjectManagers) workItems.push({ id: 'pm-work' as const, label: 'PM Work', icon: 'reports' as const })
  return [baseSidebarItems[0], baseSidebarItems[1], ...workItems, ...baseSidebarItems.slice(2)]
}

const routeViews: Record<string, View> = {
  '/dashboard': 'dashboard',
  '/projects': 'projects',
  '/my-work': 'my-work',
  '/pm-work': 'pm-work',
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

function getUserDisplayName(user: CurrentUser) {
  return `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim() || user.username
}

function getUserInitials(user: CurrentUser) {
  const names = [user.first_name, user.last_name].filter((part): part is string => Boolean(part?.trim()))
  return (names.length ? names.map((part) => part.trim()[0]).join('') : user.username.slice(0, 2)).toLocaleUpperCase()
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
  const [workspaceCreationError, setWorkspaceCreationError] = useState('')
  const activeView = projectId ? 'projects' : location.pathname.startsWith('/settings') ? 'settings' : routeViews[location.pathname] ?? 'dashboard'
  const [workspaceSearch, setWorkspaceSearch] = useState('')
  const [timerRunning, setTimerRunning] = useState(false)
  const [timerSeconds, setTimerSeconds] = useState(0)
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null)
  const [workspacePositions, setWorkspacePositions] = useState<Record<number, WorkspacePosition>>({})
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const profileMenuRef = useRef<HTMLDivElement>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authError, setAuthError] = useState('')
  const [projectWorkspaceId, setProjectWorkspaceId] = useState<number | null>(null)
  const position = workspacePositions[projectWorkspaceId ?? 0]
  const [hasProjectManagers, setHasProjectManagers] = useState<boolean | null>(null)
  const sidebarItems = getSidebarItems(position?.role, hasProjectManagers === true)
  const [statisticsProjects, setStatisticsProjects] = useState<{ id: string; name: string }[]>([])

  useEffect(() => {
    const token = localStorage.getItem('access_token')
    if (!token) {
      navigate('/login', { replace: true })
      return
    }
    const authToken = token
    const controller = new AbortController()
    async function loadSession() {
      try {
        const user = await getCurrentUser(authToken, controller.signal)
        if (controller.signal.aborted) return
        const memberships = await getMyWorkspaces(authToken, controller.signal)
        if (controller.signal.aborted) return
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
        setWorkspacePositions(Object.fromEntries(memberships.map(({ workspace, role, qualification }) => [workspace.id, { role, qualification }])))
        setWorkspaces(actualWorkspaces)
        if (actualWorkspaces.length) {
          const selected = actualWorkspaces.find((workspace) => workspace.id === locationState?.workspaceId)
            ?? actualWorkspaces.find((workspace) => workspace.name === onboardingWorkspace)
            ?? actualWorkspaces.find((workspace) => workspace.name === workspaceName)
            ?? actualWorkspaces[0]
          setWorkspaceName(selected.name)
          setProjectWorkspaceId(selected.id)
        } else {
          setWorkspaceName('')
          setProjectWorkspaceId(null)
        }
      } catch (requestError) {
        if (controller.signal.aborted) return
        if (requestError instanceof ApiError && requestError.status === 401) {
          localStorage.removeItem('access_token')
          navigate('/login', { replace: true })
          return
        }
        setAuthError(requestError instanceof Error ? requestError.message : 'Could not verify your session.')
      } finally {
        if (!controller.signal.aborted) setAuthLoading(false)
      }
    }
    void loadSession()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!currentUser) return
    localStorage.setItem('ochiva_workspaces', JSON.stringify(workspaces))
    localStorage.setItem('ochiva_active_workspace', workspaceName)
  }, [currentUser, workspaces, workspaceName])

  useEffect(() => {
    const token = localStorage.getItem('access_token')
    const workspaceId = projectWorkspaceId
    if (!token || !workspaceId) {
      setStatisticsProjects([])
      setHasProjectManagers(null)
      return
    }
    const controller = new AbortController()
    const apiBase = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'
    fetch(`${apiBase}/api/projects?workspace_id=${workspaceId}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error('Could not load workspace projects')
      return response.json() as Promise<{ id: number; name: string }[]>
    }).then((projects) => setStatisticsProjects(projects.map((project) => ({ id: String(project.id), name: project.name }))))
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) setStatisticsProjects([])
      })
    return () => controller.abort()
  }, [projectWorkspaceId])

  useEffect(() => {
    const token = localStorage.getItem('access_token')
    const workspaceId = projectWorkspaceId
    if (!token || !workspaceId || position?.role !== 'Admin') {
      setHasProjectManagers(null)
      return
    }
    const controller = new AbortController()
    setHasProjectManagers(null)
    getWorkspaceMembers(workspaceId, token, controller.signal)
      .then((members) => setHasProjectManagers(members.some((member) => member.role === 'PM')))
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) setHasProjectManagers(false)
      })
    return () => controller.abort()
  }, [position?.role, projectWorkspaceId])

  useEffect(() => {
    if (activeView === 'pm-work' && position?.role === 'Admin' && hasProjectManagers === false) {
      navigate('/my-work', { replace: true })
    }
  }, [activeView, hasProjectManagers, navigate, position?.role])

  useEffect(() => {
    if (currentUser) localStorage.setItem(`ochiva_work_timer_${currentUser.id}`, JSON.stringify({ seconds: timerSeconds, running: timerRunning }))
  }, [currentUser, timerRunning, timerSeconds])

  useEffect(() => {
    if (!profileMenuOpen) return
    function closeOnOutsidePointer(event: PointerEvent) {
      if (event.target instanceof Node && !profileMenuRef.current?.contains(event.target)) setProfileMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer)
  }, [profileMenuOpen])

  useEffect(() => {
    if (!timerRunning) return
    const intervalId = window.setInterval(() => setTimerSeconds((seconds) => seconds + 1), 1000)
    return () => window.clearInterval(intervalId)
  }, [timerRunning])

  async function addWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = newWorkspaceName.trim()
    if (!name) return
    const token = localStorage.getItem('access_token')
    if (!token) {
      navigate('/login', { replace: true })
      return
    }
    try {
      setWorkspaceCreationError('')
      const membership = await createWorkspace(name, token)
      const workspace = { id: membership.workspace.id, name: membership.workspace.name }
      setWorkspaces((current) => [...current, workspace])
      setWorkspacePositions((current) => ({ ...current, [workspace.id]: membership }))
      setWorkspaceName(workspace.name)
      setProjectWorkspaceId(workspace.id)
      setNewWorkspaceName('')
      setCreatingWorkspace(false)
      setWorkspaceMenuOpen(false)
    } catch (requestError) {
      setWorkspaceCreationError(requestError instanceof Error ? requestError.message : 'Could not create workspace.')
    }
  }

  function logOut() {
    localStorage.removeItem('access_token')
    localStorage.removeItem('ochiva_active_workspace')
    localStorage.removeItem('ochiva_workspaces')
    setCurrentUser(null)
    setWorkspacePositions({})
    setWorkspaces([])
    setWorkspaceName('')
    setProjectWorkspaceId(null)
    setHasProjectManagers(null)
    setStatisticsProjects([])
    setTimerRunning(false)
    setTimerSeconds(0)
    setProfileMenuOpen(false)
    navigate('/login', { replace: true })
  }

  function updateCurrentUser(user: ApiUser) {
    setCurrentUser(user)
  }

  function updateWorkspace(workspace: ApiWorkspaceSettings) {
    setWorkspaces((current) => current.map((item) => item.id === workspace.id ? { id: workspace.id, name: workspace.name } : item))
    if (projectWorkspaceId === workspace.id) {
      setWorkspaceName(workspace.name)
    }
  }

  function navigateToView(view: View) {
    const destination = view === 'dashboard' ? '/dashboard' : `/${view}`
    if (location.pathname !== destination) navigate(destination)
  }

  const formattedTime = [Math.floor(timerSeconds / 3600), Math.floor((timerSeconds % 3600) / 60), timerSeconds % 60]
    .map((value) => String(value).padStart(2, '0'))
    .join(':')

  if (authLoading) {
    return <main className="admin-shell" role="status">Checking your session…</main>
  }

  if (authError) {
    return (
      <main className="admin-shell" role="alert">
        <p>{authError}</p>
        <Link to="/login">Return to Login</Link>
      </main>
    )
  }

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
              {workspaces.map((workspace) => (
                <button
                  className={`workspace-menu-item${workspace.name === workspaceName ? ' is-current' : ''}`}
                  key={workspace.id}
                  type="button"
                  onClick={() => {
                    setWorkspaceName(workspace.name)
                    setProjectWorkspaceId(workspace.id)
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
                  {workspaceCreationError && <span className="workspace-create-error" role="alert">{workspaceCreationError}</span>}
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

            <div ref={profileMenuRef} className="sidebar-profile" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setProfileMenuOpen(false) }} onKeyDown={(event) => { if (event.key === 'Escape') setProfileMenuOpen(false) }}>
              {currentUser
                ? <UserAvatar key={`${currentUser.id}:${currentUser.updated_at}`} className="profile-avatar" avatarUrl={currentUser.avatar_url} cacheKey={`${currentUser.id}:${currentUser.updated_at}`} initials={getUserInitials(currentUser)} alt={`${getUserDisplayName(currentUser)} profile photo`} />
                : <div className="profile-avatar">—</div>}
              <div className="profile-copy">
                <strong>{currentUser ? getUserDisplayName(currentUser) : 'Account'}</strong>
                <span>{position ? workspacePositionLabel(position) : 'Workspace member'}</span>
              </div>
              <button className="icon-button profile-menu-button" type="button" aria-label="Profile options" aria-haspopup="menu" aria-expanded={profileMenuOpen} onClick={() => setProfileMenuOpen((open) => !open)}><Icon name="more" /></button>
              {profileMenuOpen && <div className="profile-account-menu" role="menu">
                <button type="button" role="menuitem" onClick={logOut}>Switch Account</button>
                <button type="button" role="menuitem" onClick={logOut}>Log Out</button>
              </div>}
            </div>
        </aside>

        <section className="admin-content">
          {activeView === 'dashboard' ? (
            <DashboardOverview
              workspaceName={workspaceName}
              workspaceId={projectWorkspaceId}
              adminWorkspaceId={position?.role === 'Admin' ? projectWorkspaceId : null}
              onOpenCalendar={(event) => {
                navigate('/calendar', { state: { calendarEvent: { id: event.id, date: event.date, workspaceId: projectWorkspaceId } } })
              }}
            />
          ) : activeView === 'projects' ? (
            projectWorkspaceId ? <ProjectsBackendView key={`${projectWorkspaceId}:${location.pathname}`} workspaceId={projectWorkspaceId} workspaceName={workspaceName} /> : (
              <section className="panel project-empty-state"><h1>Workspace unavailable</h1><p>Sign in and select a workspace to load its projects.</p></section>
            )
          ) : activeView === 'my-work' && (position?.role === 'PM' || position?.role === 'Admin') ? (
            <WorkPage workspaceId={projectWorkspaceId} workspaceName={workspaceName} role={position.role} ownerId={currentUser?.id} ownerName={currentUser ? getUserDisplayName(currentUser) : undefined} ownerAvatarUrl={currentUser?.avatar_url} />
          ) : activeView === 'pm-work' && position?.role === 'Admin' && hasProjectManagers === true ? (
            <PMWorkPage workspaceId={projectWorkspaceId} workspaceName={workspaceName} />
          ) : activeView === 'users' ? (
            <UsersPage
              key={projectWorkspaceId}
              workspaceName={workspaceName}
              workspaceId={projectWorkspaceId}
              currentUserId={currentUser?.id ?? null}
              onCurrentUserRoleChanged={(workspaceId, nextPosition) => setWorkspacePositions((current) => ({ ...current, [workspaceId]: nextPosition }))}
            />
          ) : activeView === 'settings' && currentUser ? (
            <SettingsPage
              workspaceName={workspaceName}
              workspaceId={projectWorkspaceId ?? undefined}
              currentUser={currentUser}
              onUserUpdated={updateCurrentUser}
              onWorkspaceUpdated={updateWorkspace}
            />
          ) : activeView === 'reports' ? (
            <StatisticsPage workspaceName={workspaceName} projects={statisticsProjects} />
          ) : activeView === 'calendar' ? (
            <CalendarPage
              key={projectWorkspaceId}
              workspaceId={projectWorkspaceId}
              workspaceName={workspaceName}
              initialEvent={locationState?.calendarEvent?.workspaceId === projectWorkspaceId ? locationState?.calendarEvent : undefined}
            />
          ) : (
            <WorkspaceSection view={activeView} workspaceName={workspaceName} />
          )}
        </section>
      </div>
    </main>
  )
}

type DashboardCalendarProps = { workspaceId: number | null; onOpenCalendar: (event: CalendarEvent) => void }

function DashboardOverview({ workspaceName, workspaceId, adminWorkspaceId, onOpenCalendar }: DashboardCalendarProps & { workspaceName: string; adminWorkspaceId: number | null }) {
  return (
    <div className="dashboard-overview">
      <div className="content-heading">
        <div>
          <span className="eyebrow">{adminWorkspaceId !== null ? 'ADMIN OVERVIEW' : 'WORKSPACE OVERVIEW'}</span>
          <h1>{workspaceName}</h1>
          <p>Here’s what’s happening across your workspace.</p>
        </div>
      </div>

      <div className="overview-grid">
        <FutureDashboardCard title="Activity" label="TEAM PULSE" description="Team activity and active member insights will appear here." icon="dashboard" />
        <FutureDashboardCard title="Work time" label="TEAM EFFORT" description="Tracked hours and workload reports will appear here." icon="clock" />
        {adminWorkspaceId !== null && <ManageMembersCard key={adminWorkspaceId} workspaceId={adminWorkspaceId} />}
        <CalendarPreview key={workspaceId} workspaceId={workspaceId} onOpenCalendar={onOpenCalendar} />
      </div>
    </div>
  )
}

function CalendarPreview({ workspaceId, onOpenCalendar }: DashboardCalendarProps) {
  const today = new Date()
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 29)
  const { events, loading, error, retry } = useCalendarEvents(workspaceId, getDateKey(today), getDateKey(end))
  const upcoming = events.filter((event) => !event.completed && !event.archived).slice(0, 3)

  return (
    <section className="panel dashboard-summary-card dashboard-calendar-preview" aria-labelledby="dashboard-calendar-title">
      <header className="dashboard-summary-heading">
        <span className="panel-kicker">UPCOMING</span>
        <h2 id="dashboard-calendar-title">Calendar</h2>
      </header>
      {loading && <p className="dashboard-summary-status" role="status">Loading deadlines…</p>}
      {error && <div className="calendar-detail-actions"><p className="dashboard-summary-status" role="alert">{error}</p><button className="button button-outline button-small" type="button" onClick={retry}>Try again</button></div>}
      {!loading && !error && !upcoming.length && (
        <p className="dashboard-summary-status">{workspaceId === null ? 'Select a workspace to see deadlines.' : 'No upcoming deadlines in the next 30 days.'}</p>
      )}
      {upcoming.length > 0 && <div className="dashboard-calendar-events">
        {upcoming.map((event) => {
          const eventClass = getCalendarEventClass(event)
          return (
            <button className="dashboard-calendar-event" type="button" key={event.id} onClick={() => onOpenCalendar(event)}>
              <time className={`dashboard-calendar-event-date ${eventClass}`} dateTime={event.date}>
                {formatCalendarDate(event.date, { day: 'numeric', month: 'short' })}
              </time>
              <span className="dashboard-calendar-event-copy">
                <strong>{event.title}</strong>
                <small>{event.type === 'task' ? event.project_name : 'Project deadline'}</small>
              </span>
              <span className={`dashboard-calendar-event-dot ${eventClass}`} aria-hidden="true" />
            </button>
          )
        })}
      </div>}
      <div className="dashboard-summary-actions">
        <Link to="/calendar">View Calendar <Icon name="arrow" /></Link>
      </div>
    </section>
  )
}

type MemberSummary = {
  workspace?: ApiWorkspaceSettings
  activity?: ApiWorkspaceStats
  members?: ApiWorkspaceMember[]
}

const teamAvatarLimit = 5

function ManageMembersCard({ workspaceId }: { workspaceId: number }) {
  const [summary, setSummary] = useState<MemberSummary | null>(null)

  useEffect(() => {
    const token = localStorage.getItem('access_token')
    if (!token) return

    const controller = new AbortController()
    const { signal } = controller
    void Promise.allSettled([
      getWorkspaceSettings(workspaceId, token, signal),
      getWorkspaceStats(workspaceId, token, signal),
      getWorkspaceMembers(workspaceId, token, signal),
    ]).then(([workspace, activity, members]) => {
      if (signal.aborted) return
      setSummary({
        workspace: workspace.status === 'fulfilled' ? workspace.value : undefined,
        activity: activity.status === 'fulfilled' ? activity.value : undefined,
        members: members.status === 'fulfilled' ? members.value : undefined,
      })
    })
    return () => controller.abort()
  }, [workspaceId])

  const { workspace, activity, members } = summary ?? {}
  if (workspace && workspace.current_user_role !== 'Admin') return null
  const memberCount = activity?.member_count ?? workspace?.member_count ?? members?.length
  const extraMembers = Math.max(0, (members?.length ?? 0) - teamAvatarLimit)

  return (
    <section className="panel dashboard-summary-card dashboard-members-card" aria-labelledby="dashboard-members-title" aria-busy={!summary}>
      <header className="dashboard-summary-heading">
        <span className="panel-kicker">PEOPLE &amp; ACCESS</span>
        <h2 id="dashboard-members-title">Manage members</h2>
      </header>

      <dl className="dashboard-members-stats">
        <div><dt>Total members</dt><dd>{memberCount ?? '—'}</dd></div>
        <div>
          <dt>{activity ? `Signed in · ${activity.recently_active_days} days` : 'Recently active'}</dt>
          <dd>{activity?.recently_active_count ?? '—'}</dd>
        </div>
        <div><dt>Pending invitations</dt><dd>{workspace?.pending_invitation_count ?? '—'}</dd></div>
      </dl>

      {members && members.length > 0 && (
        <ul className="dashboard-member-avatars" aria-label="Workspace member preview">
          {members.slice(0, teamAvatarLimit).map((member) => {
            const name = getMemberDisplayName(member)
            return (
              <li key={member.id} title={name}>
                <UserAvatar
                  className="dashboard-member-avatar"
                  avatarUrl={member.avatar_url}
                  cacheKey={`${member.user_id}:${member.updated_at}`}
                  initials={getMemberInitials(name)}
                  alt={name}
                />
              </li>
            )
          })}
          {extraMembers > 0 && <li className="dashboard-member-avatar dashboard-member-overflow" aria-label={`${extraMembers} more members`}>+{extraMembers}</li>}
        </ul>
      )}
      {summary && (!workspace || !activity || !members) && <p className="dashboard-summary-status" role="status">Some team details are unavailable.</p>}

      <div className="dashboard-summary-actions">
        <Link to="/users">Manage Users <Icon name="arrow" /></Link>
        <Link to="/users?tab=invitations">View Invitations <Icon name="arrow" /></Link>
      </div>
    </section>
  )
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

function WorkspaceSection({ view, workspaceName }: { view: View; workspaceName: string }) {
  if (view === 'dashboard' || view === 'users') return null
  const content: Record<Exclude<View, 'dashboard' | 'users'>, { title: string; description: string; icon: IconName }> = {
    projects: { title: 'Projects', description: 'Projects in your workspace will show up here.', icon: 'projects' },
    'my-work': { title: 'My Work', description: 'Your project and personal work will show up here.', icon: 'reports' },
    'pm-work': { title: 'PM Work', description: 'Workspace administration for Project Managers.', icon: 'reports' },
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

type IconName = 'dashboard' | 'projects' | 'users' | 'reports' | 'settings' | 'notifications' | 'chat' | 'calendar' | 'search' | 'clock' | 'play' | 'pause' | 'chevrons' | 'chevron' | 'check' | 'plus' | 'bell' | 'arrow' | 'filter' | 'more' | 'close'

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
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
  }
  return <svg {...common}>{paths[name]}</svg>
}
