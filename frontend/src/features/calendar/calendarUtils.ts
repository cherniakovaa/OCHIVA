export function getDateKey(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` }

export function getMonthDays(month: Date) {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1)
  const mondayOffset = (firstDay.getDay() + 6) % 7
  const start = new Date(month.getFullYear(), month.getMonth(), 1 - mondayOffset)
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start)
    day.setDate(start.getDate() + index)
    return day
  })
}

export function formatMonth(month: Date) { return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(month) }

export type TaskUrgency = 'normal' | 'soon' | 'overdue'

export function getTaskUrgency(date: string): TaskUrgency {
  const today = new Date()
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  const deadline = new Date(`${date}T00:00:00`)
  const deadlineUtc = Date.UTC(deadline.getFullYear(), deadline.getMonth(), deadline.getDate())
  const daysUntilDeadline = Math.round((deadlineUtc - todayUtc) / 86400000)

  if (daysUntilDeadline <= 0) return daysUntilDeadline < 0 ? 'overdue' : 'soon'
  return daysUntilDeadline <= 3 ? 'soon' : 'normal'
}
