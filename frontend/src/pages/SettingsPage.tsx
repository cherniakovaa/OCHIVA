import { Feedback, useNotify } from '../components/feedback/Notifications'
import { showApiFieldFeedback, showFieldFeedback } from '../components/feedback/formValidation'
import ValidatedForm from '../components/feedback/ValidatedForm'
import { type ChangeEvent, type FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import {
  changeCurrentUserPassword,
  deleteCurrentAvatar,
  uploadCurrentAvatar,
  getUserPreferences,
  getWorkspaceSettings,
  updateCurrentUser,
  updateUserPreferences,
  workspacePositionLabel,
  updateWorkspaceSettings,
  cancelEmailChange,
  confirmEmailChange,
  getPendingEmailChange,
  resendEmailChangeCode,
  requestEmailChange,
  ApiError,
  type ApiNotificationPreferences,
  type ApiUser,
  type ApiWorkspaceSettings,
  type ProjectCreationPolicy,
  type WorkspaceSettingsFields,
} from '../api/users'
import UserAvatar from '../components/UserAvatar'
import WorkspacePageHeading from '../components/WorkspacePageHeading'
import ResendCodeControl from '../components/ResendCodeControl'
import { ABOUT_ME_MAX_LENGTH, clearStoredAboutMe, getAboutMe } from '../features/profile/aboutMe'

type Section = 'general' | 'profile' | 'security' | 'notifications'
type Props = {
  canManageWorkspace: boolean
  personalView: boolean
  workspaceId?: number
  currentUser: ApiUser
  onUserUpdated: (user: ApiUser) => void
  onWorkspaceUpdated: (workspace: ApiWorkspaceSettings) => void
}

const sections: { group: string; label: string; id: Section; path: string }[] = [
  { group: 'Workspace Settings', label: 'General', id: 'general', path: '/settings/workspace/general' },
  { group: 'My Account', label: 'Personal Information', id: 'profile', path: '/settings/account' },
  { group: 'My Account', label: 'Security', id: 'security', path: '/settings/account/security' },
  { group: 'My Account', label: 'Notifications', id: 'notifications', path: '/settings/account/notifications' },
]

const workingDayLabels = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const timeZones = ['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [])]

const notificationLabels: [keyof ApiNotificationPreferences, string][] = [
  ['task_assignments', 'Task assignments'],
  ['task_status_changes', 'Task status changes'],
  ['tasks_returned_for_correction', 'Tasks returned for correction'],
  ['deadline_reminders', 'Deadline reminders'],
  ['meetings', 'Scheduled meetings and meeting changes'],
  ['project_membership_changes', 'Project membership changes'],
  ['workspace_invitations', 'Workspace invitations'],
]

function initials(user: ApiUser) {
  const names = [user.first_name, user.last_name].filter((part): part is string => Boolean(part?.trim()))
  return (names.length ? names.map((part) => part.trim()[0]).join('') : user.username.slice(0, 2)).toLocaleUpperCase()
}

function displayName(user: ApiUser) {
  return `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim() || user.username
}

function passwordError(value: string) {
  if (value.length < 8) return 'Use at least 8 characters.'
  if (value.includes(' ')) return 'Password must not contain spaces.'
  if (!/[A-Z]/.test(value) || !/[a-z]/.test(value) || !/[0-9]/.test(value) || !/[^A-Za-z0-9]/.test(value)) {
    return 'Use an uppercase letter, a lowercase letter, a number, and a special character.'
  }
  return ''
}

export default function SettingsPage({ canManageWorkspace, personalView, workspaceId, currentUser, onUserUpdated, onWorkspaceUpdated }: Props) {
  const location = useLocation()
  const navigate = useNavigate()
  const section = useMemo<Section>(() => {
    const section = sections.find(({ path }) => path === location.pathname)
    if (section && (canManageWorkspace || section.group === 'My Account')) return section.id
    return canManageWorkspace ? 'general' : 'profile'
  }, [location.pathname, canManageWorkspace])

  useEffect(() => {
    const path = location.pathname
    if (canManageWorkspace && (path === '/settings/workspace/members' || path === '/settings/workspace/roles')) {
      navigate('/users', { replace: true })
    } else if (path.endsWith('/appearance') || (!canManageWorkspace && path.startsWith('/settings/workspace'))) {
      navigate('/settings/account', { replace: true })
    }
  }, [location.pathname, navigate, canManageWorkspace])

  return (
    <div className="settings-page">
      <WorkspacePageHeading
        label={personalView ? 'Account preferences' : 'Preferences & access'}
        title="Settings"
        description={canManageWorkspace ? 'Manage this Workspace and your OCHIVA account.' : 'Manage your OCHIVA account.'}
      />
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {(canManageWorkspace ? ['Workspace Settings', 'My Account'] : ['My Account']).map((group) => <div className="settings-nav-group" key={group}>
            <span className="panel-kicker">{group}</span>
            {sections.filter((item) => item.group === group).map((item) => <button key={item.id} type="button" className={`settings-nav-item${section === item.id ? ' is-active' : ''}`} aria-current={section === item.id ? 'page' : undefined} onClick={() => navigate(item.path)}>{item.label}</button>)}
          </div>)}
        </nav>
        <section className="settings-panel">
          {section === 'general' && <WorkspaceGeneral key={workspaceId} workspaceId={workspaceId} onWorkspaceUpdated={onWorkspaceUpdated} />}
          {section === 'profile' && <PersonalInformation key={currentUser.id} user={currentUser} onUserUpdated={onUserUpdated} />}
          {section === 'security' && <Security user={currentUser} />}
          {section === 'notifications' && <Notifications />}
        </section>
      </div>
    </div>
  )
}

function WorkspaceGeneral({ workspaceId, onWorkspaceUpdated }: Pick<Props, 'workspaceId' | 'onWorkspaceUpdated'>) {
  const notify = useNotify()
  const [workspace, setWorkspace] = useState<ApiWorkspaceSettings | null>(null)
  const [draft, setDraft] = useState<WorkspaceSettingsFields | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!workspaceId) { setError('Select a Workspace to view its settings.'); setLoading(false); return }
    const token = localStorage.getItem('access_token')
    if (!token) { setError('Your session has expired. Please sign in again.'); setLoading(false); return }
    const controller = new AbortController()
    getWorkspaceSettings(workspaceId, token, controller.signal).then((data) => {
      if (controller.signal.aborted) return
      setWorkspace(data)
      setDraft(data)
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load Workspace settings.')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [workspaceId])

  if (loading) return <p role="status">Loading Workspace settings…</p>
  if (!workspace || !draft) return <SettingsMessage error={error || 'Workspace is unavailable.'} />
  const isAdmin = workspace.current_user_role === 'Admin'
  const disabled = !isAdmin || busy
  const name = draft.name.trim()
  const description = draft.description?.trim() || null
  const timeZone = draft.time_zone.trim()
  const changes: Partial<WorkspaceSettingsFields> = {
    ...(name !== workspace.name && { name }),
    ...(description !== workspace.description && { description }),
    ...(timeZone !== workspace.time_zone && { time_zone: timeZone }),
    ...(draft.working_days.join() !== workspace.working_days.join() && { working_days: draft.working_days }),
    ...(draft.daily_work_hours !== workspace.daily_work_hours && { daily_work_hours: draft.daily_work_hours }),
    ...(draft.project_creation_policy !== workspace.project_creation_policy && { project_creation_policy: draft.project_creation_policy }),
  }
  const hasChanges = Object.keys(changes).length > 0
  const canSave = !disabled && hasChanges && Boolean(name && timeZone) && draft.daily_work_hours > 0 && draft.daily_work_hours <= 24

  function edit<K extends keyof WorkspaceSettingsFields>(field: K, value: WorkspaceSettingsFields[K]) {
    setDraft((current) => current && { ...current, [field]: value })
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (!workspaceId || !canSave) return
    const token = localStorage.getItem('access_token')
    if (!token) { setError('Your session has expired. Please sign in again.'); return }
    setBusy(true); setError('')
    try {
      const updated = await updateWorkspaceSettings(workspaceId, changes, token)
      setWorkspace(updated)
      setDraft(updated)
      onWorkspaceUpdated(updated)
      notify({ variant: 'success', title: 'Workspace settings saved' })
    } catch (reason) {
      if (showApiFieldFeedback(form, reason)) return
      setError(reason instanceof ApiError && reason.status === 422
        ? 'Check the time zone. Daily work hours must be greater than zero and at most 24.'
        : reason instanceof Error ? reason.message : 'Could not save Workspace settings.')
    }
    finally { setBusy(false) }
  }

  return <>
    <SettingsSectionHeading title="General" description="Manage Workspace details, work schedules, and project creation access." />
    {error && <Feedback>{error}</Feedback>}
    <ValidatedForm className="settings-form" onSubmit={(event) => void save(event)}>
      <label className="settings-field">
        <span>Workspace name</span>
        <input name="name" value={draft.name} maxLength={100} required disabled={disabled} onChange={(event) => edit('name', event.currentTarget.value)} />
      </label>
      <div className="settings-two-columns">
        <label className="settings-field">
          <span>Time zone</span>
          <input name="time_zone" list="workspace-time-zones" value={draft.time_zone} maxLength={64} required disabled={disabled} onChange={(event) => edit('time_zone', event.currentTarget.value)} />
          <datalist id="workspace-time-zones">{timeZones.map((zone) => <option key={zone} value={zone} />)}</datalist>
        </label>
        <label className="settings-field">
          <span>Daily work hours</span>
          <input name="daily_work_hours" type="number" value={Number.isNaN(draft.daily_work_hours) ? '' : draft.daily_work_hours} min={0} max={24} step="any" required disabled={disabled} onChange={(event) => edit('daily_work_hours', event.currentTarget.valueAsNumber)} />
        </label>
      </div>
      <fieldset className="settings-working-days" disabled={disabled}>
        <legend>Working days</legend>
        {workingDayLabels.map((label, index) => {
          const day = index + 1
          const checked = draft.working_days.includes(day)
          return <label key={day}>
            <input type="checkbox" checked={checked} onChange={() => edit('working_days', checked
              ? draft.working_days.filter((value) => value !== day)
              : [...draft.working_days, day].sort((a, b) => a - b))} />
            {label}
          </label>
        })}
      </fieldset>
      <label className="settings-field">
        <span>Project creation permissions</span>
        <select name="project_creation_policy" value={draft.project_creation_policy} disabled={disabled} onChange={(event) => edit('project_creation_policy', event.currentTarget.value as ProjectCreationPolicy)}>
          <option value="default">Existing access (default)</option>
          <option value="admins_and_pms">Workspace Admins and Project Managers</option>
          <option value="admins_only">Workspace Admins only</option>
        </select>
        {draft.project_creation_policy === 'default' && <small>Admins and Project Managers can create projects in the app. Workspace members can use the API by selecting an eligible project head.</small>}
      </label>
      <label className="settings-field">
        <span>Workspace description</span>
        <textarea name="description" value={draft.description ?? ''} maxLength={2000} rows={4} disabled={disabled} onChange={(event) => edit('description', event.currentTarget.value)} />
      </label>
      {isAdmin && <div className="settings-actions"><button className="button button-primary" type="submit" disabled={!canSave}>{busy ? 'Saving…' : 'Save changes'}</button></div>}
    </ValidatedForm>
    <section className="settings-metadata workspace-settings-metadata">
      <h3>Workspace information</h3>
      <dl>
        <MetadataRow label="Your position" value={workspacePositionLabel({ role: workspace.current_user_role, qualification: workspace.current_user_qualification })} />
        <MetadataRow label="Created" value={new Date(workspace.created_at).toLocaleDateString()} />
      </dl>
    </section>
    {!isAdmin && <p className="settings-note">Workspace Admins can change Workspace settings.</p>}
  </>
}

function PersonalInformation({ user, onUserUpdated }: { user: ApiUser; onUserUpdated: (user: ApiUser) => void }) {
  const notify = useNotify()
  const [firstName, setFirstName] = useState(user.first_name ?? '')
  const [lastName, setLastName] = useState(user.last_name ?? '')
  const [storedAboutMe, setStoredAboutMe] = useState(() => getAboutMe(user.id))
  const [aboutMe, setAboutMe] = useState(user.about_me ?? storedAboutMe)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [emailModalOpen, setEmailModalOpen] = useState(false)
  const [emailCodeStep, setEmailCodeStep] = useState(false)
  const [newEmail, setNewEmail] = useState('')
  const [emailPassword, setEmailPassword] = useState('')
  const [emailCode, setEmailCode] = useState('')
  const [emailBusy, setEmailBusy] = useState(false)
  const [emailCooldownSeconds, setEmailCooldownSeconds] = useState(0)
  const [emailError, setEmailError] = useState('')
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const [photoPreviewError, setPhotoPreviewError] = useState('')
  const photoInputRef = useRef<HTMLInputElement>(null)
  const namesChanged = firstName.trim() !== (user.first_name ?? '') || lastName.trim() !== (user.last_name ?? '')
  const hasLocalAboutMe = user.about_me == null && Boolean(storedAboutMe)
  const aboutChanged = aboutMe.trim() !== (user.about_me ?? '') || hasLocalAboutMe
  useEffect(() => {
    setFirstName(user.first_name ?? '')
    setLastName(user.last_name ?? '')
    setAboutMe(user.about_me ?? storedAboutMe)
  }, [user, storedAboutMe])
  useEffect(() => {
    const token = localStorage.getItem('access_token')
    if (!token) return
    const controller = new AbortController()
    getPendingEmailChange(token).then((pending) => {
      if (!controller.signal.aborted && pending.pending_email) {
        setNewEmail(pending.pending_email)
        setEmailCodeStep(true)
        setEmailModalOpen(true)
        setEmailCooldownSeconds(pending.resend_after_seconds)
      }
    }).catch(() => { /* Keep profile details available if the pending request cannot be loaded. */ })
    return () => controller.abort()
  }, [user.id])
  useEffect(() => {
    if (!selectedPhoto) { setPhotoPreview(null); return }
    const preview = URL.createObjectURL(selectedPhoto)
    setPhotoPreview(preview)
    return () => URL.revokeObjectURL(preview)
  }, [selectedPhoto])

  useEffect(() => {
    if (!emailModalOpen) return
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setEmailModalOpen(false)
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [emailModalOpen])

  async function sendEmailChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const token = localStorage.getItem('access_token')
    if (!token) { setEmailError('Your session has expired. Please sign in again.'); return }
    setEmailBusy(true); setEmailError('')
    try {
      const result = await requestEmailChange({ email: newEmail.trim(), current_password: emailPassword }, token)
      setNewEmail(newEmail.trim()); setEmailPassword(''); setEmailCode(''); setEmailCodeStep(true)
      notify({ variant: 'success', title: 'Verification code sent', message: 'Resending will invalidate this code.' })
      setEmailCooldownSeconds(result.resend_after_seconds)
    } catch (reason) {
      if (showApiFieldFeedback(form, reason)) return
      if (reason instanceof ApiError && (reason.status === 502 || reason.status === 429)) {
        try {
          const pending = await getPendingEmailChange(token)
          if (pending.pending_email) {
            setNewEmail(pending.pending_email)
            setEmailCodeStep(true)
            setEmailCooldownSeconds(pending.resend_after_seconds)
          }
        } catch { /* Keep the original request error visible. */ }
        setEmailError(reason.status === 502
          ? `${reason.message} The request is saved; you can resend when the timer ends.`
          : `${reason.message} The existing request is still active.`)
      } else setEmailError(reason instanceof Error ? reason.message : 'Could not request the email change.')
    }
    finally { setEmailBusy(false) }
  }

  async function confirmEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const token = localStorage.getItem('access_token')
    if (!token) { setEmailError('Your session expired. Sign in using your current email, then resume this change.'); return }
    setEmailBusy(true); setEmailError('')
    try {
      const updated = await confirmEmailChange(emailCode, token)
      onUserUpdated(updated)
      setEmailModalOpen(false); setEmailCodeStep(false); setEmailCode(''); setNewEmail('')
      setEmailCooldownSeconds(0)
      notify({ variant: 'success', title: 'Email address changed' })
    } catch (reason) { if (showApiFieldFeedback(form, reason)) return; setEmailError(reason instanceof Error ? reason.message : 'Could not confirm the email change.') }
    finally { setEmailBusy(false) }
  }

  async function resendEmailCode(): Promise<number> {
    const token = localStorage.getItem('access_token')
    if (!token) { setEmailError('Your session expired. Sign in using your current email, then resume this change.'); return 0 }
    setEmailError('')
    try {
      const result = await resendEmailChangeCode(token)
      setEmailCode('')
      notify({ variant: 'success', title: 'Verification code sent', message: result.message })
      return result.resend_after_seconds
    } catch (reason) {
      if (reason instanceof ApiError && (reason.status === 429 || reason.status === 502)) {
        try {
          const pending = await getPendingEmailChange(token)
          setEmailCode('')
          setEmailCooldownSeconds(pending.resend_after_seconds)
          setEmailError(reason.message)
          return pending.resend_after_seconds
        } catch { /* Keep the resend error visible. */ }
      }
      setEmailError(reason instanceof Error ? reason.message : 'Could not resend the verification code.')
      return 0
    }
  }

  async function cancelEmailCode() {
    const token = localStorage.getItem('access_token')
    if (token && emailCodeStep) {
      setEmailBusy(true)
      try { await cancelEmailChange(token) }
      catch (reason) { setEmailError(reason instanceof Error ? reason.message : 'Could not cancel this email change.'); setEmailBusy(false); return }
      finally { setEmailBusy(false) }
    }
    setEmailModalOpen(false); setEmailCodeStep(false); setEmailCode(''); setNewEmail(''); setEmailPassword(''); setEmailCooldownSeconds(0)
  }

  function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    if (!file) return
    setPhotoError('')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setSelectedPhoto(null)
      setPhotoPreviewError('')
      setPhotoError('Choose a JPEG, PNG, or WebP image.')
    } else if (file.size > 5 * 1024 * 1024) {
      setSelectedPhoto(null)
      setPhotoPreviewError('')
      setPhotoError('Profile photos must be 5 MB or smaller.')
    } else {
      setPhotoPreviewError('')
      setSelectedPhoto(file)
    }
    event.currentTarget.value = ''
  }

  function cancelPhoto() {
    setSelectedPhoto(null); setPhotoError(''); setPhotoPreviewError('')
    if (photoInputRef.current) photoInputRef.current.value = ''
  }

  async function savePhoto() {
    if (!selectedPhoto) return
    const token = localStorage.getItem('access_token')
    if (!token) { setPhotoError('Your session has expired. Please sign in again.'); return }
    setPhotoBusy(true); setPhotoError('')
    try {
      const updated = await uploadCurrentAvatar(selectedPhoto, token)
      onUserUpdated(updated)
      setSelectedPhoto(null)
      notify({ variant: 'success', title: 'Profile photo updated' })
    } catch (reason) {
      setPhotoError(reason instanceof Error ? reason.message : 'Could not upload your profile photo.')
    } finally { setPhotoBusy(false) }
  }

  async function removePhoto() {
    const token = localStorage.getItem('access_token')
    if (!token) { setPhotoError('Your session has expired. Please sign in again.'); return }
    setPhotoBusy(true); setPhotoError('')
    try {
      const updated = await deleteCurrentAvatar(token)
      onUserUpdated(updated)
      notify({ variant: 'success', title: 'Profile photo removed' })
    } catch (reason) {
      setPhotoError(reason instanceof Error ? reason.message : 'Could not remove your profile photo.')
    } finally { setPhotoBusy(false) }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (!namesChanged && !aboutChanged) return
    const token = localStorage.getItem('access_token')
    if (!token) { setError('Your session has expired. Please sign in again.'); return }
    setBusy(true); setError('')
    try {
      const updated = await updateCurrentUser({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        about_me: aboutMe.trim() || null,
      }, token)
      if (hasLocalAboutMe) {
        clearStoredAboutMe(user.id)
        setStoredAboutMe('')
      }
      onUserUpdated(updated)
      notify({ variant: 'success', title: 'Personal information saved' })
    } catch (reason) {
      if (showApiFieldFeedback(form, reason)) return
      setError(reason instanceof Error ? reason.message : 'Could not save profile changes.')
    }
    finally { setBusy(false) }
  }

  return <>
    <SettingsSectionHeading kicker="My account" title="Personal Information" description="Update the details used across your OCHIVA account." />
    <section className="settings-photo-block" aria-labelledby="profile-photo-title">
      {photoPreview && selectedPhoto
        ? <img className="settings-photo-avatar" src={photoPreview} alt="Selected profile photo preview" onError={() => { setPhotoPreviewError('Could not preview the selected image. Choose another file.'); setSelectedPhoto(null) }} />
        : <UserAvatar key={user.id} className="settings-photo-avatar" avatarUrl={user.avatar_url} cacheKey={`${user.id}:${user.updated_at}`} initials={initials(user)} alt={`${displayName(user)} profile photo`} />}
      <div className="settings-photo-content">
        <div><h3 id="profile-photo-title">Profile Photo</h3><p>JPEG, PNG, or WebP · maximum 5 MB</p></div>
        <input ref={photoInputRef} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose profile photo" onChange={selectPhoto} />
        {selectedPhoto && photoPreview ? <div className="settings-photo-actions"><button className="button button-primary button-small" type="button" disabled={photoBusy} onClick={() => void savePhoto()}>{photoBusy ? 'Uploading…' : 'Save Photo'}</button><button className="button button-outline button-small" type="button" disabled={photoBusy} onClick={cancelPhoto}>Cancel</button></div>
          : <div className="settings-photo-actions"><button className="button button-outline button-small" type="button" disabled={photoBusy} onClick={() => photoInputRef.current?.click()}>{user.avatar_url ? 'Change Photo' : 'Upload Photo'}</button>{user.avatar_url && <button className="button button-danger button-small" type="button" disabled={photoBusy} onClick={() => void removePhoto()}>{photoBusy ? 'Removing…' : 'Remove Photo'}</button>}</div>}
      </div>
    </section>
    {(photoError || photoPreviewError) && <Feedback>{photoError || photoPreviewError}</Feedback>}
    <div className="settings-profile-summary"><div><strong>{displayName(user)}</strong><span>{user.email}</span></div></div>
    {error && <Feedback>{error}</Feedback>}
    <ValidatedForm className="settings-form" onSubmit={(event) => void save(event)}>
      <div className="settings-two-columns"><label className="settings-field"><span>First name</span><input name="first_name" autoComplete="given-name" value={firstName} maxLength={80} required={namesChanged} disabled={busy} onChange={(event) => setFirstName(event.currentTarget.value)} /></label><label className="settings-field"><span>Last name</span><input name="last_name" autoComplete="family-name" value={lastName} maxLength={80} required={namesChanged} disabled={busy} onChange={(event) => setLastName(event.currentTarget.value)} /></label></div>
      <div className="settings-field settings-email-field"><span>Email address</span><div className="settings-email-value"><span>{user.email}</span><button className="button button-outline" type="button" onClick={() => { setEmailError(''); setEmailCodeStep(false); setEmailModalOpen(true) }}>Change Email</button></div></div>
      <section className="settings-metadata">
        <h3>Account information</h3>
        <dl>
          <MetadataRow label="Username" value={user.username} />
          <MetadataRow label="Account created" value={new Date(user.created_at).toLocaleDateString()} />
        </dl>
      </section>
      <label className="settings-field">
        <span>About Me</span>
        <textarea name="about_me" value={aboutMe} rows={4} maxLength={ABOUT_ME_MAX_LENGTH} disabled={busy} onChange={(event) => setAboutMe(event.currentTarget.value)} />
      </label>
      <span className="settings-character-count">{hasLocalAboutMe ? 'Saved in this browser' : 'Saved to your account'} · {aboutMe.length} / {ABOUT_ME_MAX_LENGTH}</span>
      <div className="settings-actions"><button className="button button-primary" type="submit" disabled={busy || (!namesChanged && !aboutChanged)}>{busy ? 'Saving…' : 'Save changes'}</button></div>
    </ValidatedForm>
    {emailModalOpen && <div className="settings-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) void cancelEmailCode() }}><section className="settings-email-modal" role="dialog" aria-modal="true" aria-labelledby="email-change-title"><button className="settings-modal-close" type="button" aria-label="Close dialog" onClick={() => void cancelEmailCode()}>×</button><span className="eyebrow">Account security</span>
      {!emailCodeStep ? <>
        <h2 id="email-change-title">Change Email</h2><p>Your current email remains the login address until you confirm the new one.</p>
        {emailError && <Feedback>{emailError}</Feedback>}
        <ValidatedForm className="settings-form" onSubmit={(event) => void sendEmailChange(event)}>
          <label className="settings-field"><span>New Email Address</span><input name="email" type="email" autoComplete="email" value={newEmail} required onChange={(event) => setNewEmail(event.currentTarget.value)} /></label>
          <label className="settings-field"><span>Current Password</span><input name="current_password" type="password" autoComplete="current-password" value={emailPassword} required onChange={(event) => setEmailPassword(event.currentTarget.value)} /></label>
          <div className="settings-actions"><button className="button button-outline" type="button" disabled={emailBusy} onClick={() => void cancelEmailCode()}>Cancel</button><button className="button button-primary" type="submit" disabled={emailBusy}>{emailBusy ? 'Sending…' : 'Send Verification Code'}</button></div>
        </ValidatedForm>
      </> : <>
        <h2 id="email-change-title">Verify New Email</h2><p>Enter the 6-digit code sent to <strong>{newEmail}</strong>. Requesting a new code invalidates this one.</p>
        {emailError && <Feedback>{emailError}</Feedback>}
        <ValidatedForm className="settings-form" onSubmit={(event) => void confirmEmail(event)}>
          <label className="settings-field"><span>Verification Code</span><input name="code" data-pattern-message="Enter a six-digit code." className="verification-code-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={emailCode} onChange={(event) => setEmailCode(event.currentTarget.value.replace(/\D/g, '').slice(0, 6))} required /></label>
          <div className="settings-actions"><button className="button button-primary" type="submit" disabled={emailBusy}>{emailBusy ? 'Confirming…' : 'Confirm Email Change'}</button></div>
        </ValidatedForm>
        <div className="settings-actions"><ResendCodeControl initialCooldownSeconds={emailCooldownSeconds} onResend={resendEmailCode} /><button className="button button-outline" type="button" disabled={emailBusy} onClick={() => void cancelEmailCode()}>Cancel</button></div>
      </>}
    </section></div>}
  </>
}

function Security({ user }: { user: ApiUser }) {
  const notify = useNotify()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setError('')
    const complexityError = passwordError(newPassword)
    if (complexityError) { showFieldFeedback(event.currentTarget, 'new_password', complexityError); return }
    if (newPassword !== confirmPassword) {
      showFieldFeedback(event.currentTarget, 'confirm_password', 'Passwords do not match.')
      return
    }
    const token = localStorage.getItem('access_token')
    if (!token) { setError('Your session has expired. Please sign in again.'); return }
    setBusy(true)
    try {
      await changeCurrentUserPassword({ current_password: currentPassword, new_password: newPassword }, token)
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); notify({ variant: 'success', title: 'Password updated' })
    } catch (reason) { if (showApiFieldFeedback(form, reason)) return; setError(reason instanceof Error ? reason.message : 'Could not update your password.') }
    finally { setBusy(false) }
  }
  return <>
    <SettingsSectionHeading kicker="My account" title="Security" description="Change the password used to sign in to OCHIVA." />
    <section className="settings-metadata settings-security-summary">
      <h3>Account information</h3>
      <dl>
        <MetadataRow label="Email address" value={user.email} />
        {user.last_login_at && <MetadataRow label="Last successful login" value={new Date(user.last_login_at).toLocaleString()} />}
      </dl>
    </section>
    {error && <Feedback>{error}</Feedback>}
    <ValidatedForm className="settings-form" onSubmit={(event) => void save(event)}>
      <label className="settings-field"><span>Current password</span><input name="current_password" type="password" autoComplete="current-password" value={currentPassword} required onChange={(event) => setCurrentPassword(event.currentTarget.value)} /></label>
      <label className="settings-field"><span>New password</span><input name="new_password" type="password" autoComplete="new-password" value={newPassword} required onChange={(event) => setNewPassword(event.currentTarget.value)} /><small>At least 8 characters, with uppercase and lowercase letters, a number, and a special character.</small></label>
      <label className="settings-field"><span>Confirm new password</span><input name="confirm_password" type="password" autoComplete="new-password" value={confirmPassword} required onChange={(event) => setConfirmPassword(event.currentTarget.value)} /></label>
      <div className="settings-actions"><button className="button button-outline" type="button" disabled={busy} onClick={() => { setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); setError('') }}>Cancel</button><button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button></div>
    </ValidatedForm>
    <p className="settings-note">Changing your password does not revoke existing access tokens. Sign out from other sessions manually if needed.</p>
  </>
}

function Notifications() {
  const notify = useNotify()
  const [values, setValues] = useState<ApiNotificationPreferences | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const token = localStorage.getItem('access_token')
    if (!token) { setError('Your session has expired. Please sign in again.'); return }
    const controller = new AbortController()
    getUserPreferences(token, controller.signal).then((result) => setValues(result.notifications)).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load notification preferences.')
    })
    return () => controller.abort()
  }, [])
  async function save() {
    if (!values) return
    const token = localStorage.getItem('access_token')
    if (!token) { setError('Your session has expired. Please sign in again.'); return }
    setBusy(true); setError('')
    try { const result = await updateUserPreferences({ notifications: values }, token); setValues(result.notifications); notify({ variant: 'success', title: 'Notification preferences saved' }) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save notification preferences.') }
    finally { setBusy(false) }
  }
  return <>
    <SettingsSectionHeading kicker="My account" title="Notifications" description="Choose which optional in-app updates you want to receive." />
    {error && <Feedback>{error}</Feedback>}
    {!values ? <p role="status">Loading notification preferences…</p> : <div className="settings-preference-list">{notificationLabels.map(([key, label]) => <label className="settings-toggle-row" key={key}><span>{label}</span><input type="checkbox" checked={values[key]} onChange={(event) => setValues((current) => current ? { ...current, [key]: event.currentTarget.checked } : current)} /></label>)}</div>}
    <p className="settings-note">Preferences are stored per account. In-app notification delivery is not yet implemented; security-related messages are not controlled here.</p>
    <div className="settings-actions"><button className="button button-primary" type="button" disabled={!values || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save preferences'}</button></div>
  </>
}

function SettingsSectionHeading({ kicker, title, description }: { kicker?: string; title: string; description: string }) {
  return <header className="settings-section-heading">{kicker && <span className="eyebrow">{kicker}</span>}<h2>{title}</h2><p>{description}</p></header>
}
function SettingsMessage({ error }: { error: string }) { return <Feedback>{error}</Feedback> }
function MetadataRow({ label, value }: { label: string; value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>
}
