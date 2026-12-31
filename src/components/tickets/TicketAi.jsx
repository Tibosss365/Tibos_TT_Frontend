import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { api } from '../../api/client'
import { useTicketStore } from '../../stores/ticketStore'
import { useAdminStore } from '../../stores/adminStore'
import { useUiStore } from '../../stores/uiStore'
import { getMergedCategories, getSubcategoriesForCategory, getTicketSubcategory } from '../../utils/ticketUtils'

const ACTIONS = [
  { key: 'summarize',      label: 'Summarize' },
  { key: 'suggest-reply',  label: 'Draft reply' },
  { key: 'suggest-fields', label: 'Suggest category & priority' },
]

const outline = 'flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-glass text-[11px] font-semibold t-main hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40'

/** AI drafts for the technician. Nothing is saved or sent until they choose to. */
export default function TicketAi({ ticket, onUseReply }) {
  const { updateTicket } = useTicketStore()
  const categories = useAdminStore(s => s.categories)
  const { addToast } = useUiStore()
  const [busy, setBusy] = useState(null)
  const [results, setResults] = useState({})
  const [error, setError] = useState('')

  const merged = getMergedCategories(categories)

  const run = async (key) => {
    setBusy(key)
    setError('')
    try {
      const body = key === 'suggest-fields'
        ? { categories: merged.map(c => ({ id: c.id, name: c.name, subcategories: getSubcategoriesForCategory(c.id) })) }
        : {}
      const data = await api.post(`/tickets/${ticket._uuid}/ai/${key}`, body)
      setResults(r => ({ ...r, [key]: data }))
    } catch (e) {
      setError(e.message || 'The AI request failed.')
    } finally {
      setBusy(null)
    }
  }

  const summary = results.summarize
  const reply = results['suggest-reply']?.reply
  const fields = results['suggest-fields']

  const apply = async () => {
    const changes = {}
    if (fields.priority) changes.priority = fields.priority
    if (fields.category) {
      changes.category = fields.category
      // A subcategory belongs to its category, so never keep one from the old category.
      changes.subcategory = fields.subcategory
        || (fields.category === ticket.category ? getTicketSubcategory(ticket) : '')
    }
    setBusy('apply')
    try {
      await updateTicket(ticket._uuid, changes)
      addToast('Ticket updated', 'success')
      setResults(r => ({ ...r, 'suggest-fields': null }))
    } catch (e) {
      addToast(e.message || 'Could not update the ticket', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-label="AI assistant" className="glass-card p-4">
      <h3 className="text-sm font-bold t-main">AI assistant</h3>
      <p className="text-[11px] t-muted mt-0.5 mb-3">Drafts for you to check. Nothing is sent automatically.</p>

      <div className="flex flex-col gap-1.5">
        {ACTIONS.map(a => (
          <button key={a.key} type="button" className={outline} disabled={!!busy} onClick={() => run(a.key)}>
            {busy === a.key && <Loader2 size={12} className="animate-spin" />}
            {a.label}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="mt-3 text-[11px] text-rose-600 dark:text-rose-400">{error}</p>}

      <div aria-live="polite">
        {summary && (
          <div className="mt-3 pt-3 border-t border-glass text-xs t-main leading-relaxed">
            <p>{summary.summary}</p>
            {summary.key_points?.length > 0 && (
              <ul className="list-disc ps-4 mt-1.5 t-sub">
                {summary.key_points.map((p, i) => <li key={i}>{p}</li>)}
              </ul>
            )}
          </div>
        )}

        {reply && (
          <div className="mt-3 pt-3 border-t border-glass">
            <p className="text-xs t-main whitespace-pre-wrap break-words max-h-48 overflow-y-auto">{reply}</p>
            <button type="button" className={`${outline} mt-2 w-full`} onClick={() => onUseReply(reply)}>
              Put in reply box
            </button>
          </div>
        )}

        {fields && (
          <div className="mt-3 pt-3 border-t border-glass text-xs t-main">
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="t-muted">Category</dt>
              <dd>{merged.find(c => c.id === fields.category)?.name || 'No suggestion'}</dd>
              <dt className="t-muted">Subcategory</dt>
              <dd>{fields.subcategory || 'No suggestion'}</dd>
              <dt className="t-muted">Priority</dt>
              <dd className="capitalize">{fields.priority || 'No suggestion'}</dd>
            </dl>
            {fields.reason && <p className="mt-1.5 text-[11px] t-muted">{fields.reason}</p>}
            {(fields.category || fields.priority) && (
              <button type="button" className={`${outline} mt-2 w-full`} disabled={!!busy} onClick={apply}>
                {busy === 'apply' && <Loader2 size={12} className="animate-spin" />}
                Apply to ticket
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
