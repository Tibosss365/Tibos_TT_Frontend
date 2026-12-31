import { useTicketStore } from '../../stores/ticketStore'
import { useUserStore } from '../../stores/userStore'
import { TICKET_VIEWS, filterByView } from '../../utils/ticketViews'

/** The ready-made lists beside All Tickets. They narrow together with the other filters. */
export default function TicketViews() {
  const { tickets, ticketsEverLoaded, filters, setFilter } = useTicketStore()
  const userId = useUserStore(s => s.currentUser?.id)

  const items = [{ key: '', label: 'All tickets' }, ...TICKET_VIEWS]
  return (
    <nav aria-label="Ticket views" className="glass-card p-2 w-full xl:w-52 flex-shrink-0 flex flex-row flex-wrap xl:flex-col gap-0.5">
      {items.map(v => {
        const active = (filters.view || '') === v.key
        return (
          <button key={v.key} type="button" aria-pressed={active} onClick={() => setFilter('view', v.key)}
            className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-xs text-start transition-colors ${
              active ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-bold' : 't-main hover:bg-black/5 dark:hover:bg-white/5'}`}>
            <span>{v.label}</span>
            {/* Counts wait for the full download, so they are never too low. */}
            <span className="tabular-nums t-sub min-w-[2ch] text-end">
              {ticketsEverLoaded ? (v.key ? filterByView(tickets, v.key, userId) : tickets).length : '…'}
            </span>
          </button>
        )
      })}
    </nav>
  )
}
