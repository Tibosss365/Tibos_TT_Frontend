import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { HandMetal, Loader2, Plus, RefreshCw, Search } from 'lucide-react'
import { useTicketStore } from '../stores/ticketStore'
import { useUserStore } from '../stores/userStore'
import { useUiStore } from '../stores/uiStore'
import { useAdminStore } from '../stores/adminStore'
import { PriorityBadge, StatusBadge } from '../components/ui/Badge'
import { getSlaInfo, timeAgo } from '../utils/ticketUtils'

const PRIORITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 }
const TABS = [
  { key: 'mine',       label: 'My tickets', empty: 'No open tickets are assigned to you.' },
  { key: 'unassigned', label: 'Unassigned', empty: 'Nothing is waiting to be picked up.' },
  { key: 'open',       label: 'All open',   empty: 'There are no open tickets.' },
]
const PAGE = 50

const isOpen = (t) => t.status !== 'resolved' && t.status !== 'closed'

/** The technician's phone screen: open tickets as cards, most urgent first. */
export default function TechHome() {
  const { tickets, loading, ticketsEverLoaded, fetchTickets, updateTicket } = useTicketStore()
  const me = useUserStore(s => s.currentUser)
  const { openModal, addToast } = useUiStore()
  const agents = useAdminStore(s => s.agents)
  const [tab, setTab] = useState('mine')
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [claiming, setClaiming] = useState(null)

  const lists = useMemo(() => {
    const open = tickets.filter(isOpen).sort((a, b) =>
      (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9)
      || String(b.updated).localeCompare(String(a.updated)))
    return {
      mine: open.filter(t => t.assignee === String(me?.id)),
      unassigned: open.filter(t => !t.assignee),
      open,
    }
  }, [tickets, me?.id])

  const words = search.trim().toLowerCase()
  const found = words
    ? lists[tab].filter(t => [t.id, t.subject, t.submitter, t.company].some(v => (v || '').toLowerCase().includes(words)))
    : lists[tab]

  const pickUp = async (ticket) => {
    const agent = agents.find(a => String(a.id) === String(me?.id)) || agents.find(a => a.username === me?.username)
    setClaiming(ticket._uuid)
    try {
      await updateTicket(ticket._uuid, { assignee: String(agent?.id || me.id) })
      addToast(`${ticket.id} assigned to you`, 'success')
    } catch (e) {
      addToast(e.message || 'Could not pick up the ticket', 'error')
    } finally {
      setClaiming(null)
    }
  }

  const waiting = !ticketsEverLoaded && loading

  return (
    <div className="max-w-2xl mx-auto flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <h1 className="text-xl font-bold t-main flex-1">Tickets</h1>
        <button type="button" onClick={() => fetchTickets()} aria-label="Refresh"
          className="w-11 h-11 rounded-xl border border-glass flex items-center justify-center t-muted">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
        <Link to="/tickets/new" className="btn-primary h-11 px-4 flex items-center gap-1.5 text-sm font-semibold">
          <Plus size={16} /> New
        </Link>
      </div>

      <div role="tablist" aria-label="Which tickets" className="grid grid-cols-3 gap-1.5">
        {TABS.map(t => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
            onClick={() => { setTab(t.key); setShown(PAGE) }}
            className={`h-11 rounded-xl border text-xs font-semibold ${tab === t.key
              ? 'border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400' : 'border-glass t-muted'}`}>
            {t.label} <span className="opacity-70">{lists[t.key].length}</span>
          </button>
        ))}
      </div>

      <label className="relative block">
        <Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 t-muted" />
        <input type="search" value={search} onChange={e => { setSearch(e.target.value); setShown(PAGE) }}
          placeholder="Number, subject, name or company" aria-label="Search tickets"
          className="glass-input w-full h-11 ps-9 text-sm" />
      </label>

      {waiting ? (
        [0, 1, 2].map(i => <div key={i} className="glass-card h-28 animate-pulse" />)
      ) : !found.length ? (
        <p className="glass-card p-6 text-center text-sm t-muted">
          {words ? 'No ticket matches the search.' : TABS.find(t => t.key === tab).empty}
        </p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {found.slice(0, shown).map(ticket => {
            const sla = getSlaInfo(ticket)
            return (
              <li key={ticket._uuid} className="glass-card p-3">
                <button type="button" className="w-full text-start" onClick={() => openModal('ticket', ticket)}>
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-[11px] t-sub">{ticket.id}</span>
                    <PriorityBadge priority={ticket.priority} />
                    {sla && !sla.done && (
                      <span className={`ms-auto text-[11px] font-semibold ${sla.overdue ? 'text-rose-600 dark:text-rose-400' : sla.warning ? 'text-amber-600 dark:text-amber-400' : 't-muted'}`}>
                        {sla.label}
                      </span>
                    )}
                  </span>
                  <span className="block text-[15px] font-semibold t-main mt-1.5 line-clamp-2 break-words">{ticket.subject}</span>
                  <span className="block text-xs t-muted mt-1 truncate">
                    {[ticket.submitter, ticket.company].filter(Boolean).join(' · ')}
                  </span>
                  <span className="flex items-center gap-2 mt-2">
                    <StatusBadge status={ticket.status} />
                    <span className="text-[11px] t-sub ms-auto">{timeAgo(ticket.updated)}</span>
                  </span>
                </button>
                {!ticket.assignee && (
                  <button type="button" disabled={claiming === ticket._uuid} onClick={() => pickUp(ticket)}
                    className="mt-2 w-full h-11 rounded-xl border border-indigo-500/40 text-sm font-semibold text-indigo-600 dark:text-indigo-400 flex items-center justify-center gap-2 disabled:opacity-50">
                    {claiming === ticket._uuid ? <Loader2 size={15} className="animate-spin" /> : <HandMetal size={15} />}
                    Pick up
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {found.length > shown && (
        <button type="button" onClick={() => setShown(n => n + PAGE)} className="h-11 rounded-xl border border-glass text-sm t-muted">
          Show more ({found.length - shown})
        </button>
      )}
    </div>
  )
}
