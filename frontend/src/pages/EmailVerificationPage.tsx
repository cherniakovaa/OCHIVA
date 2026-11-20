import { useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'
import { resendAccountVerification, verifyAccountEmail } from '../api/users'
import ResendCodeControl from '../components/ResendCodeControl'

export default function EmailVerificationPage({ legacyChange = false }: { legacyChange?: boolean }) {
  const location = useLocation()
  const query = new URLSearchParams(location.search)
  const email = query.get('email') ?? ''
  const deliveryFailed = query.get('deliveryFailed') === '1'
  const resendUntil = Number(query.get('resendUntil') ?? 0)
  const initialCooldownSeconds = Number.isFinite(resendUntil)
    ? Math.max(0, Math.ceil((resendUntil - Date.now()) / 1000))
    : 0
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [verified, setVerified] = useState(false)

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!email || code.length !== 6) return
    setBusy(true); setError(''); setMessage('')
    try {
      await verifyAccountEmail(email, code)
      setVerified(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not verify this code.')
    } finally { setBusy(false) }
  }

  async function resend(): Promise<number> {
    if (!email) return 0
    setError(''); setMessage('')
    try {
      const result = await resendAccountVerification(email)
      setMessage(result.message)
      return result.resend_after_seconds
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not resend the verification code.')
      return 0
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-page-top"><Link className="brand" to="/" aria-label="OCHIVA home"><img className="brand-image" src={ochivaLogo} alt="OCHIVA" /></Link></div>
      <section className="auth-card" aria-labelledby="verification-title">
        <span className="eyebrow">{legacyChange ? 'EMAIL CHANGE' : 'EMAIL VERIFICATION'}</span>
        <h1 id="verification-title">{legacyChange ? 'Request a new code' : verified ? 'Email verified' : 'Verify Your Email'}</h1>
        {legacyChange ? <>
          <p className="auth-intro">Email change links are no longer valid. Sign in with your current email address, then open Settings → My Account → Personal Information to request a new verification code.</p>
          <Link className="button button-primary auth-submit" to="/login">Go to log in</Link>
        </> : verified ? <>
          <p className="auth-success" role="status">Your email address is verified. You can now sign in.</p>
          <Link className="button button-primary auth-submit" to="/login">Go to log in</Link>
        </> : !email ? <>
          <p className="auth-error" role="alert">This verification request is missing the account email. Please register again or request a code from the login page.</p>
          <Link className="button button-outline auth-submit" to="/register">Create an account</Link>
        </> : <>
          <p className="auth-intro">We've sent a 6-digit verification code to <strong>{email}</strong>.</p>
          {deliveryFailed && <p className="auth-error" role="alert">The account was created, but the email could not be sent. Check the mail configuration and resend the code.</p>}
          <form className="auth-form" onSubmit={(event) => void verify(event)}>
            {error && <p className="auth-error" role="alert">{error}</p>}
            {message && <p className="auth-success" role="status">{message}</p>}
            <label className="auth-field" htmlFor="verification-code"><span>6-digit code</span>
              <input
                id="verification-code"
                className="verification-code-input"
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.currentTarget.value.replace(/\D/g, '').slice(0, 6))}
                aria-label="Six-digit verification code"
                required
              />
            </label>
            <button className="button button-primary auth-submit" type="submit" disabled={busy || code.length !== 6}>{busy ? 'Verifying…' : 'Verify Email'}</button>
          </form>
          <ResendCodeControl initialCooldownSeconds={initialCooldownSeconds} onResend={resend} />
          <p className="auth-switch"><Link to="/login">Back to log in</Link></p>
        </>}
      </section>
    </main>
  )
}
