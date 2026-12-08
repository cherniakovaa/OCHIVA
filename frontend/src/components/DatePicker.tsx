import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { formatMonth, getDateKey, getMonthDays } from '../features/calendar/calendarUtils'
import { clearFieldFeedback } from './feedback/formValidation'

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const dayLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' })
const parseDate = (value: string) => new Date(value + 'T00:00:00')
const dayOffsets: Partial<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }

type Props = {
  label?: string
  name?: string
  value?: string | null
  defaultValue?: string | null
  disabled?: boolean
  required?: boolean
  validationKey?: string
  onChange?: (value: string | null) => void
}

export default function DatePicker({ label = 'Deadline', name, value, defaultValue = null, disabled, required, validationKey, onChange }: Props) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const focusDay = useRef(false)
  const today = getDateKey(new Date())
  const [formValue, setFormValue] = useState(defaultValue)
  const selectedDate = (value === undefined ? formValue : value) || null
  const [activeDay, setActiveDay] = useState(selectedDate ?? today)
  const [open, setOpen] = useState(false)
  const month = parseDate(activeDay)

  useEffect(() => {
    if (open && focusDay.current) {
      panel.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true })
      focusDay.current = false
    }
  }, [activeDay, open])

  useEffect(() => {
    if (!open) return
    function position() {
      if (!trigger.current || !panel.current) return
      const rect = trigger.current.getBoundingClientRect()
      const { offsetWidth, offsetHeight } = panel.current
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - offsetWidth - 8))
      const top = rect.bottom + 8 + offsetHeight <= window.innerHeight - 8
        ? rect.bottom + 8
        : Math.max(8, rect.top - offsetHeight - 8)
      panel.current.style.left = left + 'px'
      panel.current.style.top = top + 'px'
    }
    position()
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [open])

  function shiftMonth(offset: number) {
    setActiveDay(getDateKey(new Date(month.getFullYear(), month.getMonth() + offset, 1)))
  }

  function moveDay(event: KeyboardEvent<HTMLButtonElement>, day: Date) {
    const offset = dayOffsets[event.key]
    if (offset === undefined) return
    event.preventDefault()
    focusDay.current = true
    const next = new Date(day)
    next.setDate(next.getDate() + offset)
    setActiveDay(getDateKey(next))
  }

  function select(next: string | null) {
    panel.current?.hidePopover()
    if (next === selectedDate) return
    if (trigger.current && next) clearFieldFeedback(trigger.current)
    if (value === undefined) setFormValue(next)
    onChange?.(next)
  }

  return <>
    <label id={id + '-label'} htmlFor={id + '-trigger'}>{label}</label>
    {name && <input type="hidden" name={name} value={selectedDate ?? ''} disabled={disabled} />}
    <button id={id + '-trigger'} ref={trigger} type="button" className="date-picker-trigger" disabled={disabled} data-field={validationKey ?? name}
      data-required={required || undefined} data-value={selectedDate ?? ''} data-required-message={`Choose a ${label.toLowerCase()}.`}
      popoverTarget={id} aria-haspopup="dialog" aria-labelledby={id + '-label ' + id + '-value'}
      onClick={() => {
        if (!open) {
          focusDay.current = true
          setActiveDay(selectedDate ?? today)
        }
      }}>
      <span id={id + '-value'}>{selectedDate ? dateFormat.format(parseDate(selectedDate)) : `Set ${label.toLowerCase()}`}</span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="6" width="16" height="14" rx="2" /><path d="M8 4v4m8-4v4M4 10h16" /></svg>
    </button>
    <div ref={panel} id={id} popover="auto" role="dialog" aria-label={`Choose ${label.toLowerCase()}`}
      className="date-picker-popover" onToggle={(event) => setOpen(event.newState === 'open')}>
      <header className="date-picker-month">
        <button type="button" className="icon-button" aria-label="Previous month" onClick={() => shiftMonth(-1)}>‹</button>
        <strong aria-live="polite">{formatMonth(month)}</strong>
        <button type="button" className="icon-button" aria-label="Next month" onClick={() => shiftMonth(1)}>›</button>
      </header>
      <div className="date-picker-days">
        {weekdays.map((day) => <span key={day} aria-hidden="true">{day}</span>)}
        {getMonthDays(month).map((day) => {
          const key = getDateKey(day)
          return <button key={key} type="button" className="date-picker-day"
            data-outside={day.getMonth() !== month.getMonth()} aria-label={dayLabel.format(day)}
            aria-pressed={key === selectedDate} aria-current={key === today ? 'date' : undefined}
            tabIndex={key === activeDay ? 0 : -1} onKeyDown={(event) => moveDay(event, day)}
            onClick={() => select(key)}>{day.getDate()}</button>
        })}
      </div>
      <footer className="date-picker-footer">
        <button type="button" className="button button-outline button-small" onClick={() => select(today)}>Today</button>
        {selectedDate && <button type="button" className="button button-outline button-small" onClick={() => select(null)}>Clear {label.toLowerCase()}</button>}
      </footer>
    </div>
  </>
}
