import type { CalendarEvent } from './calendarTypes'

function dateKey(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` }
function addDays(days: number) { const date = new Date(); date.setHours(0, 0, 0, 0); date.setDate(date.getDate() + days); return dateKey(date) }

export const calendarMockEvents: CalendarEvent[] = [
  { id: 'event-1', title: 'Prepare homepage review', date: addDays(1), type: 'task', projectName: 'Website redesign', status: 'In Progress', priority: 'High', assignee: 'Nastya' },
  { id: 'event-2', title: 'Sprint planning', date: addDays(2), time: '10:00', type: 'meeting', projectName: 'Mobile application', meetingLink: 'https://meet.example.com/ochiva-sprint' },
  { id: 'event-3', title: 'Update API documentation', date: addDays(4), type: 'task', projectName: 'Mobile application', status: 'New', priority: 'Medium', assignee: 'Alina' },
  { id: 'event-4', title: 'QA sync', date: addDays(7), time: '14:30', type: 'meeting', projectName: 'QA automation', meetingLink: 'https://meet.example.com/ochiva-qa' },
  { id: 'event-5', title: 'Submit accessibility fixes', date: addDays(10), type: 'task', projectName: 'Website redesign', status: 'In Testing', priority: 'Medium', assignee: 'Karina' },
  { id: 'event-6', title: 'Release retrospective', date: addDays(15), time: '16:00', type: 'meeting', projectName: 'Website redesign', meetingLink: 'https://meet.example.com/ochiva-retro' },
]
