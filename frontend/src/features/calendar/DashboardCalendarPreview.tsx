import { Feedback } from '../../components/feedback/Notifications'
import { Link } from 'react-router'
import DashboardSummaryCard from '../../components/DashboardSummaryCard'
import { formatCalendarDate, getCalendarEventClass, getDateKey } from './calendarUtils'
import { useCalendarEvents } from './useCalendarEvents'

export default function DashboardCalendarPreview({ workspaceId }: { workspaceId: number | null }) {
  const today = new Date()
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 29)
  const { events, loading, error, retry } = useCalendarEvents(workspaceId, getDateKey(today), getDateKey(end))
  const upcoming = events.filter((event) => !event.completed && !event.archived).slice(0, 3)

  return (
    <DashboardSummaryCard
      label="Upcoming"
      title="Calendar"
      className="dashboard-calendar-preview"
      actions={[{ to: '/calendar', label: 'View Calendar' }]}
      busy={loading}
    >
      {loading && <p className="dashboard-summary-status" role="status">Loading deadlines…</p>}
      {error && <div className="calendar-detail-actions">
        <Feedback>{error}</Feedback>
        <button type="button" className="button button-outline button-small" onClick={retry}>Try again</button>
      </div>}
      {!loading && !error && !upcoming.length && (
        <p className="dashboard-summary-status">{workspaceId === null ? 'Select a workspace to see deadlines.' : 'No upcoming deadlines in the next 30 days.'}</p>
      )}
      {upcoming.length > 0 && <div className="dashboard-calendar-events">
        {upcoming.map((event) => {
          const eventClass = getCalendarEventClass(event)
          return (
            <Link
              className="dashboard-summary-row dashboard-calendar-event"
              key={event.id}
              to="/calendar"
              state={{ calendarEvent: { id: event.id, date: event.date, workspaceId } }}
            >
              <time className={`dashboard-calendar-event-date ${eventClass}`} dateTime={event.date}>
                {formatCalendarDate(event.date, { day: 'numeric', month: 'short' })}
              </time>
              <span className="dashboard-summary-row-copy">
                <strong>{event.title}</strong>
                <small>{event.type === 'task' ? event.project_name : 'Project deadline'}</small>
              </span>
              <span className={`dashboard-calendar-event-dot ${eventClass}`} aria-hidden="true" />
            </Link>
          )
        })}
      </div>}
    </DashboardSummaryCard>
  )
}
