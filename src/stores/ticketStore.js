import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { api, normalizeTicket } from '../api/client'
import { filterByView } from '../utils/ticketViews'
import { useUserStore } from './userStore'

// Clean up legacy bloated tickets payload from localStorage to immediately free storage quota
try {
  const legacy = localStorage.getItem('helpdesk-tickets')
  if (legacy && (legacy.includes('"tickets"') || legacy.length > 5000)) {
    localStorage.removeItem('helpdesk-tickets')
  }
} catch (_) {}

const safeTicketStorage = {
  getItem: (name) => {
    try {
      const raw = localStorage.getItem(name)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  },
  setItem: (name, value) => {
    try {
      localStorage.setItem(name, JSON.stringify(value))
    } catch (e) {
      console.warn('[ticketStore] Storage quota exceeded or unavailable:', e)
      try {
        localStorage.removeItem(name)
      } catch (_) {}
    }
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name)
    } catch (_) {}
  },
}

const TICKET_CACHE_TTL = 12 * 60 * 60 * 1000

function ticketCacheKey() {
  try {
    const userState = JSON.parse(localStorage.getItem('helpdesk-user') || '{}')?.state
    const userId = userState?.currentUser?.id || 'anonymous'
    return `helpdesk-ticket-snapshot:${userId}`
  } catch {
    return 'helpdesk-ticket-snapshot:anonymous'
  }
}

function readTicketSnapshot() {
  try {
    const cached = JSON.parse(sessionStorage.getItem(ticketCacheKey()) || 'null')
    if (!cached || Date.now() - cached.savedAt > TICKET_CACHE_TTL || !Array.isArray(cached.items)) return []
    return cached.items.map(normalizeTicket)
  } catch {
    return []
  }
}

function saveTicketSnapshot(tickets) {
  try {
    const sorted = [...tickets].sort((a, b) => new Date(b.created || 0) - new Date(a.created || 0))
    for (let size = Math.min(75, sorted.length); size > 0; size = Math.floor(size / 2)) {
      const items = sorted.slice(0, size).map(ticket => ({
        ...ticket,
        description: (ticket.description || '').slice(0, 1500),
        attachments: [],
        _detail: false,   // the cached copy is shortened — never treat it as full detail
      }))
      try {
        sessionStorage.setItem(ticketCacheKey(), JSON.stringify({ savedAt: Date.now(), items }))
        return
      } catch {
        // Reduce the snapshot until it fits the browser's session storage quota.
      }
    }
  } catch {
    // Caching is optional; live API loading continues if browser storage is unavailable.
  }
}

// Ticket lists carry no conversation and only a short description preview. When a
// ticket whose full detail was already loaded (an open ticket) is refreshed from
// a list, keep that detail instead of replacing it with the stripped-down copy —
// otherwise the open ticket's conversation vanishes and its description is cut
// off a few seconds after it is opened.
function keepLoadedDetail(fresh, old) {
  if (!old?._detail) return fresh
  return { ...fresh, timeline: old.timeline, attachments: old.attachments, description: old.description, _detail: true }
}

// "Time to resolve" filter — only resolved/closed tickets can match.
// key "1-2" = at least 1 h and under 2 h; "24+" = 24 h or more; a plain number
// (saved by an earlier version) = more than that many hours.
function inHoursRange(hours, key) {
  let m = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(key)
  if (m) return hours >= Number(m[1]) && hours < Number(m[2])
  m = /^(\d+(?:\.\d+)?)\+$/.exec(key)
  if (m) return hours >= Number(m[1])
  return hours > Number(key)
}
const isDone = (ticket) => ['resolved', 'closed'].includes(ticket.status)

export function matchesResolveTime(ticket, key) {
  if (!key) return true
  if (!ticket.resolvedAt || !isDone(ticket)) return false
  return inHoursRange((new Date(ticket.resolvedAt).getTime() - new Date(ticket.created).getTime()) / 3600000, key)
}

// "Open for" filter — tickets NOT resolved/closed whose age (now − created) is in the range.
export function matchesOpenAge(ticket, key) {
  if (!key) return true
  if (isDone(ticket)) return false
  return inHoursRange((Date.now() - new Date(ticket.created).getTime()) / 3600000, key)
}

// "Resolved between" filter — resolved/closed tickets whose resolved time falls on those days
// (whole local days, both ends included).
export function matchesResolvedBetween(ticket, from, to) {
  if (!from && !to) return true
  if (!isDone(ticket)) return false
  const at = new Date(ticket.resolvedAt || ticket.updated)
  if (Number.isNaN(at.getTime())) return false
  if (from && at < new Date(from + 'T00:00:00')) return false
  if (to) { const end = new Date(to + 'T00:00:00'); end.setDate(end.getDate() + 1); if (at >= end) return false }
  return true
}

// Share an in-flight full refresh so bursts of live events do not start
// several identical paginated downloads at once.
let ticketsFetchPromise = null
let ticketsRefreshQueued = false

export const useTicketStore = create(
  persist(
    (set, get) => ({
      tickets: readTicketSnapshot(),
      myRequests: [],
      deletedTickets: [],
      loading: false,
      ticketsLoaded: false,
      // true once the first complete download of this visit has finished — until then
      // `tickets` may be only the small cached snapshot (newest 75), so counts built
      // from it (e.g. "unassigned available") are incomplete.
      ticketsEverLoaded: false,
      ticketsLoadError: null,
      filters: { view: '', status: '', priority: '', category: '', subcategory: '', type: '', sort: 'newest', search: '', assignee: '', dateFrom: '', dateTo: '', dateField: 'created', dashboardCard: '', dashboardSla: '', resolveTime: '', openAge: '', resolvedFrom: '', resolvedTo: '' },
      selectedIds: [],

      // ── API Methods ────────────────────────────────────────────────────────

      fetchTickets: async () => {
        if (ticketsFetchPromise) {
          ticketsRefreshQueued = true
          return ticketsFetchPromise
        }

        const fetchAllPages = async () => {
          // Keep any cached tickets visible while refreshing, then progressively
          // merge fresh pages into the list instead of waiting for all history.
          const hasExistingTickets = get().tickets.length > 0
          set({ loading: !hasExistingTickets, ticketsLoaded: false, ticketsLoadError: null })
          try {
            const firstPage = await api.get('/tickets?page=1&page_size=500')
            const pages = Math.max(1, Number(firstPage.pages) || 1)
            const pageData = [firstPage]
            const loadedTickets = new Map((firstPage.items || []).map(item => {
              const ticket = normalizeTicket(item)
              return [ticket._uuid, ticket]
            }))
            const publishLoadedPages = () => {
              const deletedIds = new Set(get().deletedTickets.map(ticket => ticket._uuid))
              const merged = new Map(get().tickets.filter(ticket => !deletedIds.has(ticket._uuid)).map(ticket => [ticket._uuid, ticket]))
              loadedTickets.forEach((ticket, id) => { if (!deletedIds.has(id)) merged.set(id, keepLoadedDetail(ticket, merged.get(id))) })
              const visibleTickets = [...merged.values()].sort(
                (a, b) => new Date(b.created || 0) - new Date(a.created || 0)
              )
              set({ tickets: visibleTickets, loading: false })
              saveTicketSnapshot(visibleTickets)
            }
            publishLoadedPages()

            // Fetch at most four pages concurrently to reduce latency without
            // flooding the API when an account has a large ticket history.
            for (let start = 2; start <= pages; start += 4) {
              const end = Math.min(start + 3, pages)
              const batch = await Promise.all(
                Array.from({ length: end - start + 1 }, (_, index) =>
                  api.get(`/tickets?page=${start + index}&page_size=500`)
                )
              )
              pageData.push(...batch)
              batch.flatMap(data => data.items || []).forEach(item => {
                const ticket = normalizeTicket(item)
                loadedTickets.set(ticket._uuid, ticket)
              })
              publishLoadedPages()
            }

            const deletedIds = new Set(get().deletedTickets.map(ticket => ticket._uuid))
            const previous = new Map(get().tickets.map(ticket => [ticket._uuid, ticket]))
            const allTickets = [...new Map(
              pageData
                .flatMap(data => (data.items || []).map(normalizeTicket))
                .filter(ticket => !deletedIds.has(ticket._uuid))
                .map(ticket => [ticket._uuid, keepLoadedDetail(ticket, previous.get(ticket._uuid))])
            ).values()]
            set({ tickets: allTickets, loading: false, ticketsLoaded: true, ticketsEverLoaded: true, ticketsLoadError: null })
            saveTicketSnapshot(allTickets)
          } catch (e) {
            console.error('fetchTickets error', e)
            set({ loading: false, ticketsLoaded: true, ticketsEverLoaded: true, ticketsLoadError: e?.message || 'Could not load ticket history.' })
          }
        }

        ticketsFetchPromise = fetchAllPages()
        try {
          await ticketsFetchPromise
        } finally {
          ticketsFetchPromise = null
          if (ticketsRefreshQueued) {
            ticketsRefreshQueued = false
            void get().fetchTickets()
          }
        }
      },

      fetchMyRequests: async () => {
        set({ loading: true })
        try {
          const data = await api.get('/tickets/my-requests?page_size=100')
          const items = (data.items || []).map(normalizeTicket)
          set({ myRequests: items, loading: false })
        } catch (e) {
          console.error('fetchMyRequests error', e)
          set({ loading: false })
        }
      },

      addTicket: async (formData) => {
        const customFieldData = {
          ...(formData.customFieldData || {}),
          ...(formData.subcategory ? { subcategory: formData.subcategory } : {}),
        }
        const body = {
          subject:           formData.subject,
          type:              formData.type || 'request',
          category:          formData.category,
          priority:          formData.priority,
          submitter_name:    formData.contactName || formData.submitter || '',
          company:           formData.company || '',
          contact_name:      formData.contactName || '',
          email:             formData.email || '',
          phone:             formData.phone || null,
          asset:             formData.asset || null,
          description:       formData.description,
          assignee_id:       formData.assignee || null,
          group_id:          formData.group_id || null,
          source:            formData.source || 'portal',
          tags:              formData.tags || [],
          custom_field_data: customFieldData,
          due_date:          formData.dueDate || null,
          // Only send owners when explicitly set on the form; omit otherwise so
          // the backend still auto-fills them from the company registry.
          ...(formData.owners && formData.owners.length ? { owners: formData.owners } : {}),
        }
        const data = await api.post('/tickets', body)
        const ticket = normalizeTicket(data)
        // For end-users, add to myRequests; for agents add to tickets
        set(s => ({
          tickets: [ticket, ...s.tickets],
          myRequests: [ticket, ...s.myRequests],
        }))
        return ticket
      },

      updateTicket: async (uuid, changes) => {
        const body = {}
        if (changes.subject      !== undefined) body.subject      = changes.subject
        if (changes.type         !== undefined) body.type         = changes.type
        if (changes.category     !== undefined) body.category     = changes.category
        if (changes.priority     !== undefined) body.priority     = changes.priority
        if (changes.status       !== undefined) body.status       = changes.status
        if (changes.assignee     !== undefined) {
          body.assignee_id = changes.assignee || null
        }
        if (changes.company      !== undefined) body.company      = changes.company
        if (changes.submitter    !== undefined) {
          body.contact_name = changes.submitter
          body.submitter_name = changes.submitter
        }
        if (changes.email        !== undefined) body.email        = changes.email
        if (changes.asset        !== undefined) body.asset        = changes.asset
        if (changes.description  !== undefined) body.description  = changes.description
        if (changes.resolution   !== undefined) body.resolution   = changes.resolution
        if (changes.holdReason   !== undefined) body.hold_reason  = changes.holdReason
        if (changes.resolutionCode !== undefined) body.resolution_code = changes.resolutionCode
        if (changes.group        !== undefined) body.group_id          = changes.group || null
        if (changes.source       !== undefined) body.source            = changes.source
        if (changes.tags         !== undefined) body.tags              = changes.tags
        if (changes.customFieldData !== undefined || changes.subcategory !== undefined) {
          const existingTicket = get().tickets.find(t => t._uuid === uuid)
          const mergedCustom = {
            ...(existingTicket?.customFieldData || {}),
            ...(changes.customFieldData || {}),
          }
          if (changes.subcategory !== undefined) {
            if (changes.subcategory) mergedCustom.subcategory = changes.subcategory
            else delete mergedCustom.subcategory
          }
          body.custom_field_data = mergedCustom
        }
        if (changes.dueDate      !== undefined) body.due_date          = changes.dueDate || null
        if (changes.owners       !== undefined) body.owners            = changes.owners || []
        const data = await api.patch(`/tickets/${uuid}`, body)
        const updated = normalizeTicket(data)
        // Preserve attachments already loaded in the store — PATCH response returns [] for attachments
        set(s => {
          const existing = s.tickets.find(t => t._uuid === uuid)
          const merged = { ...updated, attachments: existing?.attachments?.length ? existing.attachments : updated.attachments }
          return { tickets: s.tickets.map(t => t._uuid === uuid ? merged : t) }
        })
        return updated
      },

      deleteTicket: async (uuid) => {
        await api.delete(`/tickets/${uuid}`)
        set(s => ({ tickets: s.tickets.filter(t => t._uuid !== uuid) }))
      },

      // ── Recycle Bin (server-backed soft delete) ───────────────────────────────
      applyRemoteDelete: (uuids, deletedAt = new Date().toISOString(), deleteReason = null) => {
        const ids = new Set((uuids || []).map(String))
        if (!ids.size) return
        set(s => {
          const moved = s.tickets.filter(ticket => ids.has(String(ticket._uuid)))
            .map(ticket => ({ ...ticket, isDeleted: true, deletedAt, deleteReason: deleteReason ?? ticket.deleteReason ?? '' }))
          const existing = new Map(s.deletedTickets.map(ticket => [String(ticket._uuid), ticket]))
          moved.forEach(ticket => existing.set(String(ticket._uuid), ticket))
          return {
            tickets: s.tickets.filter(ticket => !ids.has(String(ticket._uuid))),
            deletedTickets: [...existing.values()].sort((a, b) => new Date(b.deletedAt || 0) - new Date(a.deletedAt || 0)),
            selectedIds: s.selectedIds.filter(id => !ids.has(String(id))),
          }
        })
      },

      applyRemoteRestore: (uuids) => {
        const ids = new Set((uuids || []).map(String))
        if (!ids.size) return
        set(s => {
          const restored = s.deletedTickets.filter(ticket => ids.has(String(ticket._uuid)))
            .map(ticket => ({ ...ticket, isDeleted: false, deletedAt: null, deleteReason: '' }))
          const active = new Map(s.tickets.map(ticket => [String(ticket._uuid), ticket]))
          restored.forEach(ticket => active.set(String(ticket._uuid), ticket))
          return {
            tickets: [...active.values()],
            deletedTickets: s.deletedTickets.filter(ticket => !ids.has(String(ticket._uuid))),
          }
        })
      },

      fetchDeletedTickets: async () => {
        try {
          const data = await api.get('/tickets/deleted?page_size=100')
          const items = (data.items || []).map(normalizeTicket)
          set({ deletedTickets: items })
        } catch (e) {
          console.error('fetchDeletedTickets error', e)
        }
      },

      softDelete: async (uuid, reason = '') => {
        const ticket = get().tickets.find(t => t._uuid === uuid)
        const deletedAt = new Date().toISOString()
        get().applyRemoteDelete([uuid], deletedAt, reason)
        try {
          const query = reason ? '?reason=' + encodeURIComponent(reason) : ''
          await api.delete('/tickets/' + uuid + query)
        } catch (error) {
          if (ticket) set(s => ({
            tickets: [ticket, ...s.tickets.filter(t => t._uuid !== uuid)],
            deletedTickets: s.deletedTickets.filter(t => t._uuid !== uuid),
          }))
          throw error
        }
      },

      softBulkDelete: async (uuids, reason = '') => {
        const tickets = get().tickets.filter(t => uuids.includes(t._uuid))
        const deletedAt = new Date().toISOString()
        get().applyRemoteDelete(uuids, deletedAt, reason)
        try {
          await api.post('/tickets/bulk', { ticket_ids: uuids, action: 'delete', delete_reason: reason || undefined })
        } catch (error) {
          set(s => ({
            tickets: [...tickets, ...s.tickets.filter(t => !uuids.includes(t._uuid))],
            deletedTickets: s.deletedTickets.filter(t => !uuids.includes(t._uuid)),
          }))
          throw error
        }
      },

      restoreTicket: async (uuid) => {
        await api.post('/tickets/' + uuid + '/restore', {})
        get().applyRemoteRestore([uuid])
      },

      permanentDelete: async (uuid) => {
        await api.delete(`/tickets/${uuid}/permanent`)
        set(s => ({ deletedTickets: s.deletedTickets.filter(t => t._uuid !== uuid) }))
      },

      permanentBulkDelete: async (uuids) => {
        const results = await Promise.allSettled(
          uuids.map(uuid => api.delete(`/tickets/${uuid}/permanent`))
        )
        const deleted = uuids.filter((_, index) => results[index].status === 'fulfilled')
        const failedCount = results.length - deleted.length
        set(s => ({ deletedTickets: s.deletedTickets.filter(t => !deleted.includes(t._uuid)) }))
        if (failedCount) {
          throw new Error(`${failedCount} ticket${failedCount !== 1 ? 's' : ''} could not be permanently deleted.`)
        }
      },

      fetchTicket: async (uuid) => {
        try {
          const data = await api.get(`/tickets/${uuid}`)
          const updated = normalizeTicket(data)
          set(s => ({ tickets: s.tickets.map(t => t._uuid === uuid ? { ...t, ...updated, _detail: true } : t) }))
          return updated
        } catch (e) {
          console.error('fetchTicket error', e)
        }
      },

      // ── CSAT Rating ───────────────────────────────────────────────────────────
      // Public survey uses /csat/{token} — this is for agents viewing a rating
      submitCsatRating: async (uuid, rating, comment = '') => {
        set(s => ({
          myRequests: s.myRequests.map(t =>
            t._uuid === uuid ? { ...t, csatRating: rating } : t
          ),
          tickets: s.tickets.map(t =>
            t._uuid === uuid ? { ...t, csatRating: rating } : t
          ),
        }))
      },

      // Export filtered tickets as PDF (downloads via blob)
      exportPdf: async (filters = {}) => {
        const params = new URLSearchParams()
        if (filters.search)   params.set('search', filters.search)
        if (filters.status)   params.set('status', filters.status)
        if (filters.priority) params.set('priority', filters.priority)
        if (filters.category) params.set('category', filters.category)
        if (filters.dateFrom) params.set('date_from', filters.dateFrom)
        if (filters.dateTo)   params.set('date_to', filters.dateTo)
        const qs = params.toString()
        const url = `/tickets/export-pdf${qs ? '?' + qs : ''}`
        // Use raw fetch so we get a blob
        const { API_BASE, BASE } = await import('../api/client')
        const base = API_BASE || BASE
        const rawToken = localStorage.getItem('helpdesk-user')
        const token = rawToken ? (JSON.parse(rawToken)?.state?.token ?? null) : null
        const resp = await fetch(`${base}${url}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!resp.ok) throw new Error('PDF export failed')
        const blob = await resp.blob()
        const objUrl = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = objUrl
        a.download = 'tickets.pdf'
        a.click()
        URL.revokeObjectURL(objUrl)
      },

      addTimelineEvent: async (uuid, event) => {
        const data = await api.post(`/tickets/${uuid}/comments`, {
          text: event.text,
          send_to_customer: event.sendToCustomer ?? false,
          cc: event.cc || undefined,
          bcc: event.bcc || undefined,
          attachment_ids: event.attachmentIds?.length ? event.attachmentIds : undefined,
        })
        const updated = normalizeTicket(data)
        // Preserve attachments — comment POST response returns [] for attachments
        set(s => {
          const existing = s.tickets.find(t => t._uuid === uuid)
          const merged = { ...updated, attachments: existing?.attachments?.length ? existing.attachments : updated.attachments }
          return { tickets: s.tickets.map(t => t._uuid === uuid ? merged : t) }
        })
        return updated
      },

      bulkUpdate: async (uuids, changes) => {
        const action = changes.status === 'resolved' ? 'resolve' : 'close'
        await api.post('/tickets/bulk', {
          ticket_ids: uuids, action,
          ...(action === 'resolve' ? { resolution: changes.resolution, resolution_code: changes.resolutionCode || undefined } : {}),
        })
        await get().fetchTickets()
        set({ selectedIds: [] })
      },

      bulkDelete: async (uuids) => {
        await api.post('/tickets/bulk', { ticket_ids: uuids, action: 'delete' })
        set(s => ({ tickets: s.tickets.filter(t => !uuids.includes(t._uuid)), selectedIds: [] }))
      },

      // ── Helper: push updated ticket from API response into store ───────────
      _mergeTicket: (uuid, updated) => {
        set(s => ({ tickets: s.tickets.map(t => t._uuid === uuid ? { ...t, ...updated } : t) }))
      },

      // ── Tasks (persisted to backend) ───────────────────────────────────────
      addTask: async (ticketId, task) => {
        const existing = get().tickets.find(t => t.id === ticketId)
        const id = 'task-' + Date.now()
        const newTask = { ...task, id, done: false, createdAt: new Date().toISOString() }
        const items = [...(existing?.tasks || []), newTask]
        const data = await api.put(`/tickets/${existing?._uuid}/tasks`, { items })
        get()._mergeTicket(existing?._uuid, normalizeTicket(data))
      },
      // Several at once in one request (e.g. the steps of a runbook).
      addTasks: async (ticketId, titles) => {
        const existing = get().tickets.find(t => t.id === ticketId)
        const stamp = Date.now()
        const added = titles.map((title, i) => ({
          title, id: `task-${stamp}-${i}`, done: false, dueDate: '', assignee: '', createdAt: new Date().toISOString(),
        }))
        const items = [...(existing?.tasks || []), ...added]
        const data = await api.put(`/tickets/${existing?._uuid}/tasks`, { items })
        get()._mergeTicket(existing?._uuid, normalizeTicket(data))
      },
      toggleTask: async (ticketId, taskId) => {
        const existing = get().tickets.find(t => t.id === ticketId)
        const items = (existing?.tasks || []).map(tk => tk.id === taskId ? { ...tk, done: !tk.done } : tk)
        const data = await api.put(`/tickets/${existing?._uuid}/tasks`, { items })
        get()._mergeTicket(existing?._uuid, normalizeTicket(data))
      },
      deleteTask: async (ticketId, taskId) => {
        const existing = get().tickets.find(t => t.id === ticketId)
        const items = (existing?.tasks || []).filter(tk => tk.id !== taskId)
        const data = await api.put(`/tickets/${existing?._uuid}/tasks`, { items })
        get()._mergeTicket(existing?._uuid, normalizeTicket(data))
      },

      // ── Work Log (persisted to backend) ───────────────────────────────────
      addWorkLog: async (ticketId, entry) => {
        const existing = get().tickets.find(t => t.id === ticketId)
        const id = 'wl-' + Date.now()
        const items = [...(existing?.workLog || []), { ...entry, id, ts: new Date().toISOString() }]
        const data = await api.put(`/tickets/${existing?._uuid}/work-log`, { items })
        get()._mergeTicket(existing?._uuid, normalizeTicket(data))
      },
      deleteWorkLog: async (ticketId, entryId) => {
        const existing = get().tickets.find(t => t.id === ticketId)
        const items = (existing?.workLog || []).filter(w => w.id !== entryId)
        const data = await api.put(`/tickets/${existing?._uuid}/work-log`, { items })
        get()._mergeTicket(existing?._uuid, normalizeTicket(data))
      },

      // ── Reminders (persisted to backend) ──────────────────────────────────
      addReminder: async (ticketId, reminder) => {
        const existing = get().tickets.find(t => t.id === ticketId)
        const id = 'rem-' + Date.now()
        const items = [...(existing?.reminders || []), { ...reminder, id, done: false }]
        const data = await api.put(`/tickets/${existing?._uuid}/reminders`, { items })
        get()._mergeTicket(existing?._uuid, normalizeTicket(data))
      },
      toggleReminder: async (ticketId, remId) => {
        const existing = get().tickets.find(t => t.id === ticketId)
        const items = (existing?.reminders || []).map(r => r.id === remId ? { ...r, done: !r.done } : r)
        const data = await api.put(`/tickets/${existing?._uuid}/reminders`, { items })
        get()._mergeTicket(existing?._uuid, normalizeTicket(data))
      },
      deleteReminder: async (ticketId, remId) => {
        const existing = get().tickets.find(t => t.id === ticketId)
        const items = (existing?.reminders || []).filter(r => r.id !== remId)
        const data = await api.put(`/tickets/${existing?._uuid}/reminders`, { items })
        get()._mergeTicket(existing?._uuid, normalizeTicket(data))
      },

      // ── Approvals (persisted to backend) ──────────────────────────────────
      addApproval: async (ticketId, approval) => {
        const existing = get().tickets.find(t => t.id === ticketId)
        const id = 'appr-' + Date.now()
        const items = [...(existing?.approvals || []), { ...approval, id, status: 'pending', ts: new Date().toISOString() }]
        const data = await api.put(`/tickets/${existing?._uuid}/approvals`, { items })
        get()._mergeTicket(existing?._uuid, normalizeTicket(data))
      },
      updateApprovalStatus: async (ticketId, approvalId, status) => {
        const existing = get().tickets.find(t => t.id === ticketId)
        const items = (existing?.approvals || []).map(a => a.id === approvalId ? { ...a, status, resolvedAt: new Date().toISOString() } : a)
        const data = await api.put(`/tickets/${existing?._uuid}/approvals`, { items })
        get()._mergeTicket(existing?._uuid, normalizeTicket(data))
      },

      // ── Linked Tickets ─────────────────────────────────────────────────────
      linkedTickets: {},

      addLink: (uuid, link) => set(s => ({
        linkedTickets: {
          ...s.linkedTickets,
          [uuid]: [...(s.linkedTickets[uuid] || []), { ...link, id: 'lnk-' + Date.now() }],
        },
      })),

      removeLink: (uuid, linkId) => set(s => ({
        linkedTickets: {
          ...s.linkedTickets,
          [uuid]: (s.linkedTickets[uuid] || []).filter(l => l.id !== linkId),
        },
      })),

      mergeTickets: async (primaryUuid, secondaryUuid, currentUserName) => {
        const { tickets, addTimelineEvent, softDelete } = get()
        const secondary = tickets.find(t => t._uuid === secondaryUuid)
        if (!secondary) return
        await addTimelineEvent(primaryUuid, {
          type: 'comment',
          text: `Merged with ticket <strong>${secondary.id}</strong>: "${secondary.subject}"`,
          author: currentUserName || 'System',
        })
        softDelete(secondaryUuid)
      },

      splitTicket: async (uuid, splitData) => {
        const { tickets, addTicket, addLink } = get()
        const primary = tickets.find(t => t._uuid === uuid)
        const newTicket = await addTicket(splitData)
        addLink(uuid, { linkedUuid: newTicket._uuid, linkedId: newTicket.id, type: 'related' })
        addLink(newTicket._uuid, { linkedUuid: uuid, linkedId: primary?.id, type: 'related' })
        return newTicket
      },

      // ── Filters & Selection ────────────────────────────────────────────────
      setFilter: (key, value) => {
        set(s => ({ filters: { ...s.filters, [key]: value } }))
      },

      resetFilters: () => {
        set({ filters: { view: '', status: '', priority: '', category: '', subcategory: '', type: '', sort: 'newest', search: '', assignee: '', dateFrom: '', dateTo: '', dateField: 'created', dashboardCard: '', dashboardSla: '', resolveTime: '', openAge: '', resolvedFrom: '', resolvedTo: '' } })
      },

      toggleSelect: (uuid) => {
        set(s => ({
          selectedIds: s.selectedIds.includes(uuid)
            ? s.selectedIds.filter(i => i !== uuid)
            : [...s.selectedIds, uuid],
        }))
      },

      selectAll: (uuids) => set({ selectedIds: uuids }),
      clearSelection: () => set({ selectedIds: [] }),

      getFilteredTickets: () => {
        const { tickets, filters } = get()
        let result = [...filterByView(tickets, filters.view, useUserStore.getState().currentUser?.id)]
        if (filters.status)   result = result.filter(t => t.status === filters.status)
        if (filters.priority) result = result.filter(t => t.priority === filters.priority)
        if (filters.category) result = result.filter(t => t.category === filters.category)
        if (filters.subcategory) result = result.filter(t => (t.subcategory || t.customFieldData?.subcategory || '') === filters.subcategory)
        if (filters.type)     result = result.filter(t => t.type === filters.type)
        if (filters.search) {
          const q = filters.search.toLowerCase()
          result = result.filter(t =>
            (t.subject || '').toLowerCase().includes(q) ||
            (t.id || '').toLowerCase().includes(q) ||
            (t.submitter || '').toLowerCase().includes(q) ||
            (t.category || '').toLowerCase().includes(q) ||
            (t.subcategory || t.customFieldData?.subcategory || '').toLowerCase().includes(q)
          )
        }
        if (filters.assignee === 'unassigned') result = result.filter(t => !t.assignee)
        else if (filters.assignee) result = result.filter(t => String(t.assignee) === String(filters.assignee))
        if (filters.resolveTime) result = result.filter(t => matchesResolveTime(t, filters.resolveTime))
        if (filters.openAge) result = result.filter(t => matchesOpenAge(t, filters.openAge))
        if (filters.resolvedFrom || filters.resolvedTo) result = result.filter(t => matchesResolvedBetween(t, filters.resolvedFrom, filters.resolvedTo))
        const dashboardCardStatus = { open: 'open', 'in-progress': 'in-progress', 'on-hold': 'on-hold', resolved: 'resolved' }
        if (dashboardCardStatus[filters.dashboardCard]) result = result.filter(t => t.status === dashboardCardStatus[filters.dashboardCard])
        if (filters.dashboardCard === 'completed') result = result.filter(t => t.status === 'resolved' || t.status === 'closed')
        if (filters.dashboardCard === 'unassigned') result = result.filter(t => !t.assignee && t.status !== 'resolved' && t.status !== 'closed')
        if (filters.dashboardCard === 'reopened') result = result.filter(t => (t.reopenCount || 0) > 0)
        if (filters.dashboardCard === 'critical') result = result.filter(t => t.priority === 'critical')
        if (filters.dashboardCard === 'sla-overdue' || filters.dashboardSla === 'overdue') {
          let ignoredIds = {}
          try { ignoredIds = JSON.parse(localStorage.getItem('sla-ignored-ids') || '{}') } catch (_) {}
          const now = Date.now()
          result = result.filter(t => {
            const overdue = t.slaStatus === 'overdue' || (t.slaStatus === 'active' && t.slaDueTime && new Date(t.slaDueTime).getTime() < now)
            return overdue && !ignoredIds[t.id]
          })
        }
        if (filters.dateFrom || filters.dateTo) {
          const field = filters.dateField || 'created'
          const from = filters.dateFrom ? new Date(filters.dateFrom + 'T00:00:00') : null   // local day start (a bare date would parse as UTC)
          const to   = filters.dateTo   ? new Date(filters.dateTo + 'T23:59:59') : null
          result = result.filter(t => {
            const d = new Date(t[field])
            if (from && d < from) return false
            if (to   && d > to)   return false
            return true
          })
        }
        switch (filters.sort) {
          case 'oldest':   result.sort((a, b) => new Date(a.created) - new Date(b.created)); break
          case 'priority': result.sort((a, b) => ['critical','high','medium','low'].indexOf(a.priority) - ['critical','high','medium','low'].indexOf(b.priority)); break
          case 'updated':  result.sort((a, b) => new Date(b.updated) - new Date(a.updated)); break
          default:         result.sort((a, b) => new Date(b.created) - new Date(a.created))
        }
        return result
      },
    }),
    {
      name: 'helpdesk-tickets',
      storage: safeTicketStorage,
      // Never persist server-backed ticket lists to localStorage to prevent QuotaExceededError
      partialize: (s) => ({
        filters: s.filters,
      }),
    }
  )
)
