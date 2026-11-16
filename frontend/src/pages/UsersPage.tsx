import { type FormEvent, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import {
  ApiError,
  createWorkspaceInvitation,
  getWorkspaceInvitations,
  getWorkspaceMembers,
  getWorkspaceStats,
  removeWorkspaceMember,
  revokeWorkspaceInvitation,
  updateWorkspaceMemberRole,
  type ApiInvitation,
  type ApiWorkspaceMember,
  type ApiWorkspaceStats,
} from '../api/users'

type Props = {
  workspaceName: string
  workspaceId: number | null
  currentUserId: number | null
  onCurrentUserRoleChanged?: (workspaceId: number, role: 'Admin' | 'Member') => void
}
type SortOrder = 'asc' | 'desc'
type UsersTab = 'members' | 'invitations'
type DetailsType = 'activity' | 'time'

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return parts.length > 1 ? `${parts[0][0]}${parts.at(-1)?.[0]}`.toLocaleUpperCase() : name.slice(0, 2).toLocaleUpperCase()
}

function getDisplayName(member: ApiWorkspaceMember) {
  const name = `${member.first_name ?? ''} ${member.last_name ?? ''}`.trim()
  return name || member.username
}

function formatDate(value?: string | null) {
  if (!value) return 'Never signed in'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Not available' : date.toLocaleDateString()
}

function isRecentlyActive(value: string | null) {
  if (!value) return false
  const timestamp = new Date(value).getTime()
  return Number.isFinite(timestamp) && timestamp >= Date.now() - 30 * 24 * 60 * 60 * 1000
}

export default function UsersPage({ workspaceName, workspaceId, currentUserId, onCurrentUserRoleChanged }: Props) {
  const navigate = useNavigate()
  const location = useLocation()
  const [authenticated] = useState(() => Boolean(localStorage.getItem('access_token')))
  const [members, setMembers] = useState<ApiWorkspaceMember[]>([])
  const [invitations, setInvitations] = useState<ApiInvitation[]>([])
  const [stats, setStats] = useState<ApiWorkspaceStats | null>(null)
  const [selectedMember, setSelectedMember] = useState<ApiWorkspaceMember | null>(null)
  const [workspaceRole, setWorkspaceRole] = useState('')
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<'All' | 'Admin' | 'Member'>('All')
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [workspaceMissing, setWorkspaceMissing] = useState(false)
  const [retryKey, setRetryKey] = useState(0)
  const [activeTab, setActiveTab] = useState<UsersTab>(() => new URLSearchParams(window.location.search).get('tab') === 'invitations' ? 'invitations' : 'members')
  const [detailsType, setDetailsType] = useState<DetailsType | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteFeedback, setInviteFeedback] = useState('')
  const [invitationSent, setInvitationSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    setQuery('')
    setRoleFilter('All')
    setSelectedMember(null)
    setActiveTab(new URLSearchParams(location.search).get('tab') === 'invitations' ? 'invitations' : 'members')
    setWorkspaceRole('')
  }, [workspaceName, workspaceId, location.search])

  useEffect(() => {
    const token = localStorage.getItem('access_token')
    if (!token) { navigate('/login', { replace: true }); return }
    if (workspaceId === null) {
      setMembers([])
      setInvitations([])
      setStats(null)
      setWorkspaceRole('')
      setError('')
      setActionError('')
      setWorkspaceMissing(true)
      setLoading(false)
      return
    }
    if (currentUserId === null) {
      setError('Could not verify the current user. Please refresh and try again.')
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setError('')
    setWorkspaceMissing(false)
    setMembers([])
    setInvitations([])
    setStats(null)
    setWorkspaceRole('')
    Promise.all([
      getWorkspaceMembers(workspaceId, token, controller.signal),
      getWorkspaceStats(workspaceId, token, controller.signal),
    ]).then(async ([nextMembers, nextStats]) => {
      if (controller.signal.aborted) return
      const currentMembership = nextMembers.find((member) => member.user_id === currentUserId)
      if (!currentMembership) {
        setError('Could not confirm your membership in this Workspace. Please refresh and try again.')
        return
      }
      setMembers(nextMembers)
      setWorkspaceRole(currentMembership.role)
      setStats(nextStats)
      if (currentMembership.role === 'Admin') {
        setInvitations(await getWorkspaceInvitations(workspaceId, token, controller.signal))
      }
      else setInvitations([])
    }).catch((requestError: unknown) => {
      if (controller.signal.aborted) return
      if (requestError instanceof ApiError && requestError.status === 401) {
        localStorage.removeItem('access_token')
        navigate('/login', { replace: true })
        return
      }
      setError(requestError instanceof Error ? requestError.message : 'Could not load Workspace users.')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [currentUserId, navigate, retryKey, workspaceId, workspaceName])

  const visibleMembers = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    return members.filter((member) => `${getDisplayName(member)} ${member.username} ${member.email}`.toLocaleLowerCase().includes(normalizedQuery)
      && (roleFilter === 'All' || member.role === roleFilter))
      .sort((first, second) => {
        const comparison = getDisplayName(first).localeCompare(getDisplayName(second), undefined, { sensitivity: 'base' })
        return sortOrder === 'asc' ? comparison : -comparison
      })
  }, [members, query, roleFilter, sortOrder])

  if (!authenticated) return null

  function refresh() { setRetryKey((key) => key + 1) }

  function handleUnauthorized(requestError: unknown) {
    if (!(requestError instanceof ApiError) || requestError.status !== 401) return false
    localStorage.removeItem('access_token')
    navigate('/login', { replace: true })
    return true
  }

  async function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!workspaceId) return
    setBusy(true); setInviteFeedback(''); setInvitationSent(false)
    try {
      const created = await createWorkspaceInvitation(workspaceId, inviteEmail, localStorage.getItem('access_token') ?? '')
      setInvitationSent(created.email_sent)
      setInviteFeedback(`Invitation email sent to ${created.email}.`)
      setSuccess('Invitation email sent.')
      refresh()
    } catch (requestError) {
      if (handleUnauthorized(requestError)) return
      setInviteFeedback(requestError instanceof Error ? requestError.message : 'Could not create the invitation.')
    } finally { setBusy(false) }
  }

  async function changeRole(member: ApiWorkspaceMember) {
    if (!workspaceId) return
    setBusy(true); setActionError(''); setSuccess('')
    try {
      await updateWorkspaceMemberRole(workspaceId, member.id, member.role === 'Admin' ? 'Member' : 'Admin', localStorage.getItem('access_token') ?? '')
      if (member.user_id === currentUserId) onCurrentUserRoleChanged?.(workspaceId, member.role === 'Admin' ? 'Member' : 'Admin')
      setSuccess('Workspace role updated.'); setSelectedMember(null); refresh()
    } catch (requestError) {
      if (handleUnauthorized(requestError)) return
      setActionError(requestError instanceof Error ? requestError.message : 'Could not update role.')
    }
    finally { setBusy(false) }
  }

  async function removeMember(member: ApiWorkspaceMember) {
    if (!workspaceId || !window.confirm(`Remove ${member.username} from ${workspaceName}? Their account will remain active.`)) return
    setBusy(true); setActionError(''); setSuccess('')
    try {
      await removeWorkspaceMember(workspaceId, member.id, localStorage.getItem('access_token') ?? '')
      setSuccess('Workspace membership removed.'); setSelectedMember(null); refresh()
    } catch (requestError) {
      if (handleUnauthorized(requestError)) return
      setActionError(requestError instanceof Error ? requestError.message : 'Could not remove this member.')
    }
    finally { setBusy(false) }
  }

  async function revoke(invitation: ApiInvitation) {
    if (!workspaceId) return
    setBusy(true); setActionError(''); setSuccess('')
    try {
      await revokeWorkspaceInvitation(workspaceId, invitation.id, localStorage.getItem('access_token') ?? '')
      setSuccess('Invitation revoked.'); refresh()
    } catch (requestError) {
      if (handleUnauthorized(requestError)) return
      setActionError(requestError instanceof Error ? requestError.message : 'Could not revoke this invitation.')
    }
    finally { setBusy(false) }
  }

  const activityPercent = stats?.member_count ? Math.round(stats.recently_active_count / stats.member_count * 100) : 0

  return (
    <div className="users-page">
      <header className="users-heading"><span className="eyebrow">{workspaceName}</span><h1>Users</h1><p>Manage and explore members of your workspace.</p></header>

      <div className="users-insights">
        <section className="panel users-insight-card">
          <div className="users-insight-heading"><h2>Activity</h2><button type="button" className="users-details-link" onClick={() => setDetailsType('activity')}>View Details <span aria-hidden="true">→</span></button></div>
          <h3>Recently active users</h3>
          <div className="users-activity-unavailable"><strong>{stats ? `${stats.recently_active_count}/${stats.member_count}` : '— / —'}</strong><span>Signed in during the last 30 days</span></div>
          <div className="users-active-track" aria-label={`${activityPercent}% recently active`}><span style={{ width: `${activityPercent}%` }} /></div>
          <div className="users-role-counts"><span>Workspace Admins <strong>{stats?.role_counts.Admin ?? '—'}</strong></span><span>Workspace Members <strong>{stats?.role_counts.Member ?? '—'}</strong></span></div>
        </section>
        <section className="panel users-insight-card users-activity-card">
          <div className="users-insight-heading"><h2>Time Spent</h2><button type="button" className="users-details-link" onClick={() => setDetailsType('time')}>View Details <span aria-hidden="true">→</span></button></div>
          <div className="users-time-controls"><label htmlFor="users-time-period">Period</label><select id="users-time-period" disabled value="week"><option value="week">This Week</option></select></div>
          <div className="users-no-activity"><span className="users-time-icon" aria-hidden="true">◷</span><p>Time entries are not available in the current backend schema.</p></div>
        </section>
      </div>

      <section className="panel users-table-panel" aria-label={`Members of ${workspaceName}`}>
        <div className="users-management-heading"><div><span className="eyebrow">WORKSPACE</span><h2>Manage Users</h2></div></div>
        <div className="users-tabs" role="group" aria-label="Workspace users and invitations"><button type="button" aria-pressed={activeTab === 'members'} className={activeTab === 'members' ? 'is-active' : ''} onClick={() => setActiveTab('members')}>Members</button>{workspaceRole === 'Admin' && <button type="button" aria-pressed={activeTab === 'invitations'} className={activeTab === 'invitations' ? 'is-active' : ''} onClick={() => setActiveTab('invitations')}>Pending Invitations</button>}</div>
        {actionError && <p className="users-invite-error" role="alert">{actionError}</p>}{success && <p className="users-success" role="status">{success}</p>}
        {activeTab === 'members' ? <>
          <div className="users-toolbar">
            <label className="project-search users-search"><span className="visually-hidden">Search workspace members</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.5 15.5 4.2 4.2" /></svg><input aria-label="Search members by name or email" placeholder="Search name or email..." value={query} onChange={(event) => setQuery(event.currentTarget.value)} /></label>
            <div className="users-filters"><label><span className="visually-hidden">Filter by Workspace role</span><select value={roleFilter} onChange={(event) => setRoleFilter(event.currentTarget.value as typeof roleFilter)}><option value="All">All Members</option><option value="Admin">Admin</option><option value="Member">Member</option></select></label><label><span className="visually-hidden">Sort members by name</span><select value={sortOrder} onChange={(event) => setSortOrder(event.currentTarget.value as SortOrder)}><option value="asc">Name A–Z</option><option value="desc">Name Z–A</option></select></label></div>
            {workspaceRole === 'Admin' && <button className="button button-primary users-add-button" type="button" onClick={() => { setInviteOpen(true); setInvitationSent(false); setInviteFeedback('') }}><span aria-hidden="true">＋</span>Add User</button>}
          </div>
          {loading ? <div className="users-loading" aria-label="Loading Workspace members" aria-busy="true"><span /><span /><span /></div>
            : error ? <div className="users-state users-error" role="alert"><h2>Could not load members</h2><p>{error}</p><button className="button button-outline" type="button" onClick={refresh}>Try again</button></div>
              : workspaceMissing ? <div className="users-state"><h2>{workspaceId === null ? 'No workspace selected' : 'Workspace not available'}</h2><p>{workspaceId === null ? 'Select a workspace available to your account to view its members.' : 'You are not a member of the selected Workspace, or it is no longer available.'}</p></div>
                : visibleMembers.length ? <div className="users-table-scroll"><table className="users-table"><thead><tr><th scope="col">Member</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Status</th></tr></thead><tbody>{visibleMembers.map((member) => <tr key={member.id}><td data-label="Member"><button className="users-member-button" type="button" onClick={() => { setSelectedMember(member); setActionError('') }}><span className="users-avatar">{getInitials(getDisplayName(member))}</span><span>{getDisplayName(member)}</span></button></td><td data-label="Email">{member.email}</td><td data-label="Workspace role"><span className={`workspace-role-badge ${member.role.toLocaleLowerCase()}`}>{member.role}</span></td><td data-label="Status"><span className={`users-status ${isRecentlyActive(member.last_login_at) ? 'is-active' : ''}`}>{isRecentlyActive(member.last_login_at) ? 'Recently active' : 'No recent sign-in'}</span></td></tr>)}</tbody></table></div>
                  : <div className="users-state"><h2>{members.length ? 'No users match your search' : 'No members found'}</h2><p>{members.length ? 'Try another name, email, or role filter.' : 'This Workspace has no members yet.'}</p></div>}
          {!loading && !error && !workspaceMissing && <footer className="users-table-footer">{visibleMembers.length} {visibleMembers.length === 1 ? 'member' : 'members'}</footer>}
        </> : loading ? <div className="users-loading" aria-label="Loading invitations" aria-busy="true"><span /><span /><span /></div> : invitations.length ? <div className="users-table-scroll"><table className="users-table"><thead><tr><th>Email</th><th>Created</th><th>Expires</th><th>Status</th><th>Action</th></tr></thead><tbody>{invitations.map((invitation) => <tr key={invitation.id}><td data-label="Email">{invitation.email}</td><td data-label="Created">{formatDate(invitation.created_at)}</td><td data-label="Expires">{formatDate(invitation.expires_at)}</td><td data-label="Status">{invitation.status}</td><td data-label="Action">{invitation.status === 'Pending' && <button type="button" className="users-details-link" disabled={busy} onClick={() => void revoke(invitation)}>Revoke</button>}</td></tr>)}</tbody></table></div> : <div className="users-state"><h2>No invitations yet</h2><p>Invitations created for this Workspace will appear here.</p></div>}
      </section>

      {detailsType && <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetailsType(null) }}><section className="project-dialog users-details-dialog" role="dialog" aria-modal="true" aria-labelledby="users-stats-detail-title"><button className="icon-button dialog-close" type="button" aria-label="Close details" onClick={() => setDetailsType(null)}><span aria-hidden="true">×</span></button><span className="panel-kicker">{workspaceName}</span><h2 id="users-stats-detail-title">{detailsType === 'activity' ? 'Activity details' : 'Time Spent details'}</h2><p className="users-details-note">{detailsType === 'activity' ? `${stats?.recently_active_count ?? 0} of ${stats?.member_count ?? 0} Workspace members signed in during the last 30 days. This measures recent sign-in, not online presence.` : 'Time entries are not implemented in the current database. No work duration is estimated or displayed.'}</p></section></div>}

      {inviteOpen && <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setInviteOpen(false) }}><section className="project-dialog users-details-dialog" role="dialog" aria-modal="true" aria-labelledby="invite-user-title"><button className="icon-button dialog-close" type="button" aria-label="Close invitation dialog" onClick={() => setInviteOpen(false)}><span aria-hidden="true">×</span></button><span className="panel-kicker">{workspaceName}</span><h2 id="invite-user-title">Invite New User</h2><p>The invited person will create their own account and join as a Workspace Member.</p><form onSubmit={(event) => void submitInvite(event)}><label className="users-invite-label" htmlFor="invite-email">Email Address</label><input id="invite-email" type="email" autoComplete="email" placeholder="name@example.com" required value={inviteEmail} disabled={invitationSent} onChange={(event) => setInviteEmail(event.currentTarget.value)} /><div className="users-invite-workspace"><span>Workspace</span><strong>{workspaceName}</strong></div>{inviteFeedback && <p className={invitationSent ? 'users-success' : 'users-invite-error'} role={invitationSent ? 'status' : 'alert'}>{inviteFeedback}</p>}<div className="dialog-actions"><button className="button button-outline" type="button" onClick={() => setInviteOpen(false)}>Close</button>{invitationSent ? <button className="button button-primary" type="button" onClick={() => setInviteOpen(false)}>Done</button> : <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send Invitation'}</button>}</div></form></section></div>}

      {selectedMember && <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedMember(null) }}><section className="project-dialog users-details-dialog" role="dialog" aria-modal="true" aria-labelledby="user-details-title"><button className="icon-button dialog-close" type="button" aria-label="Close member details" onClick={() => setSelectedMember(null)}><span aria-hidden="true">×</span></button><span className="users-avatar users-details-avatar">{getInitials(getDisplayName(selectedMember))}</span><h2 id="user-details-title">{getDisplayName(selectedMember)}</h2><dl className="users-details-list"><div><dt>User ID</dt><dd>{selectedMember.user_id}</dd></div><div><dt>Username</dt><dd>{selectedMember.username}</dd></div><div><dt>Email</dt><dd>{selectedMember.email}</dd></div><div><dt>Workspace role</dt><dd><span className={`workspace-role-badge ${selectedMember.role.toLocaleLowerCase()}`}>{selectedMember.role}</span></dd></div><div><dt>Joined</dt><dd>{formatDate(selectedMember.joined_at)}</dd></div><div><dt>Last sign-in</dt><dd>{formatDate(selectedMember.last_login_at)}</dd></div></dl>{workspaceRole === 'Admin' && <div className="dialog-actions"><button className="button button-outline" type="button" disabled={busy} onClick={() => void changeRole(selectedMember)}>{selectedMember.role === 'Admin' ? 'Make Member' : 'Make Admin'}</button><button className="button button-outline" type="button" disabled={busy} onClick={() => void removeMember(selectedMember)}>Remove from Workspace</button></div>}</section></div>}
    </div>
  )
}
