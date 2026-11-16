import { type FormEvent, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'
import { acceptInvitation, ApiError, registerWithInvitation, validateInvitation } from '../api/users'

type InvitationInfo = { workspace_id: number; workspace_name: string; email: string; expires_at: string; status: string }

export default function InvitationPage() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const [invitation, setInvitation] = useState<InvitationInfo | null>(null)
  const [username, setUsername] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    validateInvitation(token).then(async (result) => {
      if (cancelled) return
      setInvitation(result)
      const accessToken = localStorage.getItem('access_token')
      if (accessToken) {
        try {
          await acceptInvitation(token, accessToken)
          if (!cancelled) setMessage('Invitation accepted. You are now a member of this Workspace.')
        } catch (requestError) {
          if (!cancelled) setError(requestError instanceof Error ? requestError.message : 'Could not accept this invitation.')
        }
      }
    }).catch((requestError: unknown) => {
      if (!cancelled) setError(requestError instanceof Error ? requestError.message : 'This invitation is invalid or expired.')
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [token])

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!invitation) return
    setBusy(true); setError('')
    try {
      await registerWithInvitation({ username, first_name: firstName, last_name: lastName, email: invitation.email, password, token })
      setMessage('Account created and invitation accepted. Sign in to continue.')
    } catch (requestError) {
      setError(requestError instanceof ApiError ? requestError.message : 'Could not complete registration.')
    } finally { setBusy(false) }
  }

  return <main className="auth-page"><div className="auth-page-top"><Link className="brand" to="/" aria-label="OCHIVA home"><img className="brand-image" src={ochivaLogo} alt="OCHIVA" /></Link></div><section className="auth-card" aria-labelledby="invite-title"><span className="eyebrow">WORKSPACE INVITATION</span><h1 id="invite-title">Join OCHIVA</h1>
    {loading ? <p className="auth-intro">Checking invitation…</p> : error && !invitation ? <p className="auth-error" role="alert">{error}</p> : invitation ? <>
      <p className="auth-intro">You have been invited to <strong>{invitation.workspace_name}</strong> as a Workspace Member.</p>
      <p className="auth-intro">Invitation for {invitation.email}</p>
      {error && <><p className="auth-error" role="alert">{error}</p>{localStorage.getItem('access_token') && <p className="auth-switch"><Link to={`/login?invitationToken=${encodeURIComponent(token)}`} onClick={() => localStorage.removeItem('access_token')}>Sign in with the invited account</Link></p>}</>}
      {message ? <><p className="auth-success" role="status">{message}</p><div className="auth-submit"><button className="button button-primary" type="button" onClick={() => navigate(localStorage.getItem('access_token') ? '/dashboard' : '/login')}>{localStorage.getItem('access_token') ? 'Go to OCHIVA' : 'Sign in'}</button></div></>
        : localStorage.getItem('access_token') ? <p className="auth-intro">Sign in with the invited email address to accept this invitation.</p>
          : <form className="auth-form" onSubmit={(event) => void register(event)}><div className="auth-field"><label htmlFor="invite-first-name">First name</label><input id="invite-first-name" value={firstName} onChange={(event) => setFirstName(event.currentTarget.value)} maxLength={80} required autoComplete="given-name" /></div><div className="auth-field"><label htmlFor="invite-last-name">Last name</label><input id="invite-last-name" value={lastName} onChange={(event) => setLastName(event.currentTarget.value)} maxLength={80} required autoComplete="family-name" /></div><div className="auth-field"><label htmlFor="invite-username">Username</label><input id="invite-username" value={username} onChange={(event) => setUsername(event.currentTarget.value)} minLength={3} maxLength={30} pattern="[A-Za-z0-9_-]+" required autoComplete="username" /></div><div className="auth-field"><label htmlFor="invite-password">Password</label><input id="invite-password" type="password" value={password} onChange={(event) => setPassword(event.currentTarget.value)} minLength={8} required autoComplete="new-password" /><small>Use at least 8 characters with uppercase, lowercase, number, and special character.</small></div><button className="button button-primary auth-submit" type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Create account and join'}</button><p className="auth-switch">Already have an account? <Link to={`/login?invitationToken=${encodeURIComponent(token)}`}>Sign in to accept</Link></p></form>}
    </> : null}
  </section></main>
}
