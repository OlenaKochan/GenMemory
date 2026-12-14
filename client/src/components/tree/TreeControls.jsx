// Tree page controls: view switcher, generation selector, person search, zoom buttons and the personal settings drawer.
import { Crosshair, LayoutList, Maximize, Minus, Network, Plus, Search, SunMedium, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useTree } from '../../context/TreeContext.jsx';
import { translate, useI18n } from '../../i18n/index.jsx';
import { fullName, lifeSpan } from '../../lib/format.js';
import { Avatar, Switch, useDialogFocus } from '../ui/index.js';

// Toolbar pieces for the Tree page: view switcher, generation selector, search, zoom controls.

const MODES = [
  { id: 'tree', icon: Network },
  { id: 'fan', icon: SunMedium },
  { id: 'list', icon: LayoutList },
];

export function ViewModeSwitcher({ value, onChange }) {
  return (
    <div role="radiogroup" aria-label={translate('tree.viewMode')} className="flex rounded-xl bg-forest-900/5 p-1 dark:bg-white/10">
      {MODES.map(({ id, icon: Icon }) => {
        const label = translate(`tree.modes.${id}`);
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value === id}
            aria-label={translate('tree.modeView', { mode: label })}
            onClick={() => onChange(id)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition
              ${value === id ? 'bg-white text-forest-800 shadow-sm dark:bg-forest-700 dark:text-white' : 'text-forest-900/65 hover:text-forest-900 dark:text-cream-100/70'}`}
          >
            <Icon className="size-4" aria-hidden />
            <span className="hidden sm:inline">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

export const GENERATION_OPTIONS = [1, 2, 3, 4, 5];

/** 1, 2, 3, 4, 5+ — 5+ means "all generations" (stored as 99). */
export function GenerationSelector({ value, onChange }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="muted hidden md:inline">{translate('tree.generations')}</span>
      <select
        value={value >= 5 ? 99 : value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="input w-auto py-1.5 pr-8"
        aria-label={translate('tree.generationsLabel')}
      >
        {GENERATION_OPTIONS.map((n) => <option key={n} value={n === 5 ? 99 : n}>{n === 5 ? '5+' : n}</option>)}
      </select>
    </label>
  );
}

/** Search box with suggestions; choosing a person calls onPick(id). Arrow keys + Enter supported. */
export function PersonSearch({ persons, onPick, placeholder = translate('tree.findPerson'), className = '' }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return persons
      .filter((p) => `${p.first_name} ${p.last_name ?? ''} ${p.maiden_name ?? ''}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [persons, query]);

  const pick = (p) => {
    onPick(p.id);
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === 'Enter' && results[active]) { e.preventDefault(); pick(results[active]); }
    if (e.key === 'Escape') setOpen(false);
  };

  return (
    <div className={`relative ${className}`}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-forest-900/40" aria-hidden />
      <input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        className="input py-2 pl-9"
        role="combobox"
        aria-expanded={open && results.length > 0}
        aria-controls="person-search-results"
        aria-label={translate('tree.searchPeople')}
      />
      {open && query && (
        <ul id="person-search-results" role="listbox" className="absolute top-full z-40 mt-1 max-h-80 w-full min-w-64 animate-scale-in overflow-auto rounded-xl border border-forest-900/10 bg-white py-1 shadow-lift dark:border-white/10 dark:bg-forest-900">
          {results.length === 0 && <li className="muted px-3 py-2 text-sm">{translate('common.noOneFound')}</li>}
          {results.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
                className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm ${i === active ? 'bg-forest-50 dark:bg-white/10' : ''}`}
              >
                <Avatar person={p} size="xs" />
                <span className="flex-1 truncate">{fullName(p)}</span>
                <span className="muted text-xs">{lifeSpan(p)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Floating zoom controls. */
export function TreeControls({ onZoomIn, onZoomOut, onFit, onCenter }) {
  const items = [
    { label: translate('tree.controls.zoomIn'), icon: Plus, onClick: onZoomIn },
    { label: translate('tree.controls.zoomOut'), icon: Minus, onClick: onZoomOut },
    { label: translate('tree.controls.fit'), icon: Maximize, onClick: onFit },
    { label: translate('tree.controls.center'), icon: Crosshair, onClick: onCenter },
  ];
  return (
    <div className="absolute right-3 bottom-3 z-10 flex flex-col overflow-hidden rounded-xl border border-forest-900/10 bg-white shadow-soft dark:border-white/10 dark:bg-forest-900">
      {items.map(({ label, icon: Icon, onClick }) => (
        <button key={label} type="button" onClick={onClick} title={label} aria-label={label} className="flex size-10 items-center justify-center text-forest-800 transition hover:bg-mint-50 dark:text-cream-100 dark:hover:bg-white/10">
          <Icon className="size-4" />
        </button>
      ))}
    </div>
  );
}

// key → i18n keys treeSettings.<key> (label) and treeSettings.<key>Hint (optional description)
export const TREE_SETTING_OPTIONS = [
  { key: 'showPhotos' },
  { key: 'showDates' },
  { key: 'showRelationship', hint: true },
  { key: 'showDeceased', hint: true },
  { key: 'showEventIcons' },
  { key: 'showBirthdays' },
  { key: 'showAnniversaries' },
  { key: 'showEditButtons' },
  { key: 'showBioPreview' },
  { key: 'showFacts' },
];

/** The list of switches, reused in the tree drawer and on the Settings page. */
export function TreeSettingsForm() {
  const { settings, updateSettings } = useTree();
  const { t } = useI18n();
  return (
    <div className="divide-y divide-forest-900/6 dark:divide-white/10">
      {TREE_SETTING_OPTIONS.map((o) => (
        <Switch
          key={o.key}
          label={t(`treeSettings.${o.key}`)}
          description={o.hint ? t(`treeSettings.${o.key}Hint`) : undefined}
          checked={Boolean(settings[o.key])}
          onChange={(v) => updateSettings({ [o.key]: v })}
        />
      ))}
    </div>
  );
}

/** Drawer from the right with personal tree-view settings. */
export function TreeSettingsDrawer({ open, onClose }) {
  const { t } = useI18n();
  const ref = useRef(null);
  useDialogFocus(open, onClose, ref);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 animate-fade-in bg-forest-950/30" onClick={onClose} aria-hidden />
      <aside ref={ref} role="dialog" aria-modal="true" aria-labelledby="tree-settings-title" className="absolute inset-y-0 right-0 flex w-full max-w-sm animate-slide-in-right flex-col bg-white shadow-lift dark:bg-forest-900">
        <header className="flex items-center justify-between border-b border-forest-900/8 px-5 py-4 dark:border-white/10">
          <div>
            <h2 id="tree-settings-title" className="text-lg font-semibold">{t('treeSettings.title')}</h2>
            <p className="muted text-xs">{t('treeSettings.personal')}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 hover:bg-forest-900/5" aria-label={t('treeSettings.closeSettings')}><X className="size-5" /></button>
        </header>
        <div className="overflow-y-auto px-5 py-3"><TreeSettingsForm /></div>
      </aside>
    </div>
  );
}
