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
import DashboardCalendarPreview from '../features/calendar/DashboardCalendarPreview'
import DashboardSummaryCard, { DashboardSummaryStats } from '../components/DashboardSummaryCard'
import ProjectsBackendView from './ProjectsBackendView'
import MyWorkPage from './MyWorkPage'
import PMWorkPage from '../features/work/PMWorkPage'
import EmployeeOverview from './EmployeeOverview'
import WorkspaceSearch from '../components/WorkspaceSearch'
import WorkspacePageHeading from '../components/WorkspacePageHeading'
import { api } from '../api/client'
import TestingHub, { type TestingContext } from '../features/testing/TestingHub'

type View = 'dashboard' | 'my-work' | 'pm-work' | 'testing-hub' | 'projects' | 'users' | 'reports' | 'settings' | 'notifications' | 'chat' | 'calendar'
type Workspace = { id: number; name: string }
type WorkspaceState = {
  workspaceName?: string
  workspaceId?: number
  calendarEvent?: { id: string; date: string; workspaceId: number | null }
}
type CurrentUser = ApiUser

const sidebarItems: { id: View; label: string; icon: IconName }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'my-work', label: 'My Work', icon: 'work' },
  { id: 'pm-work', label: 'PM Work', icon: 'clipboard-list' },
  { id: 'testing-hub', label: 'Testing Hub', icon: 'clipboard-list' },
  { id: 'projects', label: 'Projects', icon: 'projects' },
  { id: 'users', label: 'Users', icon: 'users' },
  { id: 'reports', label: 'Reports', icon: 'reports' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
]

const routeViews: Record<string, View> = {
  '/dashboard': 'dashboard',
  '/my-work': 'my-work',
  '/pm-work': 'pm-work',
  '/testing-hub': 'testing-hub',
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
  const workspaceMenuRef = useRef<HTMLDivElement>(null)
  const [creatingWorkspace, setCreatingWorkspace] = useState(false)
  const [newWorkspaceName, setNewWorkspaceName] = useState('')
  const [workspaceCreationError, setWorkspaceCreationError] = useState('')
  const activeView = projectId ? 'projects' : location.pathname.startsWith('/settings') ? 'settings' : routeViews[location.pathname] ?? 'dashboard'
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
  const canManageWorkspace = position?.role === 'Admin'
  const usesPersonalOverview = position?.role === 'Employee' || position?.role === 'Tester'
  const canSeeUsers = canManageWorkspace || position?.role === 'PM'
  const [testingAccess, setTestingAccess] = useState<{ workspaceId: number; context?: TestingContext; error?: string }>()
  const selectedTestingAccess = testingAccess && testingAccess.workspaceId === projectWorkspaceId ? testingAccess : undefined
  const canSeeTesting = selectedTestingAccess?.context?.can_use_testing_hub ?? position?.role === 'Tester'
  const [statisticsProjects, setStatisticsProjects] = useState<{ id: string; name: string }[]>([])

  useEffect(() => {
    if (!currentUser || !projectWorkspaceId) return
    const workspaceId = projectWorkspaceId
    const controller = new AbortController()
    api<TestingContext>(`/me/testing-context?workspace_id=${workspaceId}`, { signal: controller.signal })
      .then((context) => {
        if (!controller.signal.aborted) setTestingAccess({ workspaceId, context })
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setTestingAccess({ workspaceId, error: error instanceof Error ? error.message : 'Could not load Testing Hub.' })
      })
    return () => controller.abort()
  }, [currentUser, projectWorkspaceId, location.pathname])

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
            ?? actualWorkspaces.find((workspace) => workspace.id === Number(localStorage.getItem(`ochiva_active_workspace_id_${user.id}`)))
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
    if (projectWorkspaceId) localStorage.setItem(`ochiva_active_workspace_id_${currentUser.id}`, String(projectWorkspaceId))
  }, [currentUser, workspaces, workspaceName, projectWorkspaceId])

  useEffect(() => {
    const token = localStorage.getItem('access_token')
    const workspaceId = projectWorkspaceId
    if (!token || !workspaceId) {
      setStatisticsProjects([])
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
    if (currentUser) localStorage.setItem(`ochiva_work_timer_${currentUser.id}`, JSON.stringify({ seconds: timerSeconds, running: timerRunning }))
  }, [currentUser, timerRunning, timerSeconds])

  useEffect(() => {
    if (!workspaceMenuOpen) return
    function closeOnOutsidePointer(event: PointerEvent) {
      if (event.target instanceof Node && !workspaceMenuRef.current?.contains(event.target)) setWorkspaceMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer, true)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer, true)
  }, [workspaceMenuOpen])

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

  useEffect(() => {
    if (!authLoading && activeView === 'users' && !canSeeUsers) navigate('/dashboard', { replace: true })
  }, [activeView, authLoading, canSeeUsers, navigate])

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

        <div ref={workspaceMenuRef} className="workspace-picker-wrap">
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
                  className={`workspace-menu-item${workspace.id === projectWorkspaceId ? ' is-current' : ''}`}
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
                  {workspace.id === projectWorkspaceId && <Icon name="check" />}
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

        <WorkspaceSearch key={projectWorkspaceId} workspaceId={projectWorkspaceId} icon={<Icon name="search" />} />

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
            {sidebarItems.filter(({ id }) => (id !== 'my-work' || position) && (id !== 'pm-work' || canManageWorkspace) && (id !== 'testing-hub' || canSeeTesting) && (id !== 'users' || canSeeUsers)).map((item) => (
              <button
                className={`sidebar-link${activeView === item.id ? ' is-active' : ''}`}
                key={item.id}
                type="button"
                aria-label={item.label}
                title={item.label}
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
            usesPersonalOverview && projectWorkspaceId && currentUser
              ? <EmployeeOverview key={`dashboard:${projectWorkspaceId}`} workspaceId={projectWorkspaceId} mode="dashboard" />
              : <DashboardOverview
              workspaceName={workspaceName}
              workspaceId={projectWorkspaceId}
              adminWorkspaceId={position?.role === 'Admin' ? projectWorkspaceId : null}
            />
          ) : activeView === 'my-work' ? (
            projectWorkspaceId && currentUser && position ? <MyWorkPage
              key={projectWorkspaceId} workspaceId={projectWorkspaceId}
              role={position.role} user={currentUser}
            />
              : <section className="panel project-empty-state"><h1>Workspace unavailable</h1></section>
          ) : activeView === 'pm-work' ? (
            canManageWorkspace && projectWorkspaceId
              ? <PMWorkPage key={projectWorkspaceId} workspaceId={projectWorkspaceId} workspaceName={workspaceName} />
              : <section className="panel project-empty-state"><h1>PM Work</h1><p>Workspace Admin access is required.</p></section>
          ) : activeView === 'testing-hub' ? (
            projectWorkspaceId && currentUser && selectedTestingAccess?.context?.can_use_testing_hub
              ? <TestingHub key={projectWorkspaceId} workspaceId={projectWorkspaceId} workspaceName={workspaceName}
                userId={currentUser.id} projects={selectedTestingAccess.context.projects} />
              : <section className="panel project-empty-state"><h1>Testing Hub</h1><p role="status">{selectedTestingAccess?.error ?? (selectedTestingAccess ? 'Tester access is required in this workspace.' : 'Loading Testing Hub…')}</p></section>
          ) : activeView === 'projects' ? (
            projectWorkspaceId ? <ProjectsBackendView key={`${projectWorkspaceId}:${location.pathname}`} workspaceId={projectWorkspaceId} workspaceName={workspaceName} workspaceRole={position?.role} /> : (
              <section className="panel project-empty-state"><h1>Workspace unavailable</h1><p>Sign in and select a workspace to load its projects.</p></section>
            )
          ) : activeView === 'users' && canSeeUsers ? (
            <UsersPage
              key={projectWorkspaceId}
              workspaceName={workspaceName}
              workspaceId={projectWorkspaceId}
              currentUserId={currentUser?.id ?? null}
              onCurrentUserRoleChanged={(workspaceId, nextPosition) => setWorkspacePositions((current) => ({ ...current, [workspaceId]: nextPosition }))}
            />
          ) : activeView === 'settings' && currentUser ? (
            <SettingsPage
              canManageWorkspace={canManageWorkspace}
              personalView={usesPersonalOverview}
              workspaceName={workspaceName}
              workspaceId={projectWorkspaceId ?? undefined}
              currentUser={currentUser}
              onUserUpdated={updateCurrentUser}
              onWorkspaceUpdated={updateWorkspace}
            />
          ) : activeView === 'reports' ? (
            usesPersonalOverview && projectWorkspaceId && currentUser
              ? <EmployeeOverview key={`reports:${projectWorkspaceId}`} workspaceId={projectWorkspaceId} mode="reports" />
              : <StatisticsPage workspaceName={workspaceName} projects={statisticsProjects} />
          ) : activeView === 'calendar' ? (
            <CalendarPage
              key={projectWorkspaceId}
              workspaceId={projectWorkspaceId}
              workspaceName={workspaceName}
              personalView={usesPersonalOverview}
              initialEvent={locationState?.calendarEvent?.workspaceId === projectWorkspaceId ? locationState?.calendarEvent : undefined}
            />
          ) : (
            <WorkspaceSection view={activeView} workspaceName={workspaceName} personalView={usesPersonalOverview} />
          )}
        </section>
      </div>
    </main>
  )
}

function DashboardOverview({ workspaceName, workspaceId, adminWorkspaceId }: {
  workspaceName: string
  workspaceId: number | null
  adminWorkspaceId: number | null
}) {
  return (
    <div className="dashboard-overview">
      <WorkspacePageHeading
        label={adminWorkspaceId !== null ? 'Admin overview' : 'Workspace overview'}
        title={workspaceName}
        description="Here’s what’s happening across your workspace."
      />

      <div className="overview-grid">
        <FutureDashboardCard title="Activity" label="Team pulse" description="Team activity and active member insights will appear here." icon="dashboard" />
        <FutureDashboardCard title="Work time" label="Team effort" description="Tracked hours and workload reports will appear here." icon="clock" />
        {adminWorkspaceId !== null && <ManageMembersCard key={adminWorkspaceId} workspaceId={adminWorkspaceId} />}
        <DashboardCalendarPreview key={workspaceId} workspaceId={workspaceId} />
      </div>
    </div>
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
    <DashboardSummaryCard
      label="People & access"
      title="Manage members"
      className="dashboard-members-card"
      actions={[
        { to: '/users', label: 'Manage Users' },
        { to: '/users?tab=invitations', label: 'View Invitations' },
      ]}
      busy={!summary}
    >
      <DashboardSummaryStats metrics={[
        ['Total members', memberCount ?? '—'],
        [activity ? `Signed in · ${activity.recently_active_days} days` : 'Recently active', activity?.recently_active_count ?? '—'],
        ['Pending invitations', workspace?.pending_invitation_count ?? '—'],
      ]} />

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
    </DashboardSummaryCard>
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

function WorkspaceSection({ view, workspaceName, personalView }: { view: View; workspaceName: string; personalView: boolean }) {
  if (view === 'dashboard' || view === 'users' || view === 'my-work' || view === 'pm-work' || view === 'testing-hub') return null
  const content: Record<Exclude<View, 'dashboard' | 'users' | 'my-work' | 'pm-work' | 'testing-hub'>, { title: string; description: string; icon: IconName; label?: string }> = {
    projects: { title: 'Projects', description: 'Projects in your workspace will show up here.', icon: 'projects' },
    reports: { title: 'Reports', description: 'Workspace activity and time reports will show up here.', icon: 'reports' },
    settings: { title: 'Workspace settings', description: 'Manage workspace preferences and member access.', icon: 'settings' },
    notifications: { title: 'Notifications', label: 'Workspace updates', description: 'You’re all caught up. New workspace updates will appear here.', icon: 'bell' },
    chat: { title: 'Workspace chat', label: 'Team conversations', description: 'Your workspace conversations will show up here.', icon: 'chat' },
    calendar: { title: 'Workspace calendar', description: 'Upcoming workspace events will show up here.', icon: 'calendar' },
  }
  const { title, description, icon, label = workspaceName } = content[view]
  return (
    <>
      <WorkspacePageHeading label={personalView ? label : workspaceName} title={title} />
      <div className="workspace-placeholder">
        <div className="placeholder-icon"><Icon name={icon} /></div>
        <p>{description}</p>
      </div>
    </>
  )
}

type IconName = 'dashboard' | 'work' | 'clipboard-list' | 'projects' | 'users' | 'reports' | 'settings' | 'notifications' | 'chat' | 'calendar' | 'search' | 'clock' | 'play' | 'pause' | 'chevrons' | 'chevron' | 'check' | 'plus' | 'bell' | 'filter' | 'more' | 'close'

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
    work: <><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M8 6V4h8v2M3 12h18" /></>,
    'clipboard-list': <>
      <rect x="8" y="3" width="8" height="4" rx="1" />
      <path d="M8 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-1M9 11h6m-6 5h6" />
    </>,
    search: <><circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.5 15.5 4.2 4.2" /></>,
    clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.2 2" /></>,
    play: <path d="m8 5 11 7-11 7z" />,
    pause: <><path d="M8 5h3v14H8zM15 5h3v14h-3z" /></>,
    chevrons: <><path d="m8 9 4-4 4 4M8 15l4 4 4-4" /></>,
    chevron: <path d="m8 10 4 4 4-4" />,
    check: <path d="m5 12 4 4L19 6" />,
    plus: <path d="M12 5v14M5 12h14" />,
    bell: <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
    filter: <><path d="M4 6h16M7 12h10m-7 6h4" /></>,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
  }
  return <svg {...common}>{paths[name]}</svg>
}
