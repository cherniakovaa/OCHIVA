import {
  createContext, type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState,
} from 'react'
import { createPortal } from 'react-dom'
import './feedback.css'

type Variant = 'success' | 'error' | 'warning' | 'info'
type Notification = {
  variant: Variant
  title: string
  message?: string
  autoDismiss?: boolean
  action?: { label: string; run: () => void }
}
type VisibleNotification = Notification & { id: number }
const NotifyContext = createContext<((notification: Notification) => void) | null>(null)

export function useNotify() {
  const notify = useContext(NotifyContext)
  if (!notify) throw new Error('NotificationsProvider is required.')
  return notify
}

export function Feedback({ children, variant = 'error' }: { children: ReactNode; variant?: Variant }) {
  return <div className={`ochiva-feedback is-${variant}`} role={variant === 'error' ? 'alert' : 'status'}>{children}</div>
}

const icons: Record<Variant, string> = {
  success: 'm5 12 4 4L19 6',
  error: 'M12 7v6m0 4h.01',
  warning: 'M12 8v5m0 4h.01',
  info: 'M12 11v6m0-10h.01',
}

function Toast({ item, dismiss }: { item: VisibleNotification; dismiss: (id: number) => void }) {
  const [leaving, setLeaving] = useState(false)
  const [engaged, setEngaged] = useState(false)
  const autoDismiss = item.autoDismiss ?? (item.variant === 'success' || item.variant === 'info')
  useEffect(() => {
    if (leaving || engaged || !autoDismiss) return
    const timer = window.setTimeout(() => setLeaving(true), 6500)
    return () => window.clearTimeout(timer)
  }, [autoDismiss, engaged, leaving])
  useEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => dismiss(item.id), 160)
    return () => window.clearTimeout(timer)
  }, [dismiss, item.id, leaving])
  return <div className={`ochiva-toast is-${item.variant}${leaving ? ' is-leaving' : ''}`}
    onMouseEnter={() => setEngaged(true)} onMouseLeave={() => setEngaged(false)}
    onFocus={() => setEngaged(true)} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setEngaged(false)
    }}>
    <svg className="ochiva-toast-symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {item.variant === 'warning' ? <path d="M12 3 2 21h20L12 3Z" /> : <circle cx="12" cy="12" r="10" />}
      <path d={icons[item.variant]} />
    </svg>
    <div role={item.variant === 'error' || item.variant === 'warning' ? 'alert' : 'status'}>
      <strong>{item.title}</strong>
      {item.message && <p>{item.message}</p>}
      {item.action && <button className="button button-outline button-small" type="button" onClick={() => {
        item.action?.run()
        setLeaving(true)
      }}>{item.action.label}</button>}
    </div>
    <button className="icon-button" type="button" aria-label="Dismiss notification" onClick={() => setLeaving(true)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <path d="m6 6 12 12M18 6 6 18" />
      </svg>
    </button>
  </div>
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<VisibleNotification[]>([])
  const [activeDialog, setActiveDialog] = useState<HTMLDialogElement | null>(null)
  const nextId = useRef(0)
  const viewport = useRef<HTMLDivElement>(null)
  const notify = useCallback((notification: Notification) => {
    const id = ++nextId.current
    setItems(current => current.some(item => item.variant === notification.variant &&
      item.title === notification.title && item.message === notification.message)
      ? current : [...current, { ...notification, id }])
  }, [])
  const dismiss = useCallback((id: number) => setItems(current => current.filter(item => item.id !== id)), [])

  useEffect(() => {
    let order = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog:modal'))
    function update(records: MutationRecord[]) {
      order = order.filter(dialog => dialog.isConnected && dialog.matches(':modal'))
      for (const record of records) {
        if (record.target instanceof HTMLDialogElement && record.target.matches(':modal') && !order.includes(record.target)) {
          order.push(record.target)
        }
      }
      for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog:modal')) {
        if (!order.includes(dialog)) order.push(dialog)
      }
      setActiveDialog(order.at(-1) ?? null)
    }
    const observer = new MutationObserver(update)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] })
    update([])
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const element = viewport.current
    if (!element || !element.showPopover) return
    element.showPopover()
    return () => { if (element.matches(':popover-open')) element.hidePopover() }
  }, [activeDialog, items.length > 0])

  return <NotifyContext.Provider value={notify}>
    {children}
    {items.length > 0 && createPortal(
      <div className="ochiva-toast-viewport" ref={viewport} popover="manual" aria-label="Notifications">
        {items.map(item => <Toast key={item.id} item={item} dismiss={dismiss} />)}
      </div>, activeDialog ?? document.body,
    )}
  </NotifyContext.Provider>
}
