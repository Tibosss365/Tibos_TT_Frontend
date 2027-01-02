import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { BarChart3, Check, ChevronDown, ChevronRight, Home, Loader2, RefreshCw, Ticket, Users, X } from 'lucide-react'
import { useTicketStore } from '../stores/ticketStore'
import { useAdminStore } from '../stores/adminStore'
import { useUiStore } from '../stores/uiStore'
import { useNotificationStore } from '../stores/notificationStore'
import { PriorityBadge } from '../components/ui/Badge'
import { categoryLabel, getMergedCategories, getSlaInfo, timeAgo } from '../utils/ticketUtils'

// The manager's screens in the app (and at /tech for an admin): what needs action, the team, the figures.

const PRIORITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 }
const isOpen = (t) => t.status !== 'resolved' && t.status !== 'closed'
const isOverdue = (t) => isOpen(t) && !!getSlaInfo(t)?.overdue
const urgentFirst = (a, b) => (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9)
const within = (iso, days) => !!iso && Date.now() - new Date(iso).getTime() <= days * 86400_000

const useStaff = () => {
  const agents = useAdminStore(s => s.agents)
  return useMemo(() => agents.filter(a => a.role !== 'user' && a.isActive !== false && a.is_active !== false), [agents])
}

export function ManagerTabs() {
  const tab = ({ isActive }) =>
    `flex-1 h-14 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${isActive ? 'text-indigo-600 dark:text-indigo-400' : 't-muted'}`
  return (
    <nav aria-label="Manager" className="flex border-t border-glass flex-shrink-0" style={{ background: 'var(--c-app-bg)' }}>
      <NavLink to="/tech" end className={tab}><Home size={18} />Home</NavLink>
      <NavLink to="/tech/tickets" className={tab}><Ticket size={18} />Tickets</NavLink>
      <NavLink to="/tech/team" className={tab}><Users size={18} />Team</NavLink>
      <NavLink to="/tech/reports" className={tab}><BarChart3 size={18} />Reports</NavLink>
    </nav>
  )
}

function Header({ title }) {
  const { fetchTickets, loading } = useTicketStore()
  return (
    <div className="flex items-center gap-2">
      <h1 className="text-xl font-bold t-main flex-1">{title}</h1>
      <button type="button" onClick={() => fetchTickets()} aria-label="Refresh"
        className="w-11 h-11 rounded-xl border border-glass flex items-center justify-center t-muted">
        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
      </button>
    </div>
  )
}

function Figure({ value, label, tone, to }) {
  const colour = tone === 'bad' ? 'text-rose-600 dark:text-rose-400' : tone === 'warn' ? 'text-amber-600 dark:text-amber-400'
    : tone === 'good' ? 'text-emerald-600 dark:text-emerald-400' : 't-main'
  const body = (
    <>
      <span className={`block text-2xl font-bold ${colour}`}>{value}</span>
      <span className="block text-xs t-muted">{label}</span>
    </>
  )
  return to ? <a href={to} className="glass-card p-3 block">{body}</a> : <div className="glass-card p-3">{body}</div>
}

/** Choose who takes the ticket. Each name shows how much that person already has open. */
function AssignSheet({ ticket, onClose }) {
  const staff = useStaff()
  const { tickets, updateTicket } = useTicketStore()
  const { addToast } = useUiStore()
  const [saving, setSaving] = useState(null)

  useEffect(() => {
    window.__closeSheet = onClose   // the app's Back button closes the list first
    return () => { delete window.__closeSheet }
  }, [onClose])

  const load = (id) => tickets.filter(t => isOpen(t) && t.assignee === String(id)).length

  const assign = async (person) => {
    setSaving(person.id)
    try {
      await updateTicket(ticket._uuid, { assignee: String(person.id) })
      addToast(`${ticket.id} assigned to ${person.name}`, 'success')
      onClose()
    } catch (e) {
      addToast(e.message || 'Could not assign the ticket', 'error')
      setSaving(null)
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50" onClick={onClose}>
      <div role="dialog" aria-label={`Assign ${ticket.id}`} onClick={e => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[75vh] overflow-y-auto rounded-t-2xl p-4" style={{ background: 'var(--c-app-bg)' }}>
        <div className="flex items-start gap-2 mb-2">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold t-main">Assign {ticket.id}</p>
            <p className="text-xs t-muted truncate">{ticket.subject}</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="w-11 h-11 flex items-center justify-center t-muted"><X size={18} /></button>
        </div>
        <ul className="flex flex-col gap-1.5">
          {[...staff].sort((a, b) => load(a.id) - load(b.id)).map(person => (
            <li key={person.id}>
              <button type="button" disabled={!!saving} onClick={() => assign(person)}
                className="w-full h-12 px-3 rounded-xl border border-glass flex items-center gap-2 text-start disabled:opacity-50">
                <span className="flex-1 truncate text-sm font-semibold t-main">{person.name}</span>
                {String(ticket.assignee) === String(person.id) && <Check size={15} className="text-emerald-500" aria-label="assigned now" />}
                {saving === person.id ? <Loader2 size={15} className="animate-spin" /> : <span className="text-xs t-muted">{load(person.id)} open</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function ActionCard({ ticket, onAssign }) {
  const { openModal } = useUiStore()
  const staff = useStaff()
  const sla = getSlaInfo(ticket)
  const owner = staff.find(a => String(a.id) === ticket.assignee)
  return (
    <li className="glass-card p-3 flex items-center gap-3">
      <button type="button" className="flex-1 min-w-0 text-start" onClick={() => openModal('ticket', ticket)}>
        <span className="flex items-center gap-2">
          <span className="font-mono text-[11px] t-sub">{ticket.id}</span>
          <PriorityBadge priority={ticket.priority} />
        </span>
        <span className="block text-sm font-semibold t-main mt-1 line-clamp-2 break-words">{ticket.subject}</span>
        <span className="block text-[11px] mt-1 t-muted">
          {sla?.overdue && <span className="font-semibold text-rose-600 dark:text-rose-400">{sla.label} · </span>}
          {owner ? owner.name : 'Unassigned'}
        </span>
      </button>
      <button type="button" onClick={() => onAssign(ticket)}
        className="h-11 px-3 rounded-xl border border-indigo-500/40 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
        {owner ? 'Reassign' : 'Assign'}
      </button>
    </li>
  )
}

function Approvals() {
  const { pendingApprovals, decideApproval, fetchPendingApprovals } = useNotificationStore()
  const { addToast } = useUiStore()
  const [busy, setBusy] = useState(null)

  useEffect(() => { fetchPendingApprovals() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (!pendingApprovals.length) return null

  const decide = async (item, status) => {
    setBusy(item.approval_id)
    try {
      await decideApproval(item.ticket_uuid, item.approval_id, status)
      addToast(`${item.ticket_id} ${status}`, 'success')
    } catch (e) {
      addToast(e.message || 'Could not save the decision', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-bold t-main">Waiting for your approval ({pendingApprovals.length})</h2>
      {pendingApprovals.map(item => (
        <div key={item.approval_id} className="glass-card p-3">
          <p className="font-mono text-[11px] t-sub">{item.ticket_id}</p>
          <p className="text-sm font-semibold t-main break-words">{item.subject}</p>
          {item.note && <p className="text-xs t-muted mt-1 break-words">{item.note}</p>}
          <div className="grid grid-cols-2 gap-2 mt-2">
            <button type="button" disabled={busy === item.approval_id} onClick={() => decide(item, 'approved')}
              className="btn-primary h-11 text-sm font-semibold disabled:opacity-50">Approve</button>
            <button type="button" disabled={busy === item.approval_id} onClick={() => decide(item, 'rejected')}
              className="h-11 rounded-xl border border-glass text-sm font-semibold t-main disabled:opacity-50">Reject</button>
          </div>
        </div>
      ))}
    </section>
  )
}

export function ManagerHome() {
  const { tickets, loading, ticketsEverLoaded } = useTicketStore()
  const [assigning, setAssigning] = useState(null)
  const [all, setAll] = useState(false)

  const open = tickets.filter(isOpen)
  const overdue = open.filter(isOverdue).sort(urgentFirst)
  const unassigned = open.filter(t => !t.assignee).sort(urgentFirst)
  const needs = [...unassigned, ...overdue.filter(t => t.assignee)].sort(urgentFirst)
  const resolvedToday = tickets.filter(t => t.resolvedAt && new Date(t.resolvedAt).toDateString() === new Date().toDateString()).length

  if (!ticketsEverLoaded && loading) {
    return <div className="max-w-2xl mx-auto flex flex-col gap-3">{[0, 1, 2].map(i => <div key={i} className="glass-card h-24 animate-pulse" />)}</div>
  }

  return (
    <div className="max-w-2xl mx-auto flex flex-col gap-3">
      <Header title="Today" />
      <div className="grid grid-cols-2 gap-2">
        <Figure value={overdue.length} label="Overdue" tone={overdue.length ? 'bad' : undefined} />
        <Figure value={unassigned.length} label="Unassigned" tone={unassigned.length ? 'warn' : undefined} />
        <Figure value={open.length} label="Open" />
        <Figure value={resolvedToday} label="Resolved today" tone="good" />
      </div>
      <Approvals />
      <h2 className="text-sm font-bold t-main">Needs action ({needs.length})</h2>
      {!needs.length ? (
        <p className="glass-card p-6 text-center text-sm t-muted">Nothing is overdue or waiting for an owner.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {(all ? needs : needs.slice(0, 10)).map(t => <ActionCard key={t._uuid} ticket={t} onAssign={setAssigning} />)}
        </ul>
      )}
      {!all && needs.length > 10 && (
        <button type="button" onClick={() => setAll(true)} className="h-11 rounded-xl border border-glass text-sm t-muted">Show all {needs.length}</button>
      )}
      {assigning && <AssignSheet ticket={assigning} onClose={() => setAssigning(null)} />}
    </div>
  )
}

export function ManagerTeam() {
  const { tickets } = useTicketStore()
  const staff = useStaff()
  const [openId, setOpenId] = useState(null)
  const [assigning, setAssigning] = useState(null)

  const rows = staff.map(person => {
    const mine = tickets.filter(t => t.assignee === String(person.id))
    const open = mine.filter(isOpen).sort(urgentFirst)
    return { person, open, overdue: open.filter(isOverdue).length, resolved: mine.filter(t => within(t.resolvedAt, 7)).length }
  }).sort((a, b) => b.open.length - a.open.length)

  return (
    <div className="max-w-2xl mx-auto flex flex-col gap-2">
      <Header title="Team" />
      {!rows.length && <p className="glass-card p-6 text-center text-sm t-muted">No technicians found.</p>}
      {rows.map(({ person, open, overdue, resolved }) => (
        <div key={person.id} className="flex flex-col gap-2">
          <button type="button" aria-expanded={openId === person.id} onClick={() => setOpenId(openId === person.id ? null : person.id)}
            className="glass-card p-3 flex items-center gap-3 text-start">
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold t-main truncate">{person.name}</span>
              <span className="block text-xs t-muted">
                {open.length} open
                {overdue > 0 && <span className="text-rose-600 dark:text-rose-400"> · {overdue} overdue</span>}
                {' '}· {resolved} resolved in 7 days
              </span>
            </span>
            {openId === person.id ? <ChevronDown size={16} className="t-muted" /> : <ChevronRight size={16} className="t-muted" />}
          </button>
          {openId === person.id && (
            <ul className="flex flex-col gap-2 ps-3">
              {open.length ? open.map(t => <ActionCard key={t._uuid} ticket={t} onAssign={setAssigning} />)
                : <li className="text-xs t-muted">No open tickets.</li>}
            </ul>
          )}
        </div>
      ))}
      {assigning && <AssignSheet ticket={assigning} onClose={() => setAssigning(null)} />}
    </div>
  )
}

function Bars({ title, rows }) {
  const most = Math.max(1, ...rows.map(r => r.count))
  return (
    <section className="glass-card p-3">
      <h2 className="text-sm font-bold t-main mb-2">{title}</h2>
      {!rows.length && <p className="text-xs t-muted">Nothing in this period.</p>}
      {rows.map(r => (
        <div key={r.name} className="mb-2 last:mb-0">
          <div className="flex justify-between text-xs"><span className="t-main truncate">{r.name}</span><span className="t-muted">{r.count}</span></div>
          <div className="h-1.5 rounded bg-black/5 dark:bg-white/10 mt-1">
            <div className="h-1.5 rounded bg-indigo-500" style={{ width: `${(r.count / most) * 100}%` }} />
          </div>
        </div>
      ))}
    </section>
  )
}

const top = (items, nameOf) => {
  const counts = new Map()
  items.forEach(item => { const name = nameOf(item); counts.set(name, (counts.get(name) || 0) + 1) })
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 6)
}

export function ManagerReports() {
  const { tickets } = useTicketStore()
  const categories = useAdminStore(s => s.categories)
  const staff = useStaff()
  const [days, setDays] = useState(7)

  const raised = tickets.filter(t => within(t.created, days))
  const resolved = tickets.filter(t => within(t.resolvedAt, days))
  const timed = resolved.filter(t => t.slaDueTime)
  const met = timed.filter(t => new Date(t.resolvedAt) <= new Date(t.slaDueTime)).length
  const open = tickets.filter(isOpen)
  const merged = getMergedCategories(categories)
  const categoryName = (t) => { const c = merged.find(x => x.id === t.category); return c?.name || categoryLabel(t.category) || 'Other' }

  return (
    <div className="max-w-2xl mx-auto flex flex-col gap-3">
      <Header title="Reports" />
      <div role="group" aria-label="Period" className="grid grid-cols-2 gap-1.5">
        {[7, 30].map(n => (
          <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}
            className={`h-11 rounded-xl border text-xs font-semibold ${days === n ? 'border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400' : 'border-glass t-muted'}`}>
            Last {n} days
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Figure value={raised.length} label="Raised" />
        <Figure value={resolved.length} label="Resolved" tone="good" />
        <Figure value={timed.length ? `${Math.round((met / timed.length) * 100)}%` : '–'} label="Resolved within SLA" />
        <Figure value={open.filter(isOverdue).length} label="Overdue now" tone={open.some(isOverdue) ? 'bad' : undefined} />
      </div>
      <Bars title="Raised, by category" rows={top(raised, categoryName)} />
      <Bars title="Resolved, by technician" rows={top(resolved, t => staff.find(a => String(a.id) === t.assignee)?.name || 'Unassigned')} />
      <Bars title="Open now, by priority" rows={top(open, t => t.priority.charAt(0).toUpperCase() + t.priority.slice(1))} />
      <p className="text-[11px] t-muted">Last change {timeAgo(tickets.reduce((a, t) => (t.updated > a ? t.updated : a), ''))}. <Link to="/tech/tickets" className="underline">See the tickets</Link></p>
    </div>
  )
}
