import { useNavigate } from 'react-router-dom'
import { useTicketStore } from '../../stores/ticketStore'
import { useUserStore } from '../../stores/userStore'
import { useUiStore } from '../../stores/uiStore'
import { filterByView } from '../../utils/ticketViews'
import { getSlaInfo } from '../../utils/ticketUtils'
import { PriorityBadge } from '../ui/Badge'

const TILES = [
  { view: 'my-open',    label: 'My open tickets', hint: 'Assigned to you' },
  { view: 'my-overdue', label: 'Overdue',         hint: 'Yours, past the fix time', bad: true },
  { view: 'my-today',   label: 'Due today',       hint: 'Deadline later today' },
  { view: 'unassigned', label: 'Unassigned',      hint: 'Waiting for an owner' },
]

const dueTime = t => (t.slaDueTime ? new Date(t.slaDueTime).getTime() : Infinity)

/** The technician's own work, at the top of the Dashboard. */
export default function TodayCard() {
  const { tickets, ticketsEverLoaded, resetFilters, setFilter } = useTicketStore()
  const userId = useUserStore(s => s.currentUser?.id)
  const openModal = useUiStore(s => s.openModal)
  const navigate = useNavigate()

  const open = view => {
    resetFilters()
    setFilter('view', view)
    navigate('/tickets')
  }
  const first = filterByView(tickets, 'my-open', userId).sort((a, b) => dueTime(a) - dueTime(b)).slice(0, 4)

  return (
    <section aria-labelledby="today-title" className="glass-card p-4 sm:p-5">
      <h2 id="today-title" className="text-base font-bold t-main">Today</h2>
      <p className="text-xs t-muted mt-0.5">Your work at a glance. Click a number to see the tickets.</p>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-3">
        {TILES.map(tile => {
          const count = filterByView(tickets, tile.view, userId).length
          return (
            <button key={tile.view} type="button" onClick={() => open(tile.view)}
              className="glass-card p-3 text-start hover:border-indigo-500 transition-colors">
              <span className="block text-xs t-main">{tile.label}</span>
              <span className={`block text-3xl font-bold tabular-nums my-0.5 ${tile.bad && count ? 'text-rose-600 dark:text-rose-400' : 't-main'}`}>
                {ticketsEverLoaded ? count : '…'}
              </span>
              <span className="block text-[11px] t-sub">{tile.hint}</span>
            </button>
          )
        })}
      </div>

      <h3 className="text-xs t-sub mt-4">Needs your attention first</h3>
      {first.length === 0 ? (
        <p className="text-xs t-muted mt-2">{ticketsEverLoaded ? 'Nothing is assigned to you right now.' : 'Loading your tickets…'}</p>
      ) : (
        <ul className="mt-1">
          {first.map(t => (
            <li key={t._uuid} className="border-t border-glass first:border-0">
              <button type="button" onClick={() => openModal('ticket', t)}
                className="w-full flex items-center gap-3 py-2 text-start hover:bg-black/5 dark:hover:bg-white/5 rounded-md">
                <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">{t.id}</span>
                <span className="text-xs t-main truncate min-w-0 flex-1">{t.subject}</span>
                <PriorityBadge priority={t.priority} />
                <span className="text-[11px] t-sub whitespace-nowrap">{getSlaInfo(t)?.label || ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
