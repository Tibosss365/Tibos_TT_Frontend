// const BASE = 'https://tt.tibostech.in'
// VITE_API_URL points a local dev server at a local backend; deployed builds use the live API.
export const BASE = import.meta.env.VITE_API_URL || 'https://tibos-tt-api.azurewebsites.net'
// export const BASE = 'http://127.0.0.1:8000'

// Alias for dynamic imports that need to pass the base URL to fetch()
export const API_BASE = BASE



function getToken() {
  try {
    const raw = localStorage.getItem('helpdesk-user')
    if (!raw) return null
    return JSON.parse(raw)?.state?.token ?? null
  } catch {
    return null
  }
}

/** Clear persisted state and force a fresh login. */
function forceLogout() {
  localStorage.removeItem('helpdesk-user')
  localStorage.removeItem('helpdesk-tickets')
  localStorage.removeItem('helpdesk-admin')
  window.location.href = '/login'
}

async function request(path, options = {}) {
  const token = getToken()
  const headers = { 'Content-Type': 'application/json', ...options.headers }
  if (token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(`${BASE}${path}`, { ...options, headers })

  if (res.status === 204) return null

  // ── Auth error: token expired / invalid ──────────────────────────────────
  // Only auto-logout when a token was present — not on login failures (no token)
  if (res.status === 401 && token) {
    forceLogout()
    return   // navigation in progress; prevent further processing
  }

  // Parse JSON body — guard against empty or non-JSON responses (e.g. DELETE 200)
  let data
  try {
    data = await res.json()
  } catch {
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return null  // successful response with no/non-JSON body
  }

  if (!res.ok) {
    const detail = data?.detail
    let msg
    if (!detail) {
      msg = `HTTP ${res.status}`
    } else if (typeof detail === 'string') {
      msg = detail
    } else if (Array.isArray(detail)) {
      // FastAPI validation errors: [{loc, msg, type}]
      msg = detail.map(e => {
        const field = Array.isArray(e.loc) ? e.loc.filter(x => x !== 'body').join(' → ') : ''
        return field ? `${field}: ${e.msg}` : e.msg
      }).join('\n')
    } else {
      msg = JSON.stringify(detail)
    }
    throw new Error(msg)
  }
  return data
}

export const api = {
  get:    (path)        => request(path),
  post:   (path, body)  => request(path, { method: 'POST',   body: JSON.stringify(body) }),
  patch:  (path, body)  => request(path, { method: 'PATCH',  body: JSON.stringify(body) }),
  put:    (path, body)  => request(path, { method: 'PUT',    body: JSON.stringify(body) }),
  delete: (path)        => request(path, { method: 'DELETE' }),
}

// ── SSO helpers ────────────────────────────────────────────────────────────────
/** Fetch public SSO info for the login page (no token required). */
export async function fetchSSOPublic() {
  try {
    const res = await fetch(`${BASE}/auth/sso/public`)
    if (!res.ok) return { enabled: false, provider: 'microsoft', label: 'Sign in with Microsoft' }
    return await res.json()
  } catch {
    return { enabled: false, provider: 'microsoft', label: 'Sign in with Microsoft' }
  }
}

/** Redirect browser to backend SSO login (initiates Azure AD auth flow).
 *  Routes to the SAML endpoint when the tenant is in SAML mode, else OIDC. */
export function redirectToSSOLogin(samlMode = false) {
  window.location.href = `${BASE}/auth/${samlMode ? 'saml' : 'sso'}/login`
}

/** Returns the authenticated download URL for a ticket attachment. */
export function attachmentDownloadUrl(ticketUuid, attachmentId) {
  const token = getToken()
  // We can't pass Authorization header via <a href>, so we fetch as blob and trigger download
  return { ticketUuid, attachmentId, token }
}

/** Upload a file as a ticket attachment. Returns the saved attachment object. */
export async function uploadAttachment(ticketUuid, file, internal = false) {
  const token = getToken()
  const formData = new FormData()
  formData.append('file', file)
  if (internal) formData.append('internal', 'true')   // staff only
  const res = await fetch(`${BASE}/tickets/${ticketUuid}/attachments`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail || 'Upload failed')
  return await res.json()
}

function saveThroughApp(filename, blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      window.TibosApp.saveFile(filename, String(reader.result).split(',')[1] || '', blob.type || 'application/octet-stream')
      resolve()
    }
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

/** Download an attachment by fetching as blob and triggering browser save. */
export async function downloadAttachment(ticketUuid, attachmentId, filename) {
  const token = getToken()
  const res = await fetch(`${BASE}/tickets/${ticketUuid}/attachments/${attachmentId}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!res.ok) throw new Error('Download failed')
  const blob = await res.blob()
  // A page inside an app window cannot save a file itself; the technician app does it
  if (window.TibosApp?.saveFile) return saveThroughApp(filename, blob)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/** Normalize a ticket from the backend shape to the frontend shape. */
export function normalizeTicket(t) {
  return {
    _uuid:       String(t.id),
    id:          t.ticket_id,
    subject:     t.subject,
    type:        t.type || 'request',
    category:    t.category,
    subcategory: t.subcategory || t.custom_field_data?.subcategory || '',
    priority:    t.priority,
    status:      t.status,
    company:     t.company || '',
    email:       t.email || '',
    phone:       t.phone || '',
    asset:       t.asset || '',
    description: t.description || '',
    submitter:   t.submitter_name,
    contactName: t.contact_name || '',
    assignee:    t.assignee_id ? String(t.assignee_id) : (t.assignee?.id ? String(t.assignee.id) : null),
    assigneeObj: t.assignee || null,
    group:       t.group_id ? String(t.group_id) : (t.group?.id ? String(t.group.id) : ''),
    resolution:  t.resolution || '',
    holdReason:  t.hold_reason || '',
    resolutionCode: t.resolution_code || '',
    reopenCount: t.reopen_count || 0,
    tasks:     t.tasks     || [],
    workLog:   t.work_log  || [],
    reminders: t.reminders || [],
    approvals: t.approvals || [],
    // ── SLA v2 fields ─────────────────────────────────────────────────
    slaStatus:        t.sla_status        || 'not_started',
    slaStartTime:     t.sla_start_time    || null,
    slaDueTime:       t.sla_due_time      || t.sla_due_at || null,  // prefer v2
    slaPausedAt:      t.sla_paused_at     || null,
    slaPausedSeconds: t.sla_paused_seconds || 0,
    isOverdue:        t.is_overdue        || false,
    // Legacy alias (used by older components)
    slaDueAt:         t.sla_due_time      || t.sla_due_at || null,
    // ──────────────────────────────────────────────────────────────────
    created:     t.created_at,
    updated:     t.updated_at,
    resolvedAt:  t.resolved_at || t.closed_at || null,
    deletedAt:   t.deleted_at || null,
    deleteReason: t.delete_reason || '',
    timeline: (t.timeline || []).map(ev => ({
      type:    ev.type,
      text:    ev.text,
      ts:      ev.created_at,
      author:  ev.author?.name || '',
      authorRole: ev.author?.role || '',
      from:    ev.email_from    || '',
      to:      ev.email_to      || '',
      cc:      ev.email_cc      || '',
      subject: ev.email_subject || '',
    })),
    attachments: (t.attachments || []).map(a => ({
      id:          a.id,
      filename:    a.filename,
      contentType: a.content_type,
      size:        a.size,
      internal:    !!a.is_internal,
    })),
    // ── Extended fields (migration 030) ────────────────────────────────
    source:          t.source            || 'portal',
    tags:            t.tags              || [],
    firstRespondedAt: t.first_responded_at || null,
    reopenCount:     t.reopen_count      || 0,
    csatRating:      t.csat_rating       || null,
    csatComment:     t.csat_comment      || null,
    csatSentAt:      t.csat_sent_at      || null,
    customFieldData: t.custom_field_data || {},
    dueDate:         t.due_date          || null,
    // Account owners CC'd on this ticket's created/resolved/closed emails
    owners:          t.owners            || [],
  }
}
