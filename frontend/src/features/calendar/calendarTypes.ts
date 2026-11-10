export type CalendarEventType = 'task' | 'meeting'

export type CalendarEvent = {
  id: string
  title: string
  date: string
  time?: string
  type: CalendarEventType
  projectName: string
  status?: string
  priority?: string
  meetingLink?: string
  assignee?: string
}
