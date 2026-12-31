// Ready-made ticket lists, shared by the Dashboard "Today" card and All Tickets.
const isDone = t => t.status === 'resolved' || t.status === 'closed'
const isMine = (t, userId) => !!userId && String(t.assignee) === String(userId)

const isOverdue = (t, now) => !isDone(t) && (t.slaStatus === 'overdue'
  || (t.slaStatus === 'active' && !!t.slaDueTime && new Date(t.slaDueTime).getTime() < now))

const isDueToday = (t, now) => !isDone(t) && t.slaStatus === 'active' && !!t.slaDueTime
  && new Date(t.slaDueTime).getTime() >= now
  && new Date(t.slaDueTime).toDateString() === new Date(now).toDateString()

export const TICKET_VIEWS = [
  { key: 'my-open',    label: 'My open tickets',   match: (t, u) => isMine(t, u) && !isDone(t) },
  { key: 'my-overdue', label: 'My overdue',        match: (t, u, now) => isMine(t, u) && isOverdue(t, now) },
  { key: 'my-today',   label: 'My due today',      match: (t, u, now) => isMine(t, u) && isDueToday(t, now) },
  { key: 'unassigned', label: 'Unassigned',        match: t => !t.assignee && !isDone(t) },
  { key: 'open',       label: 'All open',          match: t => !isDone(t) },
  { key: 'on-hold',    label: 'On hold',           match: t => t.status === 'on-hold' },
  { key: 'resolved',   label: 'Resolved, 7 days',  match: (t, u, now) => isDone(t) && now - new Date(t.resolvedAt || t.updated).getTime() <= 7 * 86400000 },
]

export function filterByView(tickets, key, userId) {
  const view = TICKET_VIEWS.find(v => v.key === key)
  if (!view) return tickets
  const now = Date.now()
  return tickets.filter(t => view.match(t, userId, now))
}
