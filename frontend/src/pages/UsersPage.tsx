import { type FormEvent, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { ApiError, getCurrentUser, getMyWorkspaces } from '../api/users'

type WorkspaceMember = {
  id: number
  username: string
  email: string
  role: string
  joinedAt?: string
}

type Props = { workspaceName: string }
type SortOrder = 'asc' | 'desc'
type UsersTab = 'members' | 'invitations'
type DetailsType = 'activity' | 'time'

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return parts.length > 1
    ? `${parts[0][0]}${parts.at(-1)?.[0]}`.toLocaleUpperCase()
    : name.slice(0, 2).toLocaleUpperCase()
}

function formatMembershipDate(value?: string) {
  if (!value) return 'Not provided'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Not provided' : date.toLocaleDateString()
}

export default function UsersPage({ workspaceName }: Props) {
  const navigate = useNavigate()
  const [authenticated] = useState(() => Boolean(localStorage.getItem('access_token')))
  const [members, setMembers] = useState<WorkspaceMember[]>([])
  const [selectedMember, setSelectedMember] = useState<WorkspaceMember | null>(null)
  const [workspaceRole, setWorkspaceRole] = useState('')
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<'All' | 'Admin' | 'Member'>('All')
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [workspaceMissing, setWorkspaceMissing] = useState(false)
  const [retryKey, setRetryKey] = useState(0)
  const [activeTab, setActiveTab] = useState<UsersTab>('members')
  const [detailsType, setDetailsType] = useState<DetailsType | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteFeedback, setInviteFeedback] = useState('')

  useEffect(() => {
    setQuery('')
    setRoleFilter('All')
    setSelectedMember(null)
    setActiveTab('members')
    setWorkspaceRole('')
  }, [workspaceName])

  useEffect(() => {
    const token = localStorage.getItem('access_token')
    if (!token) {
      navigate('/login', { replace: true })
      return
    }

    const controller = new AbortController()
    setLoading(true)
    setError('')
    setWorkspaceMissing(false)
    setMembers([])

    Promise.all([
      getCurrentUser(token, controller.signal),
      getMyWorkspaces(token, controller.signal),
    ]).then(([user, memberships]) => {
      const membership = memberships.find((item) => item.workspace.name === workspaceName)
      if (!membership) {
        setWorkspaceMissing(true)
        return
      }
      setMembers([{
        id: user.id,
        username: user.username,
        email: user.email,
        role: membership.role,
      }])
      setWorkspaceRole(membership.role)
    }).catch((requestError: unknown) => {
      if (controller.signal.aborted) return
      if (requestError instanceof ApiError && requestError.status === 401) {
        localStorage.removeItem('access_token')
        navigate('/login', { replace: true })
        return
      }
      setError(requestError instanceof Error ? requestError.message : 'Could not load workspace members.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })

    return () => controller.abort()
  }, [navigate, retryKey, workspaceName])

  const visibleMembers = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    return members.filter((member) => {
      const matchesQuery = `${member.username} ${member.email}`.toLocaleLowerCase().includes(normalizedQuery)
      return matchesQuery && (roleFilter === 'All' || member.role === roleFilter)
    }).sort((first, second) => {
      const comparison = first.username.localeCompare(second.username, undefined, { sensitivity: 'base' })
      return sortOrder === 'asc' ? comparison : -comparison
    })
  }, [members, query, roleFilter, sortOrder])

  if (!authenticated) return null

  function retry() {
    setRetryKey((key) => key + 1)
  }

  function handleInviteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setInviteFeedback('Invitation service is not available. No invitation was sent.')
  }

  return (
    <div className="users-page">
      <header className="users-heading">
        <span className="eyebrow">{workspaceName}</span>
        <h1>Users</h1>
        <p>Manage and explore members of your workspace.</p>
      </header>

      <div className="users-insights">
        <section className="panel users-insight-card">
          <div className="users-insight-heading"><h2>Activity</h2><button type="button" className="users-details-link" onClick={() => setDetailsType('activity')}>View Details <span aria-hidden="true">→</span></button></div>
          <h3>Active users</h3>
          <div className="users-activity-unavailable"><strong>— / —</strong><span>Activity tracking is not available</span></div>
          <div className="users-active-track" aria-hidden="true"><span /></div>
          <div className="users-role-counts"><span>Workspace Admins <strong>—</strong></span><span>Workspace Members <strong>—</strong></span></div>
        </section>
        <section className="panel users-insight-card users-activity-card">
          <div className="users-insight-heading"><h2>Time Spent</h2><button type="button" className="users-details-link" onClick={() => setDetailsType('time')}>View Details <span aria-hidden="true">→</span></button></div>
          <div className="users-time-controls"><label htmlFor="users-time-period">Period</label><select id="users-time-period" disabled value="week"><option value="week">This Week</option></select></div>
          <div className="users-no-activity"><span className="users-time-icon" aria-hidden="true">◷</span><p>Time tracking summaries are not available from the current API.</p></div>
        </section>
      </div>

      <div className="users-api-notice" role="status">The current API returns your own Workspace membership only. Member lists, activity, time tracking, and invitation endpoints are not available yet. This page will not invent or locally persist those records.</div>

      <section className="panel users-table-panel" aria-label={`Members of ${workspaceName}`}>
        <div className="users-management-heading"><div><span className="eyebrow">WORKSPACE</span><h2>Manage Users</h2></div></div>
        <div className="users-tabs" role="group" aria-label="Workspace users and invitations"><button type="button" aria-pressed={activeTab === 'members'} className={activeTab === 'members' ? 'is-active' : ''} onClick={() => setActiveTab('members')}>Members</button><button type="button" aria-pressed={activeTab === 'invitations'} className={activeTab === 'invitations' ? 'is-active' : ''} onClick={() => setActiveTab('invitations')}>Pending Invitations</button></div>
        {activeTab === 'members' ? <>
        <div className="users-toolbar">
          <label className="project-search users-search">
            <span className="visually-hidden">Search workspace members</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.5 15.5 4.2 4.2" /></svg>
            <input aria-label="Search members by name or email" placeholder="Search name or email..." value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
          </label>
          <div className="users-filters">
            <label><span className="visually-hidden">Filter by Workspace role</span><select value={roleFilter} onChange={(event) => setRoleFilter(event.currentTarget.value as typeof roleFilter)}><option value="All">All Members</option><option value="Admin">Admin</option><option value="Member">Member</option></select></label>
            <label><span className="visually-hidden">Sort members by name</span><select value={sortOrder} onChange={(event) => setSortOrder(event.currentTarget.value as SortOrder)}><option value="asc">Name A–Z</option><option value="desc">Name Z–A</option></select></label>
          </div>
          {workspaceRole === 'Admin' && <button className="button button-primary users-add-button" type="button" onClick={() => setInviteOpen(true)}><span aria-hidden="true">＋</span>Add User</button>}
        </div>

        {loading ? (
          <div className="users-loading" aria-label="Loading Workspace members" aria-busy="true"><span /><span /><span /></div>
        ) : error ? (
          <div className="users-state users-error" role="alert"><h2>Could not load members</h2><p>{error}</p><button className="button button-outline" type="button" onClick={retry}>Try again</button></div>
        ) : workspaceMissing ? (
          <div className="users-state"><h2>Workspace not available</h2><p>You are not a member of the selected Workspace, or it is no longer available.</p></div>
        ) : visibleMembers.length ? (
          <div className="users-table-scroll"><table className="users-table">
            <thead><tr><th scope="col">Member</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Status</th></tr></thead>
            <tbody>{visibleMembers.map((member) => <tr key={member.id}>
              <td data-label="Member"><button className="users-member-button" type="button" onClick={() => setSelectedMember(member)}><span className="users-avatar">{getInitials(member.username)}</span><span>{member.username}</span></button></td>
              <td data-label="Email">{member.email}</td>
              <td data-label="Workspace role"><span className={`workspace-role-badge ${member.role.toLocaleLowerCase()}`}>{member.role}</span></td>
              <td data-label="Status"><span className="users-status">Unavailable</span></td>
            </tr>)}</tbody>
          </table></div>
        ) : (
          <div className="users-state"><h2>{members.length ? 'No users match your search' : 'No members found'}</h2><p>{members.length ? 'Try another name, email, or role filter.' : 'No Workspace membership information is available.'}</p></div>
        )}

        {!loading && !error && !workspaceMissing && <footer className="users-table-footer">{visibleMembers.length} {visibleMembers.length === 1 ? 'member' : 'members'} available from the API</footer>}
        </> : <div className="users-state"><h2>Pending invitations are unavailable</h2><p>The backend does not expose invitation listing or management yet.</p></div>}
      </section>

      {detailsType && <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetailsType(null) }}><section className="project-dialog users-details-dialog" role="dialog" aria-modal="true" aria-labelledby="users-stats-detail-title"><button className="icon-button dialog-close" type="button" aria-label="Close details" onClick={() => setDetailsType(null)}><span aria-hidden="true">×</span></button><span className="panel-kicker">{workspaceName}</span><h2 id="users-stats-detail-title">{detailsType === 'activity' ? 'Activity details' : 'Time Spent details'}</h2><p className="users-details-note">{detailsType === 'activity' ? 'The backend does not currently provide an agreed activity metric or Workspace member totals.' : 'The backend does not currently provide authorized time-entry aggregations for this Workspace.'}</p></section></div>}

      {inviteOpen && <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setInviteOpen(false) }}><section className="project-dialog users-details-dialog" role="dialog" aria-modal="true" aria-labelledby="invite-user-title"><button className="icon-button dialog-close" type="button" aria-label="Close invitation dialog" onClick={() => setInviteOpen(false)}><span aria-hidden="true">×</span></button><span className="panel-kicker">{workspaceName}</span><h2 id="invite-user-title">Invite New User</h2><p>Invite someone to join your workspace. They will create their own account after accepting the invitation.</p><form onSubmit={handleInviteSubmit}><label className="users-invite-label" htmlFor="invite-email">Email Address</label><input id="invite-email" type="email" autoComplete="email" placeholder="name@example.com" required onChange={() => setInviteFeedback('')} /><div className="users-invite-workspace"><span>Workspace</span><strong>{workspaceName}</strong></div><p className="users-details-note">The invited person will initially join as a Member. Invitation creation is unavailable because the backend does not have an invitation endpoint.</p>{inviteFeedback && <p className="users-invite-error" role="alert">{inviteFeedback}</p>}<div className="dialog-actions"><button className="button button-outline" type="button" onClick={() => setInviteOpen(false)}>Cancel</button><button className="button button-primary" type="submit">Send Invitation</button></div></form></section></div>}

      {selectedMember && <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedMember(null) }}>
        <section className="project-dialog users-details-dialog" role="dialog" aria-modal="true" aria-labelledby="user-details-title">
          <button className="icon-button dialog-close" type="button" aria-label="Close member details" onClick={() => setSelectedMember(null)}><span aria-hidden="true">×</span></button>
          <span className="users-avatar users-details-avatar">{getInitials(selectedMember.username)}</span>
          <h2 id="user-details-title">{selectedMember.username}</h2>
          <dl className="users-details-list"><div><dt>Email</dt><dd>{selectedMember.email}</dd></div><div><dt>Workspace role</dt><dd><span className={`workspace-role-badge ${selectedMember.role.toLocaleLowerCase()}`}>{selectedMember.role}</span></dd></div><div><dt>Joined</dt><dd>{formatMembershipDate(selectedMember.joinedAt)}</dd></div></dl>
          <p className="users-details-note">The API does not provide additional profile or membership details yet.</p>
        </section>
      </div>}
    </div>
  )
}
