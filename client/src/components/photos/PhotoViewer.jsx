import { Check, Download, MapPin, Pencil, Search, Tag, Trash2, Wand2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../../context/ToastContext.jsx';
import { useTree } from '../../context/TreeContext.jsx';
import { translate, useI18n } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { emptyToNull, formatDate, fullName, isImage, lifeSpan, mediaKindOptions, todayIso } from '../../lib/format.js';
import { Alert, Avatar, Badge, Button, ConfirmDialog, Input, Modal, Select, Textarea } from '../ui/index.js';

/** Searchable multi-select of people in the current tree. value: array of person ids. */
export function PeoplePicker({ value, onChange, label = translate('picker.label') }) {
  const { graph } = useTree();
  const [query, setQuery] = useState('');
  const selected = new Set(value);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return graph.persons
      .filter((p) => !q || fullName(p).toLowerCase().includes(q))
      .sort((a, b) => fullName(a).localeCompare(fullName(b)))
      .slice(0, 50);
  }, [graph.persons, query]);

  const toggle = (id) => onChange(selected.has(id) ? value.filter((v) => v !== id) : [...value, id]);

  return (
    <fieldset>
      <legend className="label">{label}</legend>
      {value.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {value.map((id) => {
            const p = graph.persons.find((x) => x.id === id);
            if (!p) return null;
            return (
              <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-mint-100 py-0.5 pr-1 pl-0.5 text-xs font-medium text-forest-800 dark:bg-forest-800 dark:text-mint-200">
                <Avatar person={p} size="xs" className="!size-5" />
                {fullName(p)}
                <button type="button" onClick={() => toggle(id)} className="rounded-full p-0.5 hover:bg-mint-200 dark:hover:bg-forest-700" aria-label={translate('picker.remove', { name: fullName(p) })}>
                  <X className="size-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-forest-900/40" aria-hidden />
        <input type="search" className="input py-2 pl-9" placeholder={translate('picker.search')} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={translate('picker.searchLabel')} />
      </div>
      <ul className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-forest-900/8 dark:border-white/10" role="listbox" aria-multiselectable="true">
        {results.length === 0 && <li className="muted px-3 py-2 text-sm">{translate('common.noOneFound')}</li>}
        {results.map((p) => (
          <li key={p.id} role="option" aria-selected={selected.has(p.id)}>
            <button type="button" onClick={() => toggle(p.id)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-mint-50 dark:hover:bg-white/5">
              <span className={`flex size-4 items-center justify-center rounded border ${selected.has(p.id) ? 'border-forest-600 bg-forest-600 text-white' : 'border-forest-900/25'}`}>
                {selected.has(p.id) && <Check className="size-3" aria-hidden />}
              </span>
              <Avatar person={p} size="xs" />
              <span className="flex-1 truncate">{fullName(p)}</span>
              <span className="muted text-xs">{lifeSpan(p)}</span>
            </button>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

/**
 * Photo details: large image, metadata and tagged people.
 * mode: 'view' | 'edit' | 'tag'. onChanged(media) after save, onDeleted(id) after delete.
 */
export function PhotoViewer({ media: initial, mode: initialMode = 'view', onClose, onChanged, onDeleted }) {
  const { canEdit, graph } = useTree();
  const { t } = useI18n();
  const toast = useToast();
  const [media, setMedia] = useState(initial);
  const [mode, setMode] = useState(initialMode);
  const [form, setForm] = useState({});
  const [tags, setTags] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => { setMedia(initial); setMode(initialMode); }, [initial, initialMode]);
  useEffect(() => {
    setForm({
      title: media.title ?? '', takenDate: media.taken_date ?? '', location: media.location ?? '',
      description: media.description ?? '', kind: media.kind, personId: media.person_id ? String(media.person_id) : '',
    });
    setTags(media.tags.map((tag) => tag.id));
    setError('');
  }, [media, mode]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const done = (updated, message) => {
    setMedia(updated);
    setMode('view');
    onChanged?.(updated);
    toast.success(message);
  };

  const saveMeta = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const body = emptyToNull(form);
      body.personId = form.personId ? Number(form.personId) : null;
      const { media: updated } = await api.patch(`/media/${media.id}`, body);
      done(updated, t('viewer.detailsSaved'));
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  };

  const saveTags = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const { media: updated } = await api.put(`/media/${media.id}/tags`, { personIds: tags });
      done(updated, t('viewer.tagsUpdated'));
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  };

  const removeTag = async (personId) => {
    try {
      const { media: updated } = await api.delete(`/media/${media.id}/tags/${personId}`);
      setMedia(updated);
      onChanged?.(updated);
    } catch (err) { toast.error(err.message); }
  };

  const remove = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await api.delete(`/media/${media.id}`);
      toast.success(t('viewer.deleted'));
      onDeleted?.(media.id);
      onClose();
    } catch (err) {
      toast.error(err.message);
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const attached = media.person_id ? graph.persons.find((p) => p.id === media.person_id) : null;
  const kinds = mediaKindOptions();

  return (
    <Modal open onClose={onClose} title={media.title || t('common.untitled')} size="full">
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-2xl bg-forest-950/95">
          {isImage(media)
            ? <img src={media.file_path} alt={media.title || t('viewer.familyPhoto')} className="max-h-[70vh] w-auto animate-fade-in object-contain" />
            : <iframe src={media.file_path} title={media.title || t('viewer.document')} className="h-[70vh] w-full bg-white" />}
        </div>

        <aside className="space-y-5">
          {error && <Alert>{error}</Alert>}

          {mode === 'edit' ? (
            <div className="space-y-4">
              <Input label={t('viewer.title')} value={form.title} onChange={set('title')} />
              <div className="grid grid-cols-2 gap-3">
                <Input label={t('upload.date')} type="date" max={todayIso()} value={form.takenDate} onChange={set('takenDate')} />
                <Select label={t('viewer.type')} value={form.kind} onChange={set('kind')} options={kinds} />
              </div>
              <Input label={t('viewer.location')} value={form.location} onChange={set('location')} />
              <Select label={t('viewer.attached')} value={form.personId} onChange={set('personId')} placeholder={t('viewer.noProfile')} options={graph.persons.map((p) => ({ value: String(p.id), label: fullName(p) }))} />
              <Textarea label={t('viewer.description')} value={form.description} onChange={set('description')} rows={4} />
              <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setMode('view')}>{t('common.cancel')}</Button><Button onClick={saveMeta} loading={saving}>{t('common.save')}</Button></div>
            </div>
          ) : mode === 'tag' ? (
            <div className="space-y-4">
              <PeoplePicker value={tags} onChange={setTags} />
              <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setMode('view')}>{t('common.cancel')}</Button><Button onClick={saveTags} loading={saving}>{t('viewer.saveTags')}</Button></div>
            </div>
          ) : (
            <>
              <div className="space-y-2 text-sm">
                <div className="flex flex-wrap gap-2">
                  <Badge tone="cream">{kinds.find((k) => k.value === media.kind)?.label}</Badge>
                  {media.is_restored && <Badge tone="mint"><Wand2 className="size-3" aria-hidden /> {t('viewer.aiRestored')}</Badge>}
                </div>
                <p><span className="muted">{t('viewer.date')}</span> {formatDate(media.taken_date) || t('common.unknown')}</p>
                {media.location && <p className="flex items-center gap-1"><MapPin className="size-3.5" aria-hidden /> {media.location}</p>}
                {attached && <p><span className="muted">{t('viewer.attachedTo')}</span> <Link className="font-medium text-forest-700 hover:underline dark:text-mint-300" to={`/profile/person/${attached.id}`}>{fullName(attached)}</Link></p>}
                <p className="muted text-xs">{t('viewer.uploadedBy', { name: `${media.uploader_first_name ?? ''} ${media.uploader_last_name ?? ''}`.trim(), date: formatDate(media.created_at) })}</p>
                {media.description && <p className="pt-2 whitespace-pre-line">{media.description}</p>}
              </div>

              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="font-sans text-sm font-semibold">{t('viewer.tagged', { count: media.tags.length })}</h3>
                  {canEdit && <Button size="sm" variant="soft" icon={Tag} onClick={() => setMode('tag')}>{t('viewer.tagPerson')}</Button>}
                </div>
                {media.tags.length === 0 ? <p className="muted text-sm">{t('viewer.noTags')}</p> : (
                  <ul className="space-y-1.5">
                    {media.tags.map((p) => (
                      <li key={p.id} className="flex items-center gap-2.5 rounded-xl p-1.5 hover:bg-mint-50 dark:hover:bg-white/5">
                        <Avatar person={p} size="sm" />
                        <Link to={`/profile/person/${p.id}`} className="flex-1 text-sm font-medium hover:underline">{fullName(p)}</Link>
                        {canEdit && <button type="button" onClick={() => removeTag(p.id)} className="rounded-md p-1 text-forest-900/50 hover:bg-red-50 hover:text-red-600" aria-label={t('viewer.removeTag', { name: fullName(p) })}><X className="size-4" /></button>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <div className="flex flex-wrap gap-2 border-t border-forest-900/8 pt-4 dark:border-white/10">
                <a href={media.file_path} download={media.original_name || true} className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-forest-900/15 px-3 text-xs font-medium hover:bg-forest-50"><Download className="size-4" aria-hidden /> {t('common.download')}</a>
                {canEdit && <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setMode('edit')}>{t('viewer.editDetails')}</Button>}
                {canEdit && <Button size="sm" variant="danger-soft" icon={Trash2} onClick={() => setConfirmDelete(true)}>{t('common.delete')}</Button>}
              </div>
            </>
          )}
        </aside>
      </div>
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={remove} loading={deleting} title={t('viewer.deleteTitle')} message={t('viewer.deleteMessage')} />
    </Modal>
  );
}
