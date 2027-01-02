import { useState, useRef, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Send, AlertTriangle, Info, ClipboardList, AlertOctagon, Paperclip, X, FileText, Image as ImageIcon, BookOpen, ExternalLink, Lightbulb, LayoutTemplate, Search, GitBranch, Activity } from 'lucide-react'
import { useTicketStore } from '../stores/ticketStore'
import { useUserStore } from '../stores/userStore'
import { useUiStore } from '../stores/uiStore'
import { useAdminStore } from '../stores/adminStore'
import { useFeatureStore } from '../stores/featureStore'
import { Card, CardHeader } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { PRIORITIES } from '../utils/ticketUtils'
import TagsInput from '../components/tickets/TagsInput'
import OwnersInput from '../components/tickets/OwnersInput'
import DuplicateWarning from '../components/tickets/DuplicateWarning'
import { RichDescription } from '../components/tickets/RichDescription'
import ticketIssueTemplates from '../data/ticketIssueTemplates.json'
import workbookTicketIssues from '../data/workbookTicketIssues.json'
import ticketCategories from '../data/ticketCategories.json'
import { api, uploadAttachment } from '../api/client'
import { getHistorySubjectSuggestions, normalizeTicketSubject } from '../utils/historyTicketTemplates'

const EMPTY = { company: '', contactName: '', email: '', phone: '', subject: '', category: '', subcategory: '', priority: 'medium', description: '', asset: '', group_id: '', type: 'request', assignee: '', owners: [] }
// priority is overridden by ticketSettings.defaultPriority on mount (see useState below)

const TICKET_TYPE_CONFIG = {
  request:  {
    icon: ClipboardList,
    label: 'Request',
    desc: 'Service request, access, installation, or general help',
    active: 'bg-blue-500/15 border-blue-500/50 text-blue-600 dark:text-blue-400 ring-1 ring-blue-500/40',
    inactive: 'bg-black/5 dark:bg-white/3 border-glass t-muted hover:bg-black/10 dark:hover:bg-white/8',
  },
  incident: {
    icon: AlertOctagon,
    label: 'Incident',
    desc: 'Something is broken or causing disruption right now',
    active: 'bg-rose-500/15 border-rose-500/50 text-rose-600 dark:text-rose-400 ring-1 ring-rose-500/40',
    inactive: 'bg-black/5 dark:bg-white/3 border-glass t-muted hover:bg-black/10 dark:hover:bg-white/8',
  },
  problem: {
    icon: Search,
    label: 'Problem',
    desc: 'Root cause behind one or more recurring incidents',
    active: 'bg-purple-500/15 border-purple-500/50 text-purple-600 dark:text-purple-400 ring-1 ring-purple-500/40',
    inactive: 'bg-black/5 dark:bg-white/3 border-glass t-muted hover:bg-black/10 dark:hover:bg-white/8',
  },
  change: {
    icon: GitBranch,
    label: 'Change',
    desc: 'Planned change or maintenance that needs approval first',
    active: 'bg-cyan-500/15 border-cyan-500/50 text-cyan-600 dark:text-cyan-400 ring-1 ring-cyan-500/40',
    inactive: 'bg-black/5 dark:bg-white/3 border-glass t-muted hover:bg-black/10 dark:hover:bg-white/8',
  },
  'internal-activity': {
    icon: Activity,
    label: 'Internal Activities',
    desc: 'Record work carried out by the internal team',
    active: 'bg-emerald-500/15 border-emerald-500/50 text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-500/40',
    inactive: 'bg-black/5 dark:bg-white/3 border-glass t-muted hover:bg-black/10 dark:hover:bg-white/8',
  },
}

const INTERNAL_ACTIVITY_CONTACTS = [
  { name: 'Venkat', email: 'venkat@tibos.in' },
  { name: 'Teenson', email: 'teenson@tibos.in' },
  { name: 'JaiSathish', email: 'jaisathish@tibos.in' },
  { name: 'Ramesh', email: 'ramesh@tibos.in' },
]

const PRIORITY_UI = {
  critical: { border: 'border-rose-500/40',   text: 'text-rose-600 dark:text-rose-400',   bg: 'bg-rose-500/10',   ring: 'ring-rose-500/50' },
  high:     { border: 'border-orange-500/40', text: 'text-orange-600 dark:text-orange-400', bg: 'bg-orange-500/10', ring: 'ring-orange-500/50' },
  medium:   { border: 'border-amber-500/40',  text: 'text-amber-600 dark:text-amber-400',  bg: 'bg-amber-500/10',  ring: 'ring-amber-500/50' },
  low:      { border: 'border-slate-500/40',  text: 't-muted',  bg: 'bg-slate-500/10',  ring: 'ring-slate-500/50' },
}

const ISSUE_CATEGORY_ALIASES = {
  'identity & access': 'Identity & Access',
  'microsoft entra id': 'Identity & Access',
  'mfa & conditional access': 'Identity & Access',
  'password & account access': 'Identity & Access',
  'microsoft 365 admin center': 'Microsoft 365 Admin',
  'microsoft 365 admin': 'Microsoft 365 Admin',
  licensing: 'Microsoft 365 Licensing',
  license: 'Microsoft 365 Licensing',
  'microsoft 365 licensing': 'Microsoft 365 Licensing',
  exchange: 'Exchange & Outlook',
  'exchange & outlook': 'Exchange & Outlook',
  'security & defender': 'Security & Defender',
  'microsoft defender': 'Security & Defender',
  'microsoft defender & security': 'Security & Defender',
  'microsoft defender & email security': 'Security & Defender',
  'security incident response': 'Security & Defender',
  'microsoft intune': 'Intune & Devices',
  'microsoft intune & device management': 'Intune & Devices',
  'intune & devices': 'Intune & Devices',
  teams: 'Microsoft Teams',
  'microsoft teams': 'Microsoft Teams',
  'sharepoint & onedrive': 'SharePoint & OneDrive',
  'sharepoint /onedrive': 'SharePoint & OneDrive',
  'sharepoint / onedrive': 'SharePoint & OneDrive',
  'onedrive & sharepoint': 'SharePoint & OneDrive',
  migration: 'Migration',
  'migration & configuration': 'Migration',
  'file & data migration': 'Migration',
  'tenant-to-tenant migration': 'Migration',
  'google workspace to microsoft 365 migration': 'Migration',
  'microsoft 365 apps': 'Microsoft 365 Apps',
  'microsoft 365 apps & software installation': 'Microsoft 365 Apps',
  'microsoft purview': 'Microsoft Purview',
  'microsoft purview, audit & compliance': 'Microsoft Purview',
  'domain & dns': 'Domains & DNS',
  'domains & dns': 'Domains & DNS',
}

// ── Smart KB suggestions sidebar ─────────────────────────────────────────────
function KbSuggestions({ subject }) {
  const [hits, setHits]   = useState([])
  const [loading, setLoading] = useState(false)
  const [available, setAvailable] = useState(true)
  const timerRef = useRef(null)

  const query = (subject || '').trim()

  useEffect(() => {
    clearTimeout(timerRef.current)
    if (!available || query.length < 5) { setHits([]); return }
    let current = true
    timerRef.current = setTimeout(async () => {
      setLoading(true)
      try {
        const found = await api.get(`/kb/suggestions?subject=${encodeURIComponent(query.slice(0, 300))}`)
        if (current) setHits(Array.isArray(found) ? found : [])
      } catch (err) {
        if (err?.message?.includes('404') || err?.message === 'Not Found') setAvailable(false)
        console.warn('KbSuggestions search error:', err)
      } finally {
        setLoading(false)
      }
    }, 600)
    return () => { current = false; clearTimeout(timerRef.current) }
  }, [query, available])

  if (!available || !query || query.length < 5) return null

  return (
    <Card>
      <div className="flex items-center gap-2 mb-3">
        <Lightbulb size={14} className="text-amber-400 flex-shrink-0" />
        <span className="text-xs font-bold t-sub uppercase tracking-wider">Similar Articles</span>
        {loading && <span className="ml-auto text-[10px] t-muted animate-pulse">Searching…</span>}
      </div>

      {!loading && hits.length === 0 && query.length >= 5 && (
        <p className="text-xs t-muted">No matching KB articles found.</p>
      )}

      {hits.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] t-muted mb-2">These articles may already answer your question:</p>
          {hits.map(art => (
            <a
              key={art.id}
              href={art.url || `/knowledge/article/${art.slug}`}
              target="_blank"
              rel="noreferrer"
              className="w-full flex items-start gap-2.5 px-3 py-2.5 rounded-xl border border-glass bg-black/3 dark:bg-white/3 text-left hover:bg-indigo-500/5 hover:border-indigo-500/30 transition-all group"
            >
              <BookOpen size={13} className="text-indigo-400 flex-shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold t-main group-hover:text-indigo-400 transition-colors truncate">{art.title}</p>
                <p className="text-[10px] t-muted mt-0.5 truncate">{art.excerpt}</p>
              </div>
              <ExternalLink size={11} className="text-indigo-400 opacity-0 group-hover:opacity-100 flex-shrink-0 mt-0.5 transition-opacity" />
            </a>
          ))}
          <p className="text-[10px] t-muted pt-1">
            If none of these help, continue filling the form below.
          </p>
        </div>
      )}
    </Card>
  )
}

export default function NewTicket() {
  const { addTicket, tickets: allTickets } = useTicketStore()
  const { currentUser } = useUserStore()
  const { addToast } = useUiStore()
  const { slaSettings, agents, ticketSettings, ticketTemplates, customFields, domainCompanies, fetchDomainCompanies } = useAdminStore()
  const navigate = useNavigate()

  const isEndUser = currentUser?.role === 'user'

  // Pre-select the admin-configured default priority
  const defaultPriority = ticketSettings?.defaultPriority || 'medium'

  // Auto-fill contact info for end users from their profile
  const userEmail = isEndUser && currentUser?.username?.includes('@') ? currentUser.username : ''

  const [form, setForm] = useState({
    ...EMPTY,
    priority:    defaultPriority,
    // End users file their own ticket → prefill their name; an agent filing on
    // behalf of a customer starts blank (the contact is the customer, not them).
    contactName: isEndUser ? (currentUser?.name || '') : '',
    email:       userEmail,
    company:     '',
    // Default the assignee to the logged-in agent (they can reassign) — end
    // users can't self-assign, so leave theirs unassigned.
    assignee:    isEndUser ? '' : (currentUser?.id || ''),
  })
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [attachments, setAttachments] = useState([])
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef()
  const [customFieldValues, setCustomFieldValues] = useState({})
  const [selectedTemplate, setSelectedTemplate] = useState('')
  const [selectedIssueCategory, setSelectedIssueCategory] = useState('')
  const [selectedIssueTemplate, setSelectedIssueTemplate] = useState('')
  const [showIssueSuggestions, setShowIssueSuggestions] = useState(false)
  const [issueSearchTerm, setIssueSearchTerm] = useState('')
  const [companySearchTerm, setCompanySearchTerm] = useState('')
  const [showCompanySuggestions, setShowCompanySuggestions] = useState(false)
  const [preloadedCompanySuggestions, setPreloadedCompanySuggestions] = useState([])
  const [ticketCompanySuggestions, setTicketCompanySuggestions] = useState([])
  const companyLookupSequence = useRef(0)
  const companySuggestionCache = useRef(new Map())
  const [tags, setTags] = useState([])
  const [duplicates, setDuplicates] = useState([])
  const [dupDismissed, setDupDismissed] = useState(false)

  const { checkDuplicate, ticketTemplates: sharedTemplates, fetchTicketTemplates } = useFeatureStore()
  const [selectedHistoryTemplate, setSelectedHistoryTemplate] = useState(null)
  const [historySubjectSuggestions, setHistorySubjectSuggestions] = useState([])
  const [showHistorySubjectSuggestions, setShowHistorySubjectSuggestions] = useState(false)
  const [historySubjectSearch, setHistorySubjectSearch] = useState('')
  const availableTemplates = useMemo(() => {
    const merged = new Map()
    ;[...(ticketTemplates || []), ...(sharedTemplates || [])].forEach(template => {
      const key = `${template.category || 'other'}|${template.type || 'request'}|${normalizeTicketSubject(template.subject)}`
      merged.set(key, {
        ...template,
        description: template.description_template || template.description || '',
      })
    })
    return [...merged.values()]
  }, [ticketTemplates, sharedTemplates])

  useEffect(() => { fetchTicketTemplates?.() }, [fetchTicketTemplates])

  useEffect(() => {
    if (selectedHistoryTemplate) {
      setHistorySubjectSuggestions(getHistorySubjectSuggestions(allTickets, selectedHistoryTemplate))
    }
  }, [allTickets, selectedHistoryTemplate])

  // Warm the company list once when support staff open the form. Typing can
  // then filter the cached list locally without waiting for a request per key.
  useEffect(() => {
    if (isEndUser) return
    let active = true
    // Load the same saved company directory used by the Admin company lookup.
    // This keeps autocomplete available even if the ticket suggestion endpoint
    // is not present on an older backend.
    if (fetchDomainCompanies) {
      fetchDomainCompanies().catch(error => console.warn('Company directory preload failed:', error))
    }
    api.get('/tickets/company-suggestions')
      .then(data => {
        if (!active) return
        const list = Array.isArray(data) ? data : (data?.items || data?.companies || data?.results || [])
        if (!Array.isArray(list)) return
        const companies = list.map(company => ({ ...company, id: company.id || company.company_name }))
        companySuggestionCache.current.set('*', companies)
        setPreloadedCompanySuggestions(companies)
      })
      .catch(error => console.warn('Company list preload failed; live lookup remains available:', error))
    return () => { active = false }
  }, [isEndUser, fetchDomainCompanies])

  const selectedCategoryObj = useMemo(
    () => ticketCategories.find(c => c.id === form.category) || null,
    [form.category]
  )
  const availableSubcategories = selectedCategoryObj ? selectedCategoryObj.subcategories : []

  const allIssueTemplates = (() => {
    const uniqueIssues = new Map()
    ;[...ticketIssueTemplates, ...workbookTicketIssues].forEach(issue => {
      const originalCategory = issue.serviceArea.trim()
      const serviceArea = ISSUE_CATEGORY_ALIASES[originalCategory.toLowerCase()] || originalCategory
      const subject = issue.subject.trim()
      const key = `${serviceArea.toLowerCase()}\u0000${subject.toLowerCase().replace(/\s+/g, ' ')}`
      if (!uniqueIssues.has(key)) uniqueIssues.set(key, { ...issue, serviceArea, subject })
    })
    return [...uniqueIssues.values()]
  })()
  const issueCategories = [...new Set(allIssueTemplates.map(item => item.serviceArea))]
  const matchingIssueTemplates = allIssueTemplates.filter(item => item.serviceArea === selectedIssueCategory)
  const matchingCompanies = (() => {
    const query = companySearchTerm.trim().toLowerCase()
    const matches = new Map()
    const ticketCompanies = (allTickets || []).map(ticket => ({
      company_name: typeof ticket.company === 'string'
        ? ticket.company
        : (ticket.company?.company_name || ticket.company_name || ''),
      contact_name: ticket.contact_name || '',
      contact_email: ticket.email || ticket.contact_email || '',
      contact_phone: ticket.phone || ticket.contact_phone || '',
    }))
    ;[...(domainCompanies || []), ...ticketCompanies, ...preloadedCompanySuggestions, ...ticketCompanySuggestions].forEach(company => {
      const name = company.company_name?.trim()
      if (!name || (query && !name.toLowerCase().startsWith(query))) return
      const key = name.toLowerCase()
      const prior = matches.get(key) || { company_name: name }
      matches.set(key, {
        ...prior,
        ...company,
        contact_name: prior.contact_name || company.contact_name || '',
        contact_email: prior.contact_email || company.contact_email || '',
        contact_phone: prior.contact_phone || company.contact_phone || '',
      })
    })
    return [...matches.values()].slice(0, 50)
  })()

  useEffect(() => {
    const query = companySearchTerm.trim()
    const sequence = ++companyLookupSequence.current
    if (isEndUser || query.length < 1) {
      setTicketCompanySuggestions([])
      return
    }
    const cacheKey = query.toLowerCase()
    const cached = companySuggestionCache.current.get(cacheKey)
    if (cached) {
      setTicketCompanySuggestions(cached)
      return
    }
    const preloaded = companySuggestionCache.current.get('*')
    if (preloaded) {
      const localMatches = preloaded.filter(company => company.company_name?.toLowerCase().startsWith(cacheKey))
      if (localMatches.length) {
        companySuggestionCache.current.set(cacheKey, localMatches)
        setTicketCompanySuggestions(localMatches)
        return
      }
    }
    const lookup = async () => {
      let results = []
      try {
        const response = await api.get(`/tickets/company-suggestions?q=${encodeURIComponent(query)}`)
        results = Array.isArray(response) ? response : (response?.items || response?.companies || response?.results || [])
        if (!Array.isArray(results)) results = []
      } catch (error) {
        // Older deployed APIs may not have the dedicated suggestions endpoint.
        console.warn('Direct company suggestions lookup failed:', error)
      }

      // Search ticket history too when the dedicated lookup is unavailable or empty.
      if (!results.length) {
        try {
          const result = await api.get(`/tickets?search=${encodeURIComponent(query)}&page=1&page_size=100&sort=newest`)
          const items = Array.isArray(result) ? result : (result?.items || [])
          const suggestions = new Map()
          items.forEach(ticket => {
            const companyName = ticket.company?.trim()
            if (!companyName || !companyName.toLowerCase().startsWith(query.toLowerCase())) return
            const key = companyName.toLowerCase()
            const item = suggestions.get(key) || {
              company_name: companyName,
              contact_name: '',
              contact_email: '',
              contact_phone: '',
            }
            item.contact_name ||= ticket.contact_name || ''
            item.contact_email ||= ticket.email || ''
            item.contact_phone ||= ticket.phone || ''
            suggestions.set(key, item)
          })
          results = [...suggestions.values()]
        } catch (fallbackError) {
          console.warn('Company history lookup failed:', fallbackError)
        }
      }
      if (companyLookupSequence.current === sequence) {
        companySuggestionCache.current.set(cacheKey, results)
        setTicketCompanySuggestions(results)
      }
    }
    lookup()
  }, [companySearchTerm, isEndUser])

  const selectCompany = (company) => {
    setForm(f => ({
      ...f,
      company: company.company_name || '',
      contactName: company.contact_name || '',
      email: company.contact_email || '',
      phone: company.contact_phone || '',
    }))
    setCompanySearchTerm('')
    setShowCompanySuggestions(false)
  }

  const applyIssueTemplate = (issue) => {
    setSelectedTemplate('')
    setSelectedHistoryTemplate(null)
    setSelectedIssueTemplate(issue.id)
    setIssueSearchTerm('')
    setShowIssueSuggestions(false)
    checkDuplicates(issue.subject)
    setForm(f => ({
      ...f,
      subject: issue.subject,
      description: issue.description,
      type: issue.recommendedType || f.type,
      category: issue.recommendedCategory || f.category,
      subcategory: issue.recommendedCategory && issue.recommendedCategory !== f.category ? '' : f.subcategory,
    }))
  }

  const handleIssueSubjectChange = (value) => {
    const issue = matchingIssueTemplates.find(item => item.subject === value)
    if (issue) {
      applyIssueTemplate(issue)
      return
    }

    const replacingTemplateSubject = Boolean(selectedIssueTemplate)
    setSelectedIssueTemplate('')
    setIssueSearchTerm(value)
    setShowIssueSuggestions(true)
    set('subject', value)
    checkDuplicates(value)
    if (replacingTemplateSubject) set('description', '')
  }

  const applyHistorySubject = (suggestion) => {
    const reusableDescription = selectedHistoryTemplate?.description_template || selectedHistoryTemplate?.description || ''
    setForm(current => ({ ...current, subject: suggestion.subject, description: reusableDescription || current.description }))
    setHistorySubjectSearch('')
    setShowHistorySubjectSuggestions(false)
    setDupDismissed(false)
    checkDuplicate(suggestion.subject)
  }

  // ── Auto-fill account owners from the company registry ────────────────────
  // Load the registry once (agents only), then suggest owners as the email /
  // company is filled in — until the agent edits the owner list themselves.
  const ownersTouched = useRef(false)
  useEffect(() => {
    if (!isEndUser && (!domainCompanies || domainCompanies.length === 0)) {
      fetchDomainCompanies?.()
    }
  }, [isEndUser]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (isEndUser || ownersTouched.current || !domainCompanies?.length) return
    if (form.type === 'internal-activity') {
      const internalOwner = [{ user_id: null, name: 'Venkat', email: 'venkat@tibos.in' }]
      setForm(f => (JSON.stringify(f.owners) === JSON.stringify(internalOwner) ? f : { ...f, owners: internalOwner }))
      return
    }
    const domain = (form.email.split('@')[1] || '').toLowerCase().trim()
    const companyName = form.company.trim().toLowerCase()
    const match = domainCompanies.find(d =>
      (domain && d.domain?.toLowerCase() === domain) ||
      (companyName && d.company_name?.toLowerCase() === companyName)
    )
    const owners = match?.owners || []
    // Only overwrite while the agent hasn't touched the field
    setForm(f => (JSON.stringify(f.owners) === JSON.stringify(owners) ? f : { ...f, owners }))
  }, [form.email, form.company, form.type, domainCompanies, isEndUser])

  // Debounce duplicate check on subject change
  const dupTimer = useRef(null)
  const checkDuplicates = (subject) => {
    clearTimeout(dupTimer.current)
    setDupDismissed(false)
    if (subject.length < 8) { setDuplicates([]); return }
    dupTimer.current = setTimeout(async () => {
      const results = await checkDuplicate(subject)
      setDuplicates(results || [])
    }, 800)
  }

  const fmtSize = (b) =>
    b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`

  const addFiles = (files) => {
    const incoming = Array.from(files).filter(f => f.size <= 10 * 1024 * 1024) // 10 MB limit
    if (incoming.length < files.length) addToast('Files over 10 MB were not added', 'error')
    setAttachments(prev => {
      const existing = new Set(prev.map(f => f.name + f.size))
      return [...prev, ...incoming.filter(f => !existing.has(f.name + f.size))]
    })
  }

  const removeAttachment = (idx) => setAttachments(prev => prev.filter((_, i) => i !== idx))

  const set = (key, val) => {
    setForm(f => ({ ...f, [key]: val }))
    if (errors[key]) setErrors(e => ({ ...e, [key]: '' }))
  }

  const validate = () => {
    const errs = {}
    if (!isEndUser && !form.company.trim()) errs.company = 'Required'
    if (!form.contactName.trim()) errs.contactName = 'Required'
    if (!isEndUser && !form.email.trim())   errs.email   = 'Required'
    if (!form.subject.trim())     errs.subject     = 'Required'
    if (!form.description.trim()) errs.description = 'Required'
    // Agents must set at least one account owner (CC'd on status emails)
    if (!isEndUser && form.type !== 'internal-activity' && (!form.owners || form.owners.length === 0))
      errs.owners = 'Add at least one account owner'
    return errs
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const errs = validate()
    if (Object.keys(errs).length) { setErrors(errs); return }
    setSubmitting(true)
    setSubmitError('')
    try {
      const mergedCustomFieldData = {
        ...customFieldValues,
        ...(form.subcategory ? { subcategory: form.subcategory } : {}),
      }
      const created = await addTicket({ ...form, tags, customFieldData: mergedCustomFieldData })
      // The ticket exists from here on, so a failed file must not look like a failed ticket
      const uploads = await Promise.allSettled(attachments.map(f => uploadAttachment(created._uuid, f)))
      const failed = attachments.filter((_, i) => uploads[i].status === 'rejected')
      if (failed.length) addToast(`Ticket submitted, but not attached: ${failed.map(f => f.name).join(', ')}`, 'error')
      else addToast('Ticket Submitted', 'success')
      navigate(isEndUser ? '/tickets/my-portal' : '/tickets/mine')
    } catch (err) {
      const msg = err.message || 'Failed to submit ticket'
      setSubmitError(msg)
      addToast(msg, 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const inputCls = (key) => `glass-input w-full text-sm ${errors[key] ? 'border-rose-500 text-rose-600 dark:text-rose-400 focus:border-rose-500' : ''}`
  const labelCls = 'block text-xs font-bold t-sub uppercase tracking-wider mb-1'

  return (
    <div className="w-full space-y-2 animate-fade-in">
      <div className="pb-0.5">
        <h1 className="text-xl font-bold t-main">Submit New Ticket</h1>
        <p className="text-sm t-muted mt-0.5">Fill in the details below to create a support request</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* Main form */}
        <form onSubmit={handleSubmit} className="lg:col-span-2 space-y-3">

          {/* Template selector */}
          {!isEndUser && availableTemplates.length > 0 && (
            <Card>
              <div className="flex items-center gap-2 mb-2">
                <LayoutTemplate size={14} className="text-indigo-400" />
                <span className="text-xs font-bold t-main uppercase tracking-wider">Use a Template</span>
              </div>
              <div className="flex items-center gap-2">
                <select
                  className="glass-input flex-1 text-sm"
                  value={selectedTemplate}
                  onChange={e => {
                    const tpl = availableTemplates.find(t => String(t.id) === e.target.value)
                    setSelectedTemplate(e.target.value)
                    setSelectedHistoryTemplate(tpl || null)
                    const subjectOptions = getHistorySubjectSuggestions(allTickets, tpl)
                    setHistorySubjectSuggestions(subjectOptions)
                    setHistorySubjectSearch('')
                    setShowHistorySubjectSuggestions(false)
                    if (tpl) {
                      setSelectedIssueCategory('')
                      setSelectedIssueTemplate('')
                      setForm(f => ({
                        ...f,
                        subject:     tpl.subject || f.subject,
                        description: tpl.description_template || tpl.description || f.description,
                        priority:    tpl.priority || f.priority,
                        type:        tpl.type || f.type,
                        category:    tpl.category || f.category,
                        subcategory: tpl.category && tpl.category !== f.category ? '' : f.subcategory,
                        group_id:    tpl.group_id || f.group_id,
                      }))
                      if (tpl.custom_field_data && typeof tpl.custom_field_data === 'object') setCustomFieldValues(tpl.custom_field_data)
                      if (Array.isArray(tpl.tags)) setTags(tpl.tags)
                    }
                  }}
                >
                  <option value="">— Select a template —</option>
                  {availableTemplates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                {selectedTemplate && (
                  <button type="button" onClick={() => { setSelectedTemplate(''); setSelectedHistoryTemplate(null); setHistorySubjectSuggestions([]) }} className="text-[11px] t-muted hover:text-rose-400 transition-colors px-2 py-1 rounded-lg border border-glass">
                    Clear
                  </button>
                )}
              </div>
            </Card>
          )}

          <Card>
            <CardHeader title="Category" />
            <select
              className="glass-input w-full text-sm"
              value={selectedIssueCategory}
              onChange={e => {
                setSelectedIssueCategory(e.target.value)
                setSelectedTemplate('')
                setSelectedHistoryTemplate(null)
                setSelectedIssueTemplate('')
                setIssueSearchTerm('')
                setShowIssueSuggestions(false)
                setDuplicates([])
                setDupDismissed(false)
                setForm(f => ({ ...f, subject: '', description: '', category: '', subcategory: '' }))
              }}
            >
              <option value="">— Select Category —</option>
              {issueCategories.map(category => <option key={category} value={category}>{category}</option>)}
            </select>
          </Card>

          {/* Ticket Type */}
          <Card>
            <CardHeader title="Ticket Type" />
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(TICKET_TYPE_CONFIG).filter(([key]) => key !== 'internal-activity' || !isEndUser).map(([key, cfg]) => {
                const Icon = cfg.icon
                const active = form.type === key
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setForm(current => {
                        if (key === 'internal-activity') {
                          ownersTouched.current = false
                          return {
                            ...current,
                            type: key,
                            company: 'TIBOS Solutions and Services Pvt Ltd',
                            contactName: '',
                            email: '',
                            phone: '',
                            category: current.category || 'other',
                            owners: [{ user_id: null, name: 'Venkat', email: 'venkat@tibos.in' }],
                          }
                        }
                        if (current.type === 'internal-activity') {
                          const owners = current.owners.filter(owner => owner.email?.toLowerCase() !== 'venkat@tibos.in')
                          return { ...current, type: key, company: '', contactName: '', email: '', phone: '', owners }
                        }
                        return { ...current, type: key }
                      })
                      if (key === 'internal-activity') {
                        setCompanySearchTerm('')
                        setShowCompanySuggestions(false)
                        setTicketCompanySuggestions([])
                      }
                    }}
                    className={`flex items-start gap-2.5 px-3 py-2 rounded-xl border text-left transition-all ${active ? cfg.active : cfg.inactive}`}
                  >
                    <Icon size={18} className={`mt-0.5 flex-shrink-0 ${active ? '' : 't-sub'}`} />
                    <div>
                      <div className="text-sm font-bold">{cfg.label}</div>
                      <div className={`text-xs mt-0.5 leading-snug ${active ? 'opacity-80' : 't-muted'}`}>{cfg.desc}</div>
                    </div>
                  </button>
                )
              })}
            </div>
          </Card>

          {/* Contact info — simplified for end users */}
          <Card className={showCompanySuggestions && matchingCompanies.length > 0 ? 'relative z-30' : ''}>
            <CardHeader title="Contact Information" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {!isEndUser && (
                <div>
                  <label className={labelCls}>Company *</label>
                  <div className="relative">
                    <input
                      className={inputCls('company')}
                      value={form.company}
                      readOnly={form.type === 'internal-activity'}
                      onFocus={() => {
                        if (form.type === 'internal-activity') return
                        setCompanySearchTerm(form.company)
                        setShowCompanySuggestions(true)
                      }}
                      onBlur={() => window.setTimeout(() => setShowCompanySuggestions(false), 150)}
                      onChange={e => {
                        const value = e.target.value
                        setCompanySearchTerm(value)
                        setShowCompanySuggestions(true)
                        setForm(f => ({ ...f, company: value, contactName: '', email: '', phone: '' }))
                        if (errors.company) setErrors(err => ({ ...err, company: '' }))
                      }}
                      placeholder="Start typing a company name"
                      autoComplete="off"
                    />
                    {showCompanySuggestions && matchingCompanies.length > 0 && (
                      <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-glass bg-white dark:bg-slate-900 shadow-xl">
                        {matchingCompanies.map(company => (
                          <button
                            key={company.id || company.company_name}
                            type="button"
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => selectCompany(company)}
                            className="w-full px-3 py-2.5 text-left text-sm t-main whitespace-normal break-words hover:bg-indigo-500/10 transition-colors"
                          >
                            {company.company_name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {errors.company && <p className="text-xs text-rose-500 mt-1">{errors.company}</p>}
                </div>
              )}
              <div>
                <label className={labelCls}>Contact Person *</label>
                <input
                  className={inputCls('contactName')}
                  value={form.contactName}
                  list={form.type === 'internal-activity' ? 'internal-activity-contacts' : undefined}
                  onChange={e => {
                    const value = e.target.value
                    if (form.type !== 'internal-activity') {
                      set('contactName', value)
                      return
                    }
                    const contact = INTERNAL_ACTIVITY_CONTACTS.find(person => person.name.toLowerCase() === value.trim().toLowerCase())
                    setForm(current => ({
                      ...current,
                      contactName: value,
                      email: contact?.email || (INTERNAL_ACTIVITY_CONTACTS.some(person => person.email === current.email) ? '' : current.email),
                    }))
                  }}
                  placeholder="Contact person name"
                  readOnly={isEndUser}
                />
                {form.type === 'internal-activity' && <datalist id="internal-activity-contacts">{INTERNAL_ACTIVITY_CONTACTS.map(person => <option key={person.email} value={person.name} />)}</datalist>}
                {form.type === 'internal-activity' && <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Internal contact suggestions">
                  {INTERNAL_ACTIVITY_CONTACTS.map(person => <button key={person.email} type="button" onClick={() => {
                    setForm(current => ({ ...current, contactName: person.name, email: person.email }))
                    setErrors(current => ({ ...current, contactName: '', email: '' }))
                  }} className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-2 py-1 text-xs t-main hover:bg-emerald-500/10">{person.name}</button>)}
                </div>}
                {errors.contactName && <p className="text-xs text-rose-500 mt-1">{errors.contactName}</p>}
              </div>
              {!isEndUser && (
                <div>
                  <label className={labelCls}>Email *</label>
                  <input
                    type="email"
                    className={inputCls('email')}
                    value={form.email}
                    list={form.type === 'internal-activity' ? 'internal-activity-emails' : undefined}
                    onChange={e => {
                      const value = e.target.value
                      if (form.type !== 'internal-activity') {
                        set('email', value)
                        return
                      }
                      const contact = INTERNAL_ACTIVITY_CONTACTS.find(person => person.email.toLowerCase() === value.trim().toLowerCase())
                      setForm(current => ({ ...current, email: value, ...(contact ? { contactName: contact.name } : {}) }))
                    }}
                    placeholder="user@company.com"
                  />
                  {form.type === 'internal-activity' && <datalist id="internal-activity-emails">{INTERNAL_ACTIVITY_CONTACTS.map(person => <option key={person.email} value={person.email} />)}</datalist>}
                  {form.type === 'internal-activity' && <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Internal email suggestions">
                    {INTERNAL_ACTIVITY_CONTACTS.map(person => <button key={person.email} type="button" onClick={() => {
                      setForm(current => ({ ...current, contactName: person.name, email: person.email }))
                      setErrors(current => ({ ...current, contactName: '', email: '' }))
                    }} className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-2 py-1 text-[11px] t-main hover:bg-emerald-500/10">{person.email}</button>)}
                  </div>}
                  {errors.email && <p className="text-xs text-rose-400 mt-1">{errors.email}</p>}
                </div>
              )}
              <div>
                <label className={labelCls}>Phone</label>
                <input className={inputCls('phone')} value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="+1 (555) 000-0000" />
                {errors.phone && <p className="text-xs text-rose-500 mt-1">{errors.phone}</p>}
              </div>
            </div>
          </Card>

          {/* Ticket details */}
          <Card>
            <CardHeader title="Ticket Details" />
            <div className="space-y-3">
              <div>
                <label className={labelCls}>Subject *</label>
                {selectedIssueCategory ? (
                  <div className="relative">
                    <input
                      className={inputCls('subject')}
                      value={form.subject}
                      onFocus={() => setShowIssueSuggestions(true)}
                      onBlur={() => window.setTimeout(() => setShowIssueSuggestions(false), 150)}
                      onKeyDown={e => { if (e.key === 'Escape') setShowIssueSuggestions(false) }}
                      onChange={e => handleIssueSubjectChange(e.target.value)}
                      placeholder="Choose a suggested subject or type your own"
                    />
                    {showIssueSuggestions && (
                      <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-xl border border-glass bg-white dark:bg-slate-900 shadow-xl">
                        <div className="sticky top-0 border-b border-glass bg-white px-3 py-2 text-xs t-muted dark:bg-slate-900">
                          {matchingIssueTemplates.filter(issue => !issueSearchTerm || issue.subject.toLowerCase().includes(issueSearchTerm.toLowerCase())).length} issue suggestions
                        </div>
                        {matchingIssueTemplates
                          .filter(issue => !issueSearchTerm || issue.subject.toLowerCase().includes(issueSearchTerm.toLowerCase()))
                          .map(issue => (
                            <button
                              key={issue.id}
                              type="button"
                              onMouseDown={e => e.preventDefault()}
                              onClick={() => applyIssueTemplate(issue)}
                              className="w-full px-3 py-2.5 text-left text-sm t-main leading-snug whitespace-normal break-words hover:bg-indigo-500/10 transition-colors"
                            >
                              {issue.subject}
                            </button>
                          ))}
                        {matchingIssueTemplates.filter(issue => !issueSearchTerm || issue.subject.toLowerCase().includes(issueSearchTerm.toLowerCase())).length === 0 && (
                          <div className="px-3 py-2.5 text-sm t-muted">No matching suggested subjects</div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="relative">
                    <input
                      className={inputCls('subject')}
                      value={form.subject}
                      onFocus={() => { if (selectedHistoryTemplate) setShowHistorySubjectSuggestions(true) }}
                      onBlur={() => window.setTimeout(() => setShowHistorySubjectSuggestions(false), 150)}
                      onKeyDown={e => { if (e.key === 'Escape') setShowHistorySubjectSuggestions(false) }}
                      onChange={e => {
                        const value = e.target.value
                        set('subject', value)
                        checkDuplicates(value)
                        if (selectedHistoryTemplate) {
                          setHistorySubjectSearch(value)
                          setShowHistorySubjectSuggestions(true)
                        }
                      }}
                      placeholder="Brief description of the issue"
                    />
                    {selectedHistoryTemplate && showHistorySubjectSuggestions && (
                      <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-xl border border-glass bg-white dark:bg-slate-900 shadow-xl">
                        <div className="px-3 py-2 border-b border-glass text-[10px] font-bold uppercase tracking-wider t-sub">
                          Similar resolved issues · {historySubjectSuggestions.length} suggestion{historySubjectSuggestions.length === 1 ? '' : 's'}
                        </div>
                        {historySubjectSuggestions
                          .filter(item => !historySubjectSearch || item.subject.toLowerCase().includes(historySubjectSearch.toLowerCase()))
                          .map(item => (
                            <button key={item.subject} type="button" onMouseDown={e => e.preventDefault()} onClick={() => applyHistorySubject(item)} className="w-full px-3 py-2.5 text-left text-sm t-main hover:bg-indigo-500/10 transition-colors">
                              <span>{item.subject}</span><span className="ml-2 text-[10px] t-muted">{item.count} tickets</span>
                            </button>
                          ))}
                        {historySubjectSuggestions.filter(item => !historySubjectSearch || item.subject.toLowerCase().includes(historySubjectSearch.toLowerCase())).length === 0 && (
                          <div className="px-3 py-2.5 text-xs t-muted">No matching history subjects. Keep typing to use a manual subject.</div>
                        )}
                        <div className="px-3 py-2 border-t border-glass text-[10px] t-muted">Selecting a subject reuses the template’s description outline. You can edit it.</div>
                      </div>
                    )}
                  </div>
                )}
                {errors.subject && <p className="text-xs text-rose-500 mt-1">{errors.subject}</p>}
                {duplicates.length > 0 && !dupDismissed && (
                  <div className="mt-2">
                    <DuplicateWarning
                      duplicates={duplicates}
                      onDismiss={() => setDupDismissed(true)}
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Category</label>
                  <select
                    className="glass-input w-full text-sm"
                    value={form.category}
                    onChange={e => {
                      set('category', e.target.value)
                      set('subcategory', '')
                    }}
                  >
                    <option value="">— Select Category —</option>
                    {ticketCategories.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Subcategory</label>
                  <select
                    className="glass-input w-full text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                    value={form.subcategory}
                    onChange={e => set('subcategory', e.target.value)}
                    disabled={!form.category}
                  >
                    <option value="">{form.category ? '— Select Subcategory —' : '— Select Category First —'}</option>
                    {availableSubcategories.map(sub => (
                      <option key={sub} value={sub}>{sub}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Asset / Device</label>
                  <input className="glass-input w-full text-sm" value={form.asset} onChange={e => set('asset', e.target.value)} placeholder="e.g. LAPTOP-042" />
                </div>
                {!isEndUser && (
                  <div>
                    <label className={labelCls}>Assign To</label>
                    <select className="glass-input w-full text-sm" value={form.assignee} onChange={e => set('assignee', e.target.value)}>
                      <option value="">— Unassigned —</option>
                      {agents.filter(a => a.id !== 'unassigned' && a.is_active !== false && a.role !== 'user').map(a => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Account owners — the account handler / sales owner CC'd on this
                  ticket's created, resolved and closed emails. Agents only. */}
              {!isEndUser && (
                <div>
                  <label className={labelCls}>
                    Account Owners {form.type !== 'internal-activity' && <span className="text-rose-500">*</span>}
                    <span className="t-sub font-normal normal-case tracking-normal ml-1.5">
                      {form.type === 'internal-activity' ? '(Default: venkat@tibos.in)' : "(CC'd on every status email; auto-filled from company)"}
                    </span>
                  </label>
                  <OwnersInput
                    owners={form.owners}
                    onChange={v => { ownersTouched.current = true; set('owners', v) }}
                    agents={agents}
                  />
                  {errors.owners && <p className="text-xs text-rose-500 mt-1">{errors.owners}</p>}
                </div>
              )}

              {/* Custom fields for selected category */}
              {form.category && customFields && (customFields[form.category] || []).length > 0 && (
                <div className="space-y-2.5 pt-1 border-t border-glass">
                  <div className="text-[10px] font-bold t-sub uppercase tracking-wider">Additional Fields</div>
                  {(customFields[form.category] || []).map(field => (
                    <div key={field.id}>
                      <label className={labelCls}>{field.name}{field.required && ' *'}</label>
                      {field.type === 'textarea' ? (
                        <textarea
                          className="glass-input w-full text-sm resize-none"
                          rows={3}
                          value={customFieldValues[field.id] || ''}
                          onChange={e => setCustomFieldValues(v => ({ ...v, [field.id]: e.target.value }))}
                          placeholder={field.placeholder || ''}
                        />
                      ) : field.type === 'select' ? (
                        <select
                          className="glass-input w-full text-sm"
                          value={customFieldValues[field.id] || ''}
                          onChange={e => setCustomFieldValues(v => ({ ...v, [field.id]: e.target.value }))}
                        >
                          <option value="">— Select —</option>
                          {(field.options || '').split('\n').filter(Boolean).map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      ) : field.type === 'checkbox' ? (
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!!customFieldValues[field.id]}
                            onChange={e => setCustomFieldValues(v => ({ ...v, [field.id]: e.target.checked }))}
                            className="w-4 h-4 rounded accent-indigo-500"
                          />
                          <span className="text-xs t-muted">{field.placeholder || field.name}</span>
                        </label>
                      ) : (
                        <input
                          type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                          className="glass-input w-full text-sm"
                          value={customFieldValues[field.id] || ''}
                          onChange={e => setCustomFieldValues(v => ({ ...v, [field.id]: e.target.value }))}
                          placeholder={field.placeholder || ''}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Priority selector */}
              <div>
                <label className={labelCls}>Priority</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PRIORITIES.map(p => {
                    const ui = PRIORITY_UI[p]
                    const active = form.priority === p
                    return (
                      <button key={p} type="button" onClick={() => set('priority', p)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all ${active ? `${ui.bg} ${ui.border} ${ui.text} ring-1 ${ui.ring}` : 'bg-black/5 dark:bg-white/3 border-glass t-muted hover:bg-black/10 dark:hover:bg-white/8 hover:t-main'}`}>
                        {p.charAt(0).toUpperCase() + p.slice(1)}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <label className={labelCls}>
                  Description * <span className="t-sub font-normal normal-case tracking-normal">(paste an email trail to keep its formatting, or drop a .eml file)</span>
                </label>
                <RichDescription
                  value={form.description}
                  onChange={val => set('description', val)}
                  invalid={!!errors.description}
                  placeholder="Describe the issue — or paste an email conversation here to keep its formatting."
                />
                {errors.description && <p className="text-xs text-rose-500 mt-1">{errors.description}</p>}
              </div>

              {/* Tags */}
              <div>
                <label className={labelCls}>Tags <span className="t-sub font-normal normal-case tracking-normal">(optional)</span></label>
                <TagsInput tags={tags} onChange={setTags} placeholder="Add tags…" />
              </div>

              {/* Attachments */}
              <div>
                <label className={labelCls}>
                  Attachments <span className="t-sub font-normal normal-case tracking-normal">(optional · max 10 MB each)</span>
                </label>

                {/* Hidden file input */}
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={e => { addFiles(e.target.files); e.target.value = '' }}
                />

                {/* Drop zone */}
                <div
                  onClick={() => fileInputRef.current.click()}
                  onDragOver={e => { e.preventDefault(); setDragOver(true) }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={e => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files) }}
                  className={`flex flex-col items-center justify-center gap-1.5 px-4 py-4 rounded-xl border-2 border-dashed cursor-pointer transition-all select-none ${
                    dragOver
                      ? 'border-indigo-400 bg-indigo-400/8 text-indigo-400'
                      : 'border-glass t-muted hover:border-indigo-400/50 hover:bg-black/5 dark:hover:bg-white/3 hover:t-main'
                  }`}
                >
                  <Paperclip size={20} className={dragOver ? 'text-indigo-400' : 'opacity-40'} />
                  <div className="text-center">
                    <p className="text-xs font-semibold">{dragOver ? 'Drop files here' : 'Click to browse or drag & drop'}</p>
                    <p className="text-[11px] opacity-60 mt-0.5">Images, PDFs, documents, logs — up to 10 MB each</p>
                  </div>
                </div>

                {/* File list */}
                {attachments.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {attachments.map((file, idx) => {
                      const isImage = file.type.startsWith('image/')
                      return (
                        <div key={idx} className="flex items-center gap-3 px-3 py-2 rounded-xl glass-card">
                          <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${isImage ? 'bg-indigo-400/15 text-indigo-400' : 'bg-slate-400/15 t-muted'}`}>
                            {isImage ? <ImageIcon size={15} /> : <FileText size={15} />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-medium t-main truncate">{file.name}</p>
                            <p className="text-[10px] t-muted mt-0.5">{fmtSize(file.size)}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeAttachment(idx)}
                            className="p-1 rounded-lg t-muted hover:text-rose-400 hover:bg-rose-400/10 transition-all flex-shrink-0"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      )
                    })}
                    <p className="text-[10px] t-muted pl-1">{attachments.length} file{attachments.length !== 1 ? 's' : ''} selected</p>
                  </div>
                )}
              </div>

            </div>
          </Card>

          {submitError && (
            <div className="flex gap-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 animate-fade-in">
              <AlertTriangle size={16} className="text-rose-500 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <div className="text-xs font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider mb-1">Ticket submission failed</div>
                <pre className="text-xs text-rose-600 dark:text-rose-300/80 whitespace-pre-wrap break-words font-sans">{submitError}</pre>
              </div>
              <button type="button" onClick={() => setSubmitError('')} className="text-rose-400 hover:text-rose-600 transition-colors">✕</button>
            </div>
          )}

          <Button type="submit" variant="primary" size="lg" disabled={submitting} className="w-full shadow-glow-indigo">
            {submitting
              ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Submitting…</>
              : <><Send size={15} /> Submit Ticket</>}
          </Button>
        </form>

        {/* Sidebar */}
        <div className="space-y-3">
          <KbSuggestions subject={form.subject} />

          {/* SLA info */}
          <Card>
            <CardHeader title="Response Times" />
            <div className="space-y-1.5">
              {PRIORITIES.map(p => {
                const ui = PRIORITY_UI[p]
                const hours = slaSettings[p]
                return (
                  <div key={p} className={`flex items-center justify-between px-3 py-1.5 rounded-lg border transition-all ${form.priority === p ? `${ui.bg} ${ui.border}` : 'bg-black/5 dark:bg-white/3 border-glass'}`}>
                    <span className={`text-xs font-bold ${form.priority === p ? ui.text : 't-muted'}`}>
                      {p.charAt(0).toUpperCase() + p.slice(1)}
                    </span>
                    <span className="text-xs t-muted">{hours < 2 ? `${hours} hr` : `${hours} hrs`}</span>
                  </div>
                )
              })}
            </div>
          </Card>

          {/* Tips */}
          <Card>
            <div className="flex gap-2 mb-2">
              <Info size={14} className="text-indigo-500 dark:text-indigo-400 mt-0.5 flex-shrink-0" />
              <span className="text-xs font-bold t-main uppercase tracking-wider">Tips for faster resolution</span>
            </div>
            <ul className="space-y-1.5 text-xs t-muted leading-relaxed">
              <li>• Include asset tags or device names when relevant</li>
              <li>• List any error messages exactly as they appear</li>
              <li>• Describe steps you've already tried</li>
              <li>• Note how many users are affected</li>
              <li>• Include relevant screenshots in comments after submission</li>
            </ul>
          </Card>

          {/* Critical warning */}
          {form.priority === 'critical' && (
            <div className="flex gap-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 animate-fade-in">
              <AlertTriangle size={16} className="text-rose-500 dark:text-rose-400 flex-shrink-0 mt-0.5" />
              <div className="text-xs text-rose-600 dark:text-rose-300/80">
                <div className="font-bold mb-1 uppercase tracking-wider">Critical priority selected</div>
                This will immediately alert the security/infrastructure team. Use only for active outages or security incidents.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
