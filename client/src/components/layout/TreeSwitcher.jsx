import { Check, ChevronDown, Plus } from 'lucide-react';
import { useState } from 'react';
import { useToast } from '../../context/ToastContext.jsx';
import { useTree } from '../../context/TreeContext.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { CreateTreeModal } from '../TreeModals.jsx';
import { usePopover } from '../ui/index.js';

const ROLE_TONE = {
  owner: 'bg-forest-100 text-forest-800 dark:bg-forest-800 dark:text-mint-200',
  editor: 'bg-mint-100 text-forest-800 dark:bg-forest-800 dark:text-mint-200',
  viewer: 'bg-cream-200 text-forest-900 dark:bg-white/10 dark:text-cream-100',
};

export function RoleBadge({ role }) {
  const { t } = useI18n();
  const key = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' }[role];
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${ROLE_TONE[role]}`}>{t(`roles.${key}`)}</span>;
}

/**
 * "Current tree ▼" at the top of the Tree page: lists every tree the user can access
 * (own trees and trees they were invited to) and offers "Create tree".
 * Choosing one only changes which tree the pages show; memberships are never modified.
 */
export function TreeSwitcher() {
  const { trees, treeId, setTreeId } = useTree();
  const { t } = useI18n();
  const toast = useToast();
  const [open, setOpen, ref] = usePopover();
  const [createOpen, setCreateOpen] = useState(false);

  if (!trees?.length) return null;
  const current = trees.find((x) => x.id === treeId) || trees[0];

  const choose = (tree) => {
    setOpen(false);
    if (tree.id !== treeId) {
      setTreeId(tree.id);
      toast.info(t('switcher.switched', { tree: tree.name }));
    }
  };

  return (
    <div className="relative min-w-0" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${t('switcher.label')}: ${current.name}`}
        className="flex max-w-full items-center gap-1.5 rounded-lg px-1.5 py-0.5 -ml-1.5 text-left transition hover:bg-forest-900/5 dark:hover:bg-white/10"
      >
        <h1 className="truncate font-serif text-lg font-semibold">{current.name}</h1>
        <ChevronDown className={`size-4 shrink-0 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>

      {open && (
        <div className="absolute top-full left-0 z-50 mt-1.5 w-72 max-w-[calc(100vw-1.5rem)] animate-scale-in overflow-hidden rounded-xl border border-forest-900/10 bg-white shadow-lift dark:border-white/10 dark:bg-forest-900">
          <p className="muted px-3 pt-2.5 pb-1 text-[11px] font-semibold tracking-wider uppercase">{t('switcher.switch')}</p>
          <ul role="listbox" aria-label={t('switcher.switch')} className="max-h-72 overflow-y-auto pb-1">
            {trees.map((tree) => (
              <li key={tree.id} role="option" aria-selected={tree.id === current.id}>
                <button type="button" onClick={() => choose(tree)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-mint-50 dark:hover:bg-white/5">
                  <span className="w-4 shrink-0">{tree.id === current.id && <Check className="size-4 text-forest-700" aria-hidden />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{tree.name}</span>
                    <RoleBadge role={tree.role} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => { setOpen(false); setCreateOpen(true); }} className="flex w-full items-center gap-2 border-t border-forest-900/8 px-3 py-2.5 text-sm font-medium text-forest-700 hover:bg-mint-50 dark:border-white/10 dark:text-mint-300 dark:hover:bg-white/5">
            <Plus className="size-4" aria-hidden /> {t('switcher.create')}
          </button>
        </div>
      )}
      <CreateTreeModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
