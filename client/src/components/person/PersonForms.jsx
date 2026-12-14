// Person forms: the person fields (create/edit) and adding a parent, partner or child.
import { Baby, Heart, Info, UserRound } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useToast } from '../../context/ToastContext.jsx';
import { useTree } from '../../context/TreeContext.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { emptyToNull, fullName, genderOptions, todayIso } from '../../lib/format.js';
import { Alert, Button, Checkbox, Input, Select, Textarea } from '../ui/index.js';

export const emptyPerson = (overrides = {}) => ({
  firstName: '', lastName: '', maidenName: '', gender: 'unspecified', birthDate: '', birthPlace: '',
  deathDate: '', deathPlace: '', isDeceased: false, biography: '', extraInfo: '', ...overrides,
});

/** Converts an API person row to form values. */
export const personToForm = (p) => emptyPerson({
  firstName: p.first_name ?? '', lastName: p.last_name ?? '', maidenName: p.maiden_name ?? '',
  gender: p.gender, birthDate: p.birth_date ?? '', birthPlace: p.birth_place ?? '',
  deathDate: p.death_date ?? '', deathPlace: p.death_place ?? '', isDeceased: Boolean(p.is_deceased),
  biography: p.biography ?? '', extraInfo: p.extra_info ?? '',
});

export function validatePerson(f, t) {
  const errors = {};
  const today = todayIso();
  if (!f.firstName.trim()) errors.firstName = t('personForm.validation.firstName');
  if (f.birthDate && f.birthDate > today) errors.birthDate = t('personForm.validation.birthFuture');
  if (f.deathDate && f.deathDate > today) errors.deathDate = t('personForm.validation.deathFuture');
  if (f.birthDate && f.deathDate && f.deathDate < f.birthDate) errors.deathDate = t('personForm.validation.deathBeforeBirth');
  return errors;
}

/**
 * Person fields. `compact` hides biography/extra info (used when quickly adding a relative).
 */
export function PersonForm({ initial, onSubmit, submitLabel, compact = false, onCancel }) {
  const { t } = useI18n();
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const deceased = form.isDeceased || Boolean(form.deathDate);

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return; // no double submissions
    const found = validatePerson(form, t);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    setServerError('');
    try {
      await onSubmit({ ...form, isDeceased: deceased });
    } catch (err) {
      setServerError(err.message);
      setErrors(err.fields || {});
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {serverError && <Alert>{serverError}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={t('personForm.firstName')} value={form.firstName} onChange={set('firstName')} error={errors.firstName} required />
        <Input label={t('personForm.lastName')} value={form.lastName} onChange={set('lastName')} error={errors.lastName} />
        <Input label={t('personForm.maidenName')} value={form.maidenName} onChange={set('maidenName')} />
        <Select label={t('personForm.gender')} value={form.gender} onChange={set('gender')} options={genderOptions()} />
        <Input label={t('personForm.birthDate')} type="date" max={todayIso()} value={form.birthDate} onChange={set('birthDate')} error={errors.birthDate} />
        <Input label={t('personForm.birthPlace')} value={form.birthPlace} onChange={set('birthPlace')} />
      </div>
      <Checkbox label={t('personForm.hasDied')} checked={deceased} onChange={(v) => setForm((f) => ({ ...f, isDeceased: v, ...(v ? {} : { deathDate: '', deathPlace: '' }) }))} />
      {deceased && (
        <div className="grid animate-fade-in gap-4 sm:grid-cols-2">
          <Input label={t('personForm.deathDate')} type="date" max={todayIso()} value={form.deathDate} onChange={set('deathDate')} error={errors.deathDate} />
          <Input label={t('personForm.deathPlace')} value={form.deathPlace} onChange={set('deathPlace')} />
        </div>
      )}
      {!compact && (
        <>
          <Textarea label={t('personForm.biography')} rows={5} value={form.biography} onChange={set('biography')} placeholder={t('personForm.biographyPlaceholder')} />
          <Textarea label={t('personForm.extraInfo')} rows={3} value={form.extraInfo} onChange={set('extraInfo')} placeholder={t('personForm.extraInfoPlaceholder')} />
        </>
      )}
      <div className="flex flex-wrap justify-end gap-2 pt-1">
        {onCancel && <Button variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>}
        <Button type="submit" loading={saving}>{submitLabel || t('common.save')}</Button>
      </div>
    </form>
  );
}

const KINDS = [
  { id: 'parent', icon: UserRound },
  { id: 'partner', icon: Heart },
  { id: 'child', icon: Baby },
];

/**
 * Add a parent, partner or child — new or existing person. Siblings are intentionally not
 * offered: they appear automatically when two people share a parent.
 */
export function AddRelativeForm({ person, relatives, onAdded }) {
  const { graph, index, reloadGraph } = useTree();
  const { t } = useI18n();
  const toast = useToast();
  const [kind, setKind] = useState('parent');
  const [mode, setMode] = useState('new');
  const [existingId, setExistingId] = useState('');
  const [otherParent, setOtherParent] = useState('auto');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const partners = relatives?.partners ?? [];
  const parentsCount = relatives?.parents?.length ?? 0;

  // People who could be linked: not already this person or directly linked to them.
  const candidates = useMemo(() => {
    const excluded = new Set([person.id, ...index.parentsOf(person.id), ...index.childrenOf(person.id), ...index.partnersOf(person.id)]);
    return graph.persons.filter((p) => !excluded.has(p.id)).sort((a, b) => fullName(a).localeCompare(fullName(b)));
  }, [graph.persons, index, person.id]);

  const otherParentPayload = () => {
    if (kind !== 'child') return {};
    if (otherParent === 'auto') return {};
    if (otherParent === 'none') return { otherParentId: null };
    return { otherParentId: Number(otherParent) };
  };

  const submit = async (body) => {
    setError('');
    const { person: added } = await api.post(`/persons/${person.id}/relatives`, { relation: kind, ...otherParentPayload(), ...body });
    toast.success(t(`addRelative.added.${kind}`, { name: fullName(added), anchor: person.first_name }));
    await reloadGraph();
    onAdded?.(added);
  };

  const linkExisting = async () => {
    if (saving) return;
    if (!existingId) { setError(t('addRelative.choosePerson')); return; }
    setSaving(true);
    try {
      await submit({ existingPersonId: Number(existingId) });
      setExistingId('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const defaultsForNew = () => {
    if (kind === 'child' || kind === 'parent') return emptyPerson({ lastName: person.last_name ?? '' });
    return emptyPerson({ gender: person.gender === 'male' ? 'female' : person.gender === 'female' ? 'male' : 'unspecified' });
  };

  const parentFull = kind === 'parent' && parentsCount >= 2;

  return (
    <div className="space-y-5">
      <div role="radiogroup" aria-label={t('addRelative.relationship')} className="grid grid-cols-3 gap-2">
        {KINDS.map(({ id, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={kind === id}
            onClick={() => { setKind(id); setError(''); }}
            className={`flex flex-col items-center gap-1.5 rounded-xl border-2 p-3 text-center text-xs font-medium transition
              ${kind === id ? 'border-forest-600 bg-mint-50 text-forest-800 dark:bg-forest-800 dark:text-mint-200' : 'border-forest-900/10 hover:border-forest-300 dark:border-white/10'}`}
          >
            <Icon className="size-5" aria-hidden /> {t(`addRelative.${id}`)}
          </button>
        ))}
      </div>

      <p className="muted flex items-start gap-2 text-xs">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {t('addRelative.siblingsHint')}
      </p>

      {parentFull ? <Alert tone="info">{t('addRelative.hasTwoParents', { name: person.first_name })}</Alert> : (
        <>
          {kind === 'child' && partners.length > 0 && (
            <Select
              label={t('addRelative.otherParent')}
              value={otherParent}
              onChange={(e) => setOtherParent(e.target.value)}
              options={[
                { value: 'auto', label: partners.length === 1 ? t('addRelative.otherParentAuto', { name: fullName(partners[0]) }) : t('addRelative.otherParentAutoMany') },
                ...partners.map((p) => ({ value: String(p.id), label: fullName(p) })),
                { value: 'none', label: t('addRelative.otherParentNone', { name: person.first_name }) },
              ]}
              hint={t('addRelative.otherParentHint')}
            />
          )}

          <div className="flex rounded-xl bg-forest-900/5 p-1 text-sm dark:bg-white/10">
            {[['new', t('addRelative.newPerson')], ['existing', t('addRelative.existingPerson')]].map(([id, label]) => (
              <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)} className={`flex-1 rounded-lg py-1.5 font-medium transition ${mode === id ? 'bg-white shadow-sm dark:bg-forest-700' : 'muted'}`}>
                {label}
              </button>
            ))}
          </div>

          {error && <Alert>{error}</Alert>}

          {mode === 'new' ? (
            <PersonForm
              key={kind}
              compact
              initial={defaultsForNew()}
              submitLabel={t(`addRelative.addButton.${kind}`)}
              onSubmit={(form) => submit({ person: emptyToNull(form) })}
            />
          ) : (
            <div className="space-y-3">
              <Select
                label={t('addRelative.person')}
                value={existingId}
                onChange={(e) => setExistingId(e.target.value)}
                placeholder={t('common.choose')}
                options={candidates.map((p) => ({ value: String(p.id), label: `${fullName(p)}${p.birth_date ? ` (${p.birth_date.slice(0, 4)})` : ''}` }))}
              />
              <div className="flex justify-end"><Button onClick={linkExisting} loading={saving}>{t(`addRelative.linkButton.${kind}`)}</Button></div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
