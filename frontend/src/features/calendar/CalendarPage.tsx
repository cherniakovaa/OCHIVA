import { Feedback } from '../../components/feedback/Notifications'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { formatCalendarDate, formatMonth, getCalendarEventClass, getDateKey, getMonthDays } from './calendarUtils'
import { taskLink } from '../../api/work'
import WorkspacePageHeading from '../../components/WorkspacePageHeading'
import type { CalendarEvent, CalendarEventType } from './calendarTypes'
import { useCalendarEvents } from './useCalendarEvents'

type EventFilter = 'all' | CalendarEventType
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const filters: Array<{ value: EventFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'task', label: 'Tasks' },
  { value: 'project', label: 'Projects' },
]
const longDate = { dateStyle: 'long' } as const

function shiftMonth(month: Date, amount: number) {
  return new Date(month.getFullYear(), month.getMonth() + amount, 1)
}

function EventButton({ event, onSelect }: { event: CalendarEvent; onSelect: () => void }) {
  const project = event.type === 'project'
  return (
    <button
      className={`calendar-event ${getCalendarEventClass(event)}`}
      type="button"
      onClick={onSelect}
      title={event.title}
      aria-label={`${project ? 'Project deadline' : 'Task deadline'}: ${event.title}, ${formatCalendarDate(event.date, longDate)}`}
    >
      {project ? (
        <svg className="calendar-project-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M3 7h7l2 2h9v10H3z" />
        </svg>
      ) : <i aria-hidden="true" />}
      <span>{event.title}</span>
    </button>
  )
}

type Props = {
  workspaceId: number | null
  workspaceName: string
  personalView: boolean
  initialEvent?: { id: string; date: string }
}

export default function CalendarPage({ workspaceId, workspaceName, personalView, initialEvent }: Props) {
  const [month, setMonth] = useState(() => shiftMonth(initialEvent ? new Date(`${initialEvent.date}T00:00:00`) : new Date(), 0))
  const [filter, setFilter] = useState<EventFilter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(initialEvent?.id ?? null)
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const days = useMemo(() => getMonthDays(month), [month])
  const { events, loading, error, retry } = useCalendarEvents(workspaceId, getDateKey(days[0]), getDateKey(days[days.length - 1]))
  const todayKey = getDateKey(new Date())
  const eventsByDate = new Map<string, CalendarEvent[]>()
  const visibleEvents = events.filter((event) => filter === 'all' || event.type === filter)
  for (const event of visibleEvents) {
    const group = eventsByDate.get(event.date)
    if (group) group.push(event)
    else eventsByDate.set(event.date, [event])
  }
  const selectedEvent = visibleEvents.find((event) => event.id === selectedId)

  function changeMonth(nextMonth: Date) {
    setSelectedId(null)
    setSelectedDay(null)
    setMonth(nextMonth)
  }

  return (
    <>
      <WorkspacePageHeading
        label={personalView ? 'Upcoming deadlines' : `Calendar · ${workspaceName}`}
        title="Calendar"
        description="Your task and project deadlines."
      />
      <div className="calendar-page">
        <div className="calendar-toolbar">
          <div className="calendar-month-controls">
            <button className="calendar-icon-button" type="button" aria-label="Previous month" onClick={() => changeMonth(shiftMonth(month, -1))}>‹</button>
            <button className="calendar-today-button" type="button" onClick={() => changeMonth(shiftMonth(new Date(), 0))}>Today</button>
            <button className="calendar-icon-button" type="button" aria-label="Next month" onClick={() => changeMonth(shiftMonth(month, 1))}>›</button>
            <strong>{formatMonth(month)}</strong>
          </div>
          <div className="calendar-filters" role="group" aria-label="Calendar filters">
            {filters.map(({ value, label }) => (
              <button
                className={filter === value ? 'is-active' : ''}
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => { setFilter(value); setSelectedId(null); setSelectedDay(null) }}
              >{label}</button>
            ))}
          </div>
        </div>
        {workspaceId === null && <p role="status">Select a workspace to see deadlines.</p>}
        {loading && <p role="status">Loading deadlines…</p>}
        {error && <div className="calendar-detail-actions"><Feedback>{error}</Feedback><button className="button button-outline button-small" type="button" onClick={retry}>Try again</button></div>}
        {workspaceId !== null && !loading && !error && visibleEvents.length === 0 && <p role="status">No deadlines in this calendar view.</p>}
        <div className="calendar-layout">
          <section className="panel calendar-grid-panel" aria-label={formatMonth(month)} aria-busy={loading}>
            <div className="calendar-weekdays">{weekdays.map((day) => <span key={day}>{day}</span>)}</div>
            <div className="calendar-grid">
              {days.map((day) => {
                const date = getDateKey(day)
                const dayEvents = eventsByDate.get(date) ?? []
                const isOutside = day.getMonth() !== month.getMonth()
                return (
                  <div className={`calendar-day${isOutside ? ' is-outside' : ''}${date === todayKey ? ' is-today' : ''}`} key={date}>
                    <time className="calendar-day-number" dateTime={date}>{day.getDate()}</time>
                    <div className="calendar-day-events">
                      {dayEvents.slice(0, 3).map((event) => (
                        <EventButton event={event} key={event.id} onSelect={() => { setSelectedDay(null); setSelectedId(event.id) }} />
                      ))}
                      {dayEvents.length > 3 && (
                        <button
                          className="calendar-more-events"
                          type="button"
                          aria-label={`Show all deadlines for ${formatCalendarDate(date, longDate)}`}
                          onClick={() => { setSelectedId(null); setSelectedDay(date) }}
                        >+{dayEvents.length - 3} more</button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
          <aside className="panel calendar-details-panel">
            {selectedEvent ? (
              <>
                <span className={`calendar-event-label ${getCalendarEventClass(selectedEvent)}`}>
                  {selectedEvent.type === 'task' ? 'Task deadline' : 'Project deadline'}
                </span>
                <h2>{selectedEvent.title}</h2>
                <dl>
                  <div><dt>Deadline</dt><dd><time dateTime={selectedEvent.date}>{formatCalendarDate(selectedEvent.date, longDate)}</time></dd></div>
                  {selectedEvent.type === 'task' && <div><dt>Project</dt><dd>{selectedEvent.project_name}</dd></div>}
                  {selectedEvent.status && <div><dt>Status</dt><dd>{selectedEvent.status}</dd></div>}
                  {selectedEvent.priority && <div><dt>Priority</dt><dd>{selectedEvent.priority}</dd></div>}
                </dl>
                <div className="calendar-detail-actions">
                {selectedEvent.type === 'task' && <Link className="button button-primary button-small" to={taskLink(Number(selectedEvent.id.split('-').at(-1)), selectedEvent.project_id)}>Open task</Link>}
                  {selectedEvent.type === 'project' && selectedEvent.can_open_project && <Link className="button button-primary button-small" to={`/projects/${selectedEvent.project_id}`}>Open project</Link>}
                  <button className="button button-outline button-small" type="button" onClick={() => setSelectedId(null)}>
                    {selectedDay ? 'Back to day' : 'Close details'}
                  </button>
                </div>
              </>
            ) : selectedDay ? (
              <>
                <h2>{formatCalendarDate(selectedDay, longDate)}</h2>
                <div className="calendar-day-events">
                  {eventsByDate.get(selectedDay)?.map((event) => <EventButton event={event} key={event.id} onSelect={() => setSelectedId(event.id)} />)}
                </div>
                <div className="calendar-detail-actions calendar-day-actions">
                  <button className="button button-outline button-small" type="button" onClick={() => setSelectedDay(null)}>Close details</button>
                </div>
              </>
            ) : (
              <>
                <span className="calendar-details-icon" aria-hidden="true">▦</span>
                <h2>Select a deadline</h2>
                <p>Choose a task or project in the calendar to see its details.</p>
              </>
            )}
          </aside>
        </div>
        <div className="calendar-legend">
          <span><i className="calendar-legend-dot is-task is-normal" />Task deadline</span>
          <span><i className="calendar-legend-dot is-project" />Project deadline</span>
          <span><i className="calendar-legend-dot is-task is-soon" />Due soon</span>
          <span><i className="calendar-legend-dot is-task is-overdue" />Overdue</span>
          <span><i className="calendar-legend-dot is-inactive" />Completed or archived</span>
        </div>
      </div>
    </>
  )
}
