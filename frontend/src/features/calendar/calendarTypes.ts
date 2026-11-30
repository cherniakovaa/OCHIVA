export type CalendarEventType = 'task' | 'project'

export type CalendarEvent = {
  id: string
  title: string
  date: string
  type: CalendarEventType
  project_id: number | null
  project_name: string
  can_open_project: boolean
  completed: boolean
  archived: boolean
  status: string | null
  priority: string | null
}
