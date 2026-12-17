import { useEffect, useState } from 'react'
import { BookOpen, ChevronDown, ChevronRight, ExternalLink, ListChecks, Send } from 'lucide-react'
import { api } from '../../api/client'
import { useTicketStore } from '../../stores/ticketStore'
import { useUiStore } from '../../stores/uiStore'

/** Knowledge articles that fit this ticket, for the technician working on it. */
export default function SuggestedArticles({ ticket }) {
  const { addTasks, fetchTicket } = useTicketStore()
  const { addToast } = useUiStore()
  const [articles, setArticles] = useState([])
  const [open, setOpen] = useState(true)
  const [confirming, setConfirming] = useState(null)   // article waiting for "yes, send"
  const [busy, setBusy] = useState(null)

  useEffect(() => {
    let current = true
    setArticles([])
    setConfirming(null)
    // Nothing to show is the normal state until articles are written, so failures stay quiet.
    api.get(`/kb/tickets/${ticket._uuid}/suggestions`)
      .then(list => { if (current) setArticles(Array.isArray(list) ? list : []) })
      .catch(() => {})
    return () => { current = false }
  }, [ticket._uuid, ticket.subject])

  if (!articles.length) return null

  const send = async (article) => {
    setBusy(article.id)
    try {
      const result = await api.post(`/kb/tickets/${ticket._uuid}/articles/${article.id}/send`, {})
      addToast(`Article sent to ${result.sent_to}`, 'success')
      setConfirming(null)
      await fetchTicket(ticket._uuid)
    } catch (e) {
      addToast(e.message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const addSteps = async (article) => {
    const have = new Set((ticket.tasks || []).map(t => t.title))
    const titles = article.steps.filter(step => !have.has(step))
    if (!titles.length) return addToast('These steps are already in Tasks', 'success')
    setBusy(article.id)
    try {
      await addTasks(ticket.id, titles)
      addToast(`${titles.length} steps added to Tasks`, 'success')
    } catch {
      addToast('Could not add the steps', 'error')
    } finally {
      setBusy(null)
    }
  }

  const action = 'btn-ghost flex items-center gap-1.5 px-2 py-1 text-[11px] disabled:opacity-40'

  return (
    <div className="p-4 border-b border-glass">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="w-full flex items-center gap-1.5 text-[10px] font-bold t-sub uppercase tracking-wider">
        <BookOpen size={12} /> Suggested articles ({articles.length})
        {open ? <ChevronDown size={12} className="ml-auto" /> : <ChevronRight size={12} className="ml-auto" />}
      </button>

      {open && (
        <ul className="mt-3 flex flex-col gap-3">
          {articles.map(a => (
            <li key={a.id} className="border-b border-glass pb-3 last:border-0 last:pb-0">
              <a href={a.url || `/knowledge/article/${a.slug}`} target="_blank" rel="noreferrer"
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
                {a.title}{a.url && <ExternalLink size={11} className="inline ml-1 -mt-0.5" aria-label="opens in a new tab" />}
              </a>
              <p className="text-[11px] t-muted mt-1 leading-snug">{a.excerpt}</p>
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                {a.internal && (
                  <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 t-sub">Internal runbook</span>
                )}
                {a.steps.length > 1 && (
                  <button type="button" className={action} disabled={busy === a.id} onClick={() => addSteps(a)}>
                    <ListChecks size={12} /> Add {a.steps.length} steps to Tasks
                  </button>
                )}
                {!a.internal && ticket.email && confirming !== a.id && (
                  <button type="button" className={action} onClick={() => setConfirming(a.id)}>
                    <Send size={12} /> Send to customer
                  </button>
                )}
              </div>
              {confirming === a.id && (
                <div className="mt-2 flex flex-col gap-1.5">
                  <span className="text-[11px] t-main break-all">Email this article to {ticket.email}?</span>
                  <div className="flex gap-1.5">
                    <button type="button" className="btn-primary px-3 py-1 text-[11px] disabled:opacity-40" disabled={busy === a.id} onClick={() => send(a)}>
                      {busy === a.id ? 'Sending…' : 'Yes, send'}
                    </button>
                    <button type="button" className={action} onClick={() => setConfirming(null)}>Cancel</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
