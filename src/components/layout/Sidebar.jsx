import { useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Ticket, PlusCircle, Settings, BarChart3,
  ChevronLeft, ChevronRight, LogOut, Zap, List, Trash2, BookOpen, Mail, Activity, Building2, LifeBuoy
} from 'lucide-react'
import { useUserStore }   from '../../stores/userStore'
import { useUiStore }     from '../../stores/uiStore'
import { useAdminStore }  from '../../stores/adminStore'
import { useTicketStore } from '../../stores/ticketStore'
import { useT }           from '../../utils/i18n'
import { HelpModal }      from './HelpModal'
import { inTechApp }      from '../../utils/techApp'

// Same pages as before, grouped by what they are for.
const GROUPS = [
  { items: [
    { to: '/dashboard',         icon: LayoutDashboard, key: 'dashboard',    staffOnly: true, color: 'text-indigo-400' },
  ] },
  { title: 'navWork', items: [
    { to: '/tickets',           icon: List,            key: 'allTickets',   staffOnly: true, color: 'text-blue-400' },
    { to: '/tickets/mine',      icon: Ticket,          key: 'myTickets',    staffOnly: true, color: 'text-sky-400', badge: 'unassigned' },
    { to: '/tickets/new',       icon: PlusCircle,      key: 'submitTicket',                  color: 'text-emerald-400' },
    { to: '/tickets/my-portal', icon: Ticket,          key: 'myTickets',    userOnly: true,  color: 'text-sky-400' },
    { to: '/knowledge',         icon: BookOpen,        key: 'knowledge',    staffOnly: true, color: 'text-amber-400' },
    { to: '/email-log',         icon: Mail,            key: 'email',        staffOnly: true, color: 'text-rose-400' },
  ] },
  { title: 'navCustomers', items: [
    { to: '/companies',         icon: Building2,       key: 'companies',    staffOnly: true, color: 'text-cyan-400' },
  ] },
  { title: 'navInsights', items: [
    { to: '/analytics',         icon: BarChart3,       key: 'analytics',    staffOnly: true, color: 'text-violet-400' },
    { to: '/activity',          icon: Activity,        key: 'activity',     adminOnly: true, color: 'text-orange-400' },
  ] },
  { title: 'navSetup', items: [
    { to: '/admin',             icon: Settings,        key: 'admin',        adminOnly: true, color: 'text-teal-400' },
    { to: '/deleted',           icon: Trash2,          key: 'deletedItems', staffOnly: true, color: 'text-rose-400', badge: 'deleted' },
  ] },
]

// The technician app shows only what is used from a phone
const APP_GROUPS = [
  { items: [
    { to: '/tech',              icon: Ticket,          key: 'myTickets',    staffOnly: true, color: 'text-sky-400' },
    { to: '/tickets/new',       icon: PlusCircle,      key: 'submitTicket',                  color: 'text-emerald-400' },
    { to: '/tickets/my-portal', icon: Ticket,          key: 'myTickets',    userOnly: true,  color: 'text-sky-400' },
    { to: '/knowledge',         icon: BookOpen,        key: 'knowledge',    staffOnly: true, color: 'text-amber-400' },
  ] },
]

export function Sidebar() {
  const { currentUser, logout } = useUserStore()
  const { sidebarOpen, toggleSidebar } = useUiStore()
  const { companyProfile } = useAdminStore()
  const deletedCount = useTicketStore(s => s.deletedTickets.length)
  const unassignedCount = useTicketStore(s =>
    s.tickets.filter(t => !t.assignee && t.status !== 'resolved' && t.status !== 'closed').length
  )
  const navigate = useNavigate()
  const t = useT()
  const [helpOpen, setHelpOpen] = useState(false)

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  const isAdmin   = currentUser?.role === 'admin'
  const isEndUser = currentUser?.role === 'user'
  const isStaff   = !isEndUser

  return (
    <>
    <aside
      // On mobile: always w-60 (overlay panel).
      // On desktop (lg+): w-60 when open, w-16 when collapsed.
      className={`app-sidebar flex flex-col h-full relative transition-all duration-300 ${
        sidebarOpen ? 'w-60' : 'w-60 lg:w-16'
      }`}
    >
      {/* Logo */}
      <div
        className="app-brand flex items-center gap-3 px-4 h-16 flex-shrink-0"
      >
        {companyProfile?.logo ? (
          <img
            src={companyProfile.logo}
            alt="logo"
            className="w-8 h-8 rounded-xl object-contain flex-shrink-0 bg-white/10 p-0.5"
          />
        ) : (
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center flex-shrink-0 shadow-glow-indigo">
            <Zap size={16} className="text-white" />
          </div>
        )}
        {sidebarOpen && (
          <div className="overflow-hidden">
            <div className="text-sm font-bold leading-none t-main truncate">
              {companyProfile?.name || 'HelpdeskPro'}
            </div>
            <div className="text-[10px] mt-0.5 t-muted opacity-80">
              IT Support
            </div>
          </div>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 px-2 py-3 overflow-y-auto">
        {(inTechApp() ? APP_GROUPS : GROUPS).map((group, i) => {
          const items = group.items.filter(n =>
            (!n.adminOnly || isAdmin) && (!n.staffOnly || isStaff) && (!n.userOnly || isEndUser))
          if (!items.length) return null
          return (
            <div key={group.title || i} className="space-y-0.5">
              {group.title && (sidebarOpen
                ? <div className="px-3 pt-4 pb-1.5 text-[10px] font-bold uppercase tracking-wider t-sub">{t(group.title)}</div>
                : <div className="my-2 border-t" style={{ borderColor: 'var(--c-border)' }} />)}
              {items.map(({ to, icon: Icon, key, color, badge }) => {
                const count = badge === 'unassigned' ? unassignedCount : badge === 'deleted' ? deletedCount : 0
                const label = key === 'deletedItems' ? 'Deleted Items' : t(key)
                return (
                  <NavLink
                    key={to}
                    to={to}
                    end={to === '/tickets'}
                    className={({ isActive }) => isActive ? 'nav-item-active' : 'nav-item'}
                    title={!sidebarOpen ? label : undefined}
                  >
                    <Icon size={16} className={`flex-shrink-0 ${color}`} />
                    {sidebarOpen && <span className="flex-1">{label}</span>}
                    {count > 0 && (
                      <span
                        title={badge === 'unassigned' ? `${count} unassigned ticket${count === 1 ? '' : 's'}` : undefined}
                        className={`${sidebarOpen ? '' : 'absolute top-0.5 right-0.5'} inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold text-white ${badge === 'unassigned' ? 'bg-orange-500' : 'bg-rose-500'}`}
                      >
                        {count}
                      </span>
                    )}
                  </NavLink>
                )
              })}
            </div>
          )
        })}

        {/* Help — tool support (bug fix / modification / question) */}
        <button
          onClick={() => setHelpOpen(true)}
          className="nav-item w-full mt-0.5"
          title={!sidebarOpen ? t('help') : undefined}
        >
          <LifeBuoy size={16} className="flex-shrink-0 text-fuchsia-400" />
          {sidebarOpen && <span className="flex-1 text-left">{t('help')}</span>}
        </button>
      </nav>

      {/* User card */}
      {currentUser && (
        <div className="p-2 flex-shrink-0" style={{ borderTop: '1px solid var(--c-border)' }}>
          <div
            className="flex items-center gap-3 p-2 rounded-lg transition-all cursor-default"
            style={{ '--hover-bg': 'var(--c-hover)' }}
            onMouseEnter={e => e.currentTarget.style.background = 'var(--c-hover)'}
            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
          >
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center flex-shrink-0 text-xs font-bold text-white">
              {currentUser.initials}
            </div>
            {sidebarOpen && (
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium truncate t-main">
                  {currentUser.name}
                </div>
                <div className="text-[10px] truncate capitalize t-muted opacity-80">
                  {currentUser.role}
                </div>
              </div>
            )}
            {sidebarOpen && (
              <button
                onClick={handleLogout}
                className="p-1.5 rounded-lg transition-all hover:bg-rose-500/20 hover:text-rose-500 dark:hover:text-rose-400 t-sub"
                title={t('logout')}
              >
                <LogOut size={14} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Collapse toggle — desktop only */}
      <button
        onClick={toggleSidebar}
        className="hidden lg:flex absolute -right-3 top-20 w-6 h-6 rounded-full items-center justify-center transition-all z-10 hover:bg-indigo-600 hover:text-white"
        style={{
          background: 'var(--c-card-bg)',
          border: '1px solid var(--c-border)',
          color: 'var(--c-text-40)',
          boxShadow: 'var(--c-card-shadow)',
        }}
      >
        {sidebarOpen ? <ChevronLeft size={12} /> : <ChevronRight size={12} />}
      </button>
    </aside>

    <HelpModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  )
}
