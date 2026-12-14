// Life events: form, card, timeline and grouped views.
import { CalendarPlus, MapPin, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useToast } from '../../context/ToastContext.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { eventType, eventTypeGroups, groupLabel } from '../../lib/eventTypes.js';
import { emptyToNull, formatDate, todayIso } from '../../lib/format.js';
import { Alert, Button, ConfirmDialog, EmptyState, Input, Modal, Select, Textarea } from '../ui/index.js';

export function EventFormModal({ open, onClose, personId, event, onSaved }) {
  const { t } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState(() => ({
    type: event?.type ?? '', eventDate: event?.event_date ?? '', place: event?.place ?? '', description: event?.description ?? '',
  }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!form.type) { setError(t('events.typeRequired')); return; }
    setSaving(true);
    setError('');
    try {
      const body = emptyToNull(form);
      if (event) await api.patch(`/events/${event.id}`, body);
      else await api.post(`/persons/${personId}/events`, body);
      toast.success(t(event ? 'events.updated' : 'events.added'));
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t(event ? 'events.editTitle' : 'events.addTitle')}
      footer={<><Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" form="event-form" loading={saving}>{event ? t('common.save') : t('events.add')}</Button></>}
    >
      <form id="event-form" onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Select label={t('events.type')} value={form.type} onChange={set('type')} groups={eventTypeGroups()} placeholder={t('events.chooseType')} required data-autofocus />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('events.date')} type="date" max={todayIso()} value={form.eventDate} onChange={set('eventDate')} />
          <Input label={t('events.place')} value={form.place} onChange={set('place')} placeholder={t('events.placePlaceholder')} />
        </div>
        <Textarea label={t('events.description')} value={form.description} onChange={set('description')} rows={4} />
      </form>
    </Modal>
  );
}

export function EventCard({ event, canEdit, onEdit, onDelete, compact = false }) {
  const { t } = useI18n();
  const type = eventType(event.type);
  const Icon = type.icon;
  return (
    <div className="group flex gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-mint-100 text-forest-700 dark:bg-forest-800 dark:text-mint-300">
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-semibold">{type.label}</p>
            <p className="muted text-xs">
              {formatDate(event.event_date) || t('events.dateUnknown')}
              {event.place && <> · <MapPin className="inline size-3" aria-hidden /> {event.place}</>}
            </p>
          </div>
          {canEdit && (
            <div className="flex opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
              <Button size="icon-sm" variant="ghost" icon={Pencil} onClick={() => onEdit(event)} aria-label={t('events.editAria', { type: type.label })} />
              <Button size="icon-sm" variant="ghost" icon={Trash2} onClick={() => onDelete(event)} aria-label={t('events.deleteAria', { type: type.label })} />
            </div>
          )}
        </div>
        {event.description && <p className={`mt-1 text-sm whitespace-pre-line ${compact ? 'line-clamp-2' : ''}`}>{event.description}</p>}
      </div>
    </div>
  );
}

/**
 * Events with add/edit/delete. view: 'timeline' (chronological with a line) or 'grouped' (by category).
 * Birth and death from the profile are shown as timeline anchors.
 */
export function EventsSection({ person, events, canEdit, onChanged, compact = false }) {
  const { t } = useI18n();
  const toast = useToast();
  const [view, setView] = useState('timeline');
  const [editing, setEditing] = useState(null); // null | 'new' | event
  const [deleting, setDeleting] = useState(null);
  const [removing, setRemoving] = useState(false);

  const timeline = useMemo(() => {
    const items = [...events];
    if (person.birth_date && !events.some((e) => e.type === 'birth')) {
      items.push({ id: 'birth', type: 'birth', event_date: person.birth_date, place: person.birth_place, synthetic: true });
    }
    if (person.death_date && !events.some((e) => e.type === 'death')) {
      items.push({ id: 'death', type: 'death', event_date: person.death_date, place: person.death_place, synthetic: true });
    }
    return items.sort((a, b) => (a.event_date || '9999').localeCompare(b.event_date || '9999'));
  }, [events, person]);

  const groups = useMemo(() => {
    const map = new Map();
    for (const e of timeline) {
      const g = eventType(e.type).group;
      if (!map.has(g)) map.set(g, []);
      map.get(g).push(e);
    }
    return [...map.entries()];
  }, [timeline]);

  const remove = async () => {
    if (removing) return;
    setRemoving(true);
    try {
      await api.delete(`/events/${deleting.id}`);
      toast.success(t('events.deleted'));
      onChanged();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRemoving(false);
      setDeleting(null);
    }
  };

  const card = (e) => (
    <EventCard event={e} compact={compact} canEdit={canEdit && !e.synthetic} onEdit={setEditing} onDelete={setDeleting} />
  );

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-lg bg-forest-900/5 p-0.5 text-xs dark:bg-white/10">
          {[['timeline', t('events.timeline')], ['grouped', t('events.grouped')]].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={`rounded-md px-2.5 py-1 font-medium ${view === id ? 'bg-white shadow-sm dark:bg-forest-700' : 'muted'}`}>{label}</button>
          ))}
        </div>
        {canEdit && <Button size="sm" icon={CalendarPlus} onClick={() => setEditing('new')}>{t('events.add')}</Button>}
      </div>

      {timeline.length === 0 ? (
        <EmptyState icon={CalendarPlus} title={t('events.emptyTitle')} message={t('events.emptyText')} className="py-6" />
      ) : view === 'timeline' ? (
        <ol className="relative space-y-5 border-l-2 border-mint-200 pl-5 dark:border-forest-700">
          {timeline.map((e) => (
            <li key={e.id} className="relative animate-fade-in">
              <span className="absolute top-3 -left-[27px] size-3 rounded-full border-2 border-white bg-forest-500 dark:border-forest-900" aria-hidden />
              {card(e)}
            </li>
          ))}
        </ol>
      ) : (
        <div className="space-y-5">
          {groups.map(([group, items]) => (
            <section key={group}>
              <h4 className="muted mb-2 text-[11px] font-semibold tracking-wider uppercase">{groupLabel(group)}</h4>
              <div className="space-y-3">{items.map((e) => <div key={e.id}>{card(e)}</div>)}</div>
            </section>
          ))}
        </div>
      )}

      {editing && (
        <EventFormModal
          open
          onClose={() => setEditing(null)}
          personId={person.id}
          event={editing === 'new' ? null : editing}
          onSaved={onChanged}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={removing}
        title={t('events.deleteTitle')}
        message={deleting ? t('events.deleteMessage', { type: eventType(deleting.type).label }) : ''}
      />
    </div>
  );
}
