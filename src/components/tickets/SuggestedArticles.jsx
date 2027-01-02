import { useEffect, useState } from 'react'
import { BookOpen, ChevronDown, ChevronRight, ExternalLink, Info, ListChecks, Send } from 'lucide-react'
import { api } from '../../api/client'
import { useTicketStore } from '../../stores/ticketStore'
import { useUserStore } from '../../stores/userStore'
import { useUiStore } from '../../stores/uiStore'

// One search about the ticket, started when `run` is true: what came back, or why it did not
function useSearch(path, subject, run) {
  const [result, setResult] = useState(null)   // null while searching
  const [problem, setProblem] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!run) return
    let current = true
    setResult(null)
    setProblem('')
    api.post(path, {})
      .then(found => { if (current) setResult(found) })
      .catch(e => { if (current) setProblem(e?.message || 'unknown error') })
    return () => { current = false }
  }, [path, subject, run, attempt])

  return { result, problem, retry: () => setAttempt(n => n + 1) }
}

function FoundPages({ search, empty }) {
  const { result, problem, retry } = search
  if (problem) return (
    <div className="text-[11px] t-muted mt-1.5 leading-snug">
      <p>Search did not work: {problem}</p>
      <button type="button" onClick={retry} className="underline mt-1">Try again</button>
    </div>
  )
  if (!result) return <p className="text-[11px] t-muted mt-1.5">Searching…</p>
  if (!result.articles?.length) return <p className="text-[11px] t-muted mt-1.5">{empty}</p>
  return (
    <>
      {result.summary && <p className="text-[11px] t-main mt-1.5 leading-snug whitespace-pre-wrap break-words">{result.summary}</p>}
      <ul className="flex flex-col gap-1.5 mt-2">
        {result.articles.filter(a => /^https?:\/\//i.test(a.url)).map(a => (
          <li key={a.url} className="text-xs break-words">
            <a href={a.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
              {a.title}<ExternalLink size={11} className="inline ml-1 -mt-0.5" aria-label="opens in a new tab" />
            </a>
            <span className="block text-[10px] t-muted break-all">{a.community ? 'Community answer' : new URL(a.url).hostname}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

/** Pages on the web about the ticket's problem. Microsoft's search is free and runs by itself;
 *  the AI search of the whole web costs money, so it waits for a click. */
function WebArticles({ ticketUuid, subject }) {
  const [askedAi, setAskedAi] = useState(false)
  const free = useSearch(`/tickets/${ticketUuid}/ai/learn-articles`, subject, true)
  const ai = useSearch(`/tickets/${ticketUuid}/ai/web-articles`, subject, askedAi)
  const heading = 'text-[10px] font-bold t-sub uppercase tracking-wider'

  return (
    <section aria-label="From the web" aria-live="polite" className="mt-3 pt-3 border-t border-glass">
      <h4 className={heading}>From Microsoft Learn</h4>
      <FoundPages search={free} empty="No Microsoft article found for this subject." />
      {free.result?.ai_available && !askedAi && (
        <button type="button" onClick={() => setAskedAi(true)}
          className="mt-2 px-2.5 py-1 rounded-md border border-glass text-[11px] t-main hover:bg-black/5 dark:hover:bg-white/10">
          Search the whole web with AI
        </button>
      )}
      {askedAi && (
        <div className="mt-3">
          <h4 className={heading}>From the web (AI)</h4>
          <FoundPages search={ai} empty="No web article found for this ticket." />
          <p className="text-[10px] t-muted mt-2">AI web search. Check it before you pass it on.</p>
        </div>
      )}
    </section>
  )
}

/** Knowledge articles that fit this ticket, for the technician working on it. */
// variant "panel": compact box in the side column. "card": the full card shown beside the reply box.
export default function SuggestedArticles({ ticket, variant = 'panel' }) {
  const card = variant === 'card'
  const { addTasks, fetchTicket } = useTicketStore()
  const { addToast } = useUiStore()
  const isAdmin = useUserStore(s => s.currentUser?.role === 'admin')
  const [articles, setArticles] = useState([])
  const [status, setStatus] = useState('loading')   // loading | ok | error
  const [problem, setProblem] = useState('')
  const [open, setOpen] = useState(true)
  const [confirming, setConfirming] = useState(null)   // article waiting for "yes, send"
  const [busy, setBusy] = useState(null)

  useEffect(() => {
    let current = true
    setArticles([])
    setConfirming(null)
    setStatus('loading')
    api.get(`/kb/tickets/${ticket._uuid}/suggestions`)
      .then(list => { if (current) { setArticles(Array.isArray(list) ? list : []); setStatus('ok') } })
      .catch(e => { if (current) { setProblem(e?.message || 'unknown error'); setStatus('error') } })
    return () => { current = false }
  }, [ticket._uuid, ticket.subject])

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
  const outline = 'flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-glass text-[11px] t-main hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40'

  const web = !['resolved', 'closed'].includes(ticket.status) && (
    <WebArticles key={ticket._uuid} ticketUuid={ticket._uuid} subject={ticket.subject} />
  )

  // The card is always there for staff, so "nothing found" never looks like "feature missing".
  const notice = status === 'loading' ? 'Looking for articles…'
    : status === 'error' ? `Could not load suggestions (${problem}).`
    : 'No articles match this ticket yet.'
  const list = !articles.length ? (
    <div className={`text-[11px] t-muted leading-snug ${card ? '' : 'mt-3'}`}>
      <p>{notice}</p>
      {status === 'ok' && isAdmin && (
        <p className="mt-1.5">Add the Microsoft help links from the <a href="/knowledge" target="_blank" rel="noreferrer" className="underline text-indigo-600 dark:text-indigo-400">Knowledge page</a> (Add Microsoft articles).</p>
      )}
    </div>
  ) : (
    <ul className={`flex flex-col ${card ? 'gap-0' : 'mt-3 gap-3'}`}>
      {articles.map(a => (
        <li key={a.id} className={card ? 'py-3 border-b border-glass last:border-0 last:pb-0 first:pt-0' : 'border-b border-glass pb-3 last:border-0 last:pb-0'}>
          <a href={a.url || `/knowledge/article/${a.slug}`} target="_blank" rel="noreferrer"
            className={`font-semibold text-indigo-600 dark:text-indigo-400 ${card ? 'text-[13px] underline underline-offset-2' : 'text-xs hover:underline'}`}>
            {a.title}{a.url && <ExternalLink size={11} className="inline ml-1 -mt-0.5" aria-label="opens in a new tab" />}
          </a>
          <p className={`t-muted mt-1 leading-snug ${card ? 'text-[11px] line-clamp-4' : 'text-[11px]'}`}>{a.excerpt}</p>
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            {a.internal && (
              <span title="Staff only: it is never sent to a customer"
                className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 t-sub">
                Internal runbook <Info size={11} />
              </span>
            )}
            {a.steps.length > 1 && (
              <button type="button" className={card ? outline : action} disabled={busy === a.id} onClick={() => addSteps(a)}>
                <ListChecks size={12} /> Add {a.steps.length} steps to Tasks
              </button>
            )}
            {!a.internal && ticket.email && confirming !== a.id && (
              <button type="button" className={card ? outline : action} onClick={() => setConfirming(a.id)}>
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
                <button type="button" className={card ? outline : action} onClick={() => setConfirming(null)}>Cancel</button>
              </div>
            </div>
          )}
        </li>
      ))}
    </ul>
  )

  if (card) {
    return (
      <aside aria-label="Suggested articles" className="glass-card w-full xl:w-72 flex-shrink-0 p-4">
        <h3 className="text-sm font-bold t-main mb-3">Suggested articles</h3>
        {list}
        {web}
      </aside>
    )
  }

  return (
    <div className="p-4 border-b border-glass">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="w-full flex items-center gap-1.5 text-[10px] font-bold t-sub uppercase tracking-wider">
        <BookOpen size={12} /> Suggested articles{status === 'ok' ? ` (${articles.length})` : ''}
        {open ? <ChevronDown size={12} className="ml-auto" /> : <ChevronRight size={12} className="ml-auto" />}
      </button>
      {open && list}
      {open && web}
    </div>
  )
}
