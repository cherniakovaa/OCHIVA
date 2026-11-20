import { useEffect, useState } from 'react'

type Props = {
  initialCooldownSeconds?: number
  onResend: () => Promise<number>
}

export default function ResendCodeControl({ initialCooldownSeconds = 0, onResend }: Props) {
  const initialSeconds = Number.isFinite(initialCooldownSeconds) ? Math.max(0, Math.ceil(initialCooldownSeconds)) : 0
  const [deadline, setDeadline] = useState(() => initialSeconds > 0 ? Date.now() + initialSeconds * 1000 : null)
  const [secondsLeft, setSecondsLeft] = useState(initialSeconds)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (deadline === null) { setSecondsLeft(0); return }
    const update = () => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setSecondsLeft(seconds)
      if (seconds === 0) setDeadline(null)
    }
    update()
    const intervalId = window.setInterval(update, 1000)
    return () => window.clearInterval(intervalId)
  }, [deadline])

  async function resend() {
    setBusy(true)
    try {
      const cooldown = await onResend()
      setDeadline(cooldown > 0 ? Date.now() + cooldown * 1000 : null)
      setSecondsLeft(cooldown)
    } finally {
      setBusy(false)
    }
  }

  const time = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`
  return (
    <div className="resend-code-control">
      {secondsLeft > 0 && <p className="resend-code-countdown" role="status">Resend available in {time}</p>}
      <button
        className="button button-outline resend-code-button"
        type="button"
        disabled={busy || secondsLeft > 0}
        onClick={() => void resend()}
      >
        {busy ? 'Sending…' : 'Resend Code'}
      </button>
    </div>
  )
}
