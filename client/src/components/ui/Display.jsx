// Small display components: Avatar (+ upload), Badge, Card, StatCard, Spinner, EmptyState, ErrorState, Tabs.
import { AlertTriangle, Camera, Loader2, RefreshCw } from 'lucide-react';
import { useRef, useState } from 'react';
import { useToast } from '../../context/ToastContext.jsx';
import { translate } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { initials } from '../../lib/format.js';

const AVATAR_SIZES = { xs: 'size-7 text-[10px]', sm: 'size-9 text-xs', md: 'size-12 text-sm', lg: 'size-20 text-xl', xl: 'size-28 text-3xl' };
const GENDER_TINT = {
  male: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
  female: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200',
};

/** Photo or initials. `person` can be a user or a person row. */
export function Avatar({ person, src, size = 'md', className = '' }) {
  const url = src ?? person?.avatar_url;
  const tint = GENDER_TINT[person?.gender] || 'bg-mint-100 text-forest-800 dark:bg-forest-800 dark:text-mint-200';
  return (
    <span className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold ${AVATAR_SIZES[size]} ${url ? 'bg-cream-100' : tint} ${className}`}>
      {url ? <img src={url} alt="" loading="lazy" className="size-full object-cover" /> : <span aria-hidden>{initials(person)}</span>}
    </span>
  );
}

/**
 * Avatar with a camera button that uploads a new picture (form field "avatar") to `uploadUrl`.
 * Used for people in a tree and for the user's own profile photo.
 */
export function AvatarUpload({ person, size = 'lg', canEdit = true, uploadUrl, label, successMessage, onUploaded }) {
  const toast = useToast();
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);

  const upload = async (file) => {
    if (!file || uploading) return;
    const form = new FormData();
    form.append('avatar', file);
    setUploading(true);
    try {
      const result = await api.post(uploadUrl, form);
      toast.success(successMessage);
      onUploaded?.(result);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="relative shrink-0">
      <Avatar person={person} size={size} className={uploading ? 'opacity-50' : ''} />
      {canEdit && (
        <>
          <button type="button" disabled={uploading} onClick={() => inputRef.current?.click()} aria-label={label}
            className="absolute -right-1 -bottom-1 rounded-full border-2 border-white bg-forest-700 p-1.5 text-white shadow hover:bg-forest-800 dark:border-forest-900">
            <Camera className={size === 'xl' ? 'size-4' : 'size-3.5'} />
          </button>
          <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
        </>
      )}
    </div>
  );
}

const BADGE_TONES = {
  green: 'bg-forest-100 text-forest-800 dark:bg-forest-800 dark:text-mint-200',
  mint: 'bg-mint-100 text-forest-800 dark:bg-forest-800 dark:text-mint-200',
  cream: 'bg-cream-200 text-forest-900 dark:bg-white/10 dark:text-cream-100',
  gray: 'bg-forest-900/6 text-forest-900/70 dark:bg-white/10 dark:text-cream-100/70',
  amber: 'bg-amber-100 text-amber-900',
  red: 'bg-red-100 text-red-800',
  blue: 'bg-sky-100 text-sky-800',
};

export function Badge({ tone = 'green', children, className = '' }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${BADGE_TONES[tone]} ${className}`}>{children}</span>;
}

export function Card({ title, action, children, className = '', bodyClassName = 'p-5' }) {
  return (
    <section className={`card ${className}`}>
      {title && (
        <header className="flex items-center justify-between gap-3 border-b border-forest-900/8 px-5 py-3.5 dark:border-white/10">
          <h2 className="font-serif text-base font-semibold">{title}</h2>
          {action}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function StatCard({ icon: Icon, label, value, tone = 'forest' }) {
  const tones = {
    forest: 'bg-forest-100 text-forest-700 dark:bg-forest-800 dark:text-mint-300',
    mint: 'bg-mint-100 text-forest-700 dark:bg-forest-800 dark:text-mint-300',
    cream: 'bg-cream-200 text-forest-800 dark:bg-forest-800 dark:text-cream-200',
  };
  return (
    <div className="card flex items-center gap-4 p-4 transition hover:-translate-y-0.5 hover:shadow-lift">
      <span className={`flex size-11 items-center justify-center rounded-xl ${tones[tone]}`}><Icon className="size-5" aria-hidden /></span>
      <div>
        <p className="text-2xl font-semibold leading-tight">{value ?? '–'}</p>
        <p className="muted text-xs font-medium">{label}</p>
      </div>
    </div>
  );
}

export function Spinner({ label = translate('common.loading'), className = '' }) {
  return (
    <span role="status" className={`inline-flex items-center gap-2 text-sm muted ${className}`}>
      <Loader2 className="size-5 animate-spin text-forest-600" aria-hidden />
      <span>{label}…</span>
    </span>
  );
}

export function PageLoader({ label }) {
  return <div className="flex min-h-[40vh] items-center justify-center"><Spinner label={label} /></div>;
}

export function EmptyState({ icon: Icon, title, message, action, className = '' }) {
  return (
    <div className={`flex flex-col items-center justify-center px-6 py-12 text-center ${className}`}>
      {Icon && <span className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-mint-100 text-forest-700 dark:bg-forest-800 dark:text-mint-300"><Icon className="size-7" aria-hidden /></span>}
      <h3 className="font-serif text-lg font-semibold">{title}</h3>
      {message && <p className="muted mt-1 max-w-sm text-sm">{message}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <span className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-red-50 text-red-600"><AlertTriangle className="size-6" aria-hidden /></span>
      <p className="font-medium">{translate('common.somethingWrong')}</p>
      <p className="muted mt-1 max-w-sm text-sm">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-4 inline-flex items-center gap-2 rounded-xl border border-forest-900/15 px-4 py-2 text-sm font-medium hover:bg-forest-50">
          <RefreshCw className="size-4" aria-hidden /> {translate('common.tryAgain')}
        </button>
      )}
    </div>
  );
}

export function Alert({ tone = 'error', children }) {
  const styles = tone === 'error'
    ? 'border-red-200 bg-red-50 text-red-800'
    : tone === 'info' ? 'border-cream-300 bg-cream-100 text-forest-900' : 'border-forest-200 bg-forest-50 text-forest-900';
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm ${styles}`}>{children}</div>;
}

/** Accessible tab list. tabs: [{ id, label, icon }] */
export function Tabs({ tabs, active, onChange, className = '' }) {
  const onKeyDown = (e) => {
    const i = tabs.findIndex((t) => t.id === active);
    if (e.key === 'ArrowRight') onChange(tabs[(i + 1) % tabs.length].id);
    if (e.key === 'ArrowLeft') onChange(tabs[(i - 1 + tabs.length) % tabs.length].id);
  };
  return (
    <div role="tablist" className={`flex flex-wrap gap-1 ${className}`} onKeyDown={onKeyDown}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={active === t.id}
          tabIndex={active === t.id ? 0 : -1}
          onClick={() => onChange(t.id)}
          className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors
            ${active === t.id ? 'bg-forest-700 text-white' : 'text-forest-900/70 hover:bg-forest-900/5 dark:text-cream-100/70 dark:hover:bg-white/10'}`}
        >
          {t.icon && <t.icon className="size-4" aria-hidden />}
          {t.label}
        </button>
      ))}
    </div>
  );
}
