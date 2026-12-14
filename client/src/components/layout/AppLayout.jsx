import { Images, LayoutDashboard, LogOut, Menu, Network, Settings, UserRound, Wand2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { translate, useI18n } from '../../i18n/index.jsx';
import { fullName } from '../../lib/format.js';
import { ErrorBoundary } from '../ErrorBoundary.jsx';
import { Avatar, useDialogFocus } from '../ui/index.js';
import { InvitationsBell } from './InvitationsBell.jsx';

export function Logo({ compact = false, className = '' }) {
  return (
    <span className={`flex items-center gap-2.5 ${className}`}>
      <img src="/logo.jpg" alt="" className="size-10 shrink-0 rounded-xl object-cover mix-blend-multiply dark:mix-blend-normal dark:rounded-full" />
      {!compact && (
        <span className="leading-tight">
          <span className="block font-serif text-lg font-bold text-forest-800 dark:text-mint-200">GenMemory</span>
          <span className="block text-[11px] font-medium tracking-wide text-forest-600/80 dark:text-mint-300/70">{translate('app.slogan')}</span>
        </span>
      )}
    </span>
  );
}

export const NAV_ITEMS = [
  { to: '/', label: 'nav.dashboard', icon: LayoutDashboard, end: true },
  { to: '/tree', label: 'nav.tree', icon: Network },
  { to: '/photos', label: 'nav.photos', icon: Images },
  { to: '/restoration', label: 'nav.restoration', icon: Wand2 },
  { to: '/profile', label: 'nav.profile', icon: UserRound },
  { to: '/settings', label: 'nav.settings', icon: Settings },
];

function NavContent({ onNavigate }) {
  const { user, logout } = useAuth();
  const { t } = useI18n();

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 px-5 pt-5 pb-4">
        <Logo />
        <InvitationsBell />
      </div>

      <nav aria-label={t('nav.main')} className="flex-1 space-y-1 px-3">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors
              ${isActive ? 'bg-forest-700 text-white shadow-sm' : 'text-forest-900/75 hover:bg-forest-900/5 hover:text-forest-900 dark:text-cream-100/75 dark:hover:bg-white/10'}`}
          >
            <Icon className="size-[18px]" aria-hidden />
            {t(label)}
          </NavLink>
        ))}
      </nav>

      <div className="m-3 rounded-2xl bg-mint-50 p-3 dark:bg-forest-800/60">
        <div className="flex items-center gap-3">
          <Avatar person={user} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{fullName(user)}</p>
            <p className="muted truncate text-xs">{user?.email}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => logout()}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-forest-900/10 bg-white py-2 text-sm font-medium hover:bg-forest-50 dark:border-white/10 dark:bg-forest-900 dark:hover:bg-forest-800"
        >
          <LogOut className="size-4" aria-hidden /> {t('nav.logout')}
        </button>
      </div>
    </div>
  );
}

/** Fixed sidebar on desktop. */
export function Sidebar() {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-forest-900/8 bg-white/80 backdrop-blur lg:block dark:border-white/10 dark:bg-forest-900/80">
      <NavContent />
    </aside>
  );
}

/** Slide-in drawer for tablet and mobile. */
export function MobileDrawer({ open, onClose }) {
  const ref = useRef(null);
  useDialogFocus(open, onClose, ref);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 lg:hidden">
      <div className="absolute inset-0 animate-fade-in bg-forest-950/40" onClick={onClose} aria-hidden />
      <div ref={ref} role="dialog" aria-modal="true" aria-label={translate('nav.main')} className="absolute inset-y-0 left-0 w-72 max-w-[85vw] animate-slide-in-left bg-white shadow-lift dark:bg-forest-900">
        <button type="button" onClick={onClose} aria-label={translate('common.closeMenu')} className="absolute top-5 right-3 rounded-lg p-1.5 hover:bg-forest-900/5">
          <X className="size-5" />
        </button>
        <NavContent onNavigate={onClose} />
      </div>
    </div>
  );
}

/** Shell for all logged-in pages: sidebar on desktop, header + drawer on smaller screens. */
export function AppLayout() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2">
        {translate('app.skipToContent')}
      </a>
      <Sidebar />
      <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />

      <div className="lg:pl-64">
        <Header onMenu={() => setDrawerOpen(true)} />
        {/* key on pathname replays the fade-in on every page change */}
        <main id="main" key={location.pathname} className="animate-fade-in">
          <ErrorBoundary><Outlet /></ErrorBoundary>
        </main>
      </div>
    </div>
  );
}

export function Header({ onMenu }) {
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-forest-900/8 bg-white/85 px-4 backdrop-blur lg:hidden dark:border-white/10 dark:bg-forest-900/85">
      <button type="button" onClick={onMenu} className="rounded-xl p-2 hover:bg-forest-900/5 dark:hover:bg-white/10" aria-label={translate('common.openMenu')}>
        <Menu className="size-6" />
      </button>
      <Logo />
      <div className="ml-auto"><InvitationsBell align="right" /></div>
    </header>
  );
}

/** Standard page heading + content width. */
export function Page({ title, subtitle, actions, children, wide = false }) {
  return (
    <div className={`mx-auto w-full px-4 py-6 sm:px-6 lg:px-8 lg:py-8 ${wide ? 'max-w-[1600px]' : 'max-w-6xl'}`}>
      {(title || actions) && (
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold sm:text-3xl">{title}</h1>
            {subtitle && <p className="muted mt-1 text-sm">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
}
