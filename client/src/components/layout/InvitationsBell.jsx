import { Bell, Check, X } from 'lucide-react';
import { useState } from 'react';
import { useInvitations } from '../../context/InvitationsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { Button, usePopover } from '../ui/index.js';
import { RoleBadge } from './TreeSwitcher.jsx';

/** One incoming invitation with Accept / Decline (shown in the bell). */
function IncomingInvitation({ invitation: inv }) {
  const { accept, decline } = useInvitations();
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(null); // 'accept' | 'decline' | null

  const run = async (action) => {
    if (busy) return;
    setBusy(action);
    try {
      if (action === 'accept') {
        await accept(inv.id);
        toast.success(t('incoming.accepted', { tree: inv.tree_name }));
      } else {
        await decline(inv.id);
        toast.info(t('incoming.declined'));
      }
    } catch (e) {
      toast.error(e.message);
      setBusy(null);
    }
  };

  return (
    <div className="py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold">{inv.tree_name}</p>
          <p className="muted text-xs">{t('incoming.from', { name: `${inv.inviter_first_name ?? ''} ${inv.inviter_last_name ?? ''}`.trim() })}</p>
        </div>
        <RoleBadge role={inv.role} />
      </div>
      <div className="mt-3 flex gap-2">
        <Button size="sm" icon={Check} loading={busy === 'accept'} disabled={Boolean(busy)} onClick={() => run('accept')}>{t('incoming.accept')}</Button>
        <Button size="sm" variant="secondary" icon={X} loading={busy === 'decline'} disabled={Boolean(busy)} onClick={() => run('decline')}>{t('incoming.decline')}</Button>
      </div>
    </div>
  );
}

/** Bell with the number of pending invitations and a dropdown list. */
export function InvitationsBell({ align = 'left' }) {
  const { invitations } = useInvitations();
  const { t } = useI18n();
  const [open, setOpen, ref] = usePopover();
  const count = invitations.length;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={count ? t('incoming.bellCount', { count }) : t('incoming.bell')}
        title={count ? t('incoming.bellCount', { count }) : t('incoming.bell')}
        className="relative rounded-xl p-2 text-forest-800 transition hover:bg-forest-900/5 dark:text-cream-100 dark:hover:bg-white/10"
      >
        <Bell className="size-5" aria-hidden />
        {count > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white ring-2 ring-white dark:ring-forest-900" aria-hidden>
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label={t('incoming.title')}
          className={`absolute top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] animate-scale-in rounded-2xl border border-forest-900/10 bg-white p-4 shadow-lift dark:border-white/10 dark:bg-forest-900 ${align === 'right' ? 'right-0' : 'left-0'}`}>
          <p className="mb-1 font-serif text-base font-semibold">{t('incoming.title')}</p>
          {count === 0 ? <p className="muted py-3 text-sm">{t('incoming.none')}</p> : (
            <div className="max-h-96 divide-y divide-forest-900/8 overflow-y-auto dark:divide-white/10">
              {invitations.map((inv) => <IncomingInvitation key={inv.id} invitation={inv} />)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
