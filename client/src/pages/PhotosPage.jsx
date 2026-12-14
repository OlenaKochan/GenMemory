import { Eye, FileText, Grid3x3, Images, List, MapPin, Pencil, Tag, Trash2, Upload, Wand2 } from 'lucide-react';
import { memo, useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Page } from '../components/layout/AppLayout.jsx';
import { PhotoViewer } from '../components/photos/PhotoViewer.jsx';
import { UploadModal } from '../components/photos/UploadModal.jsx';
import { Avatar, Button, ConfirmDialog, EmptyState, ErrorState, Spinner } from '../components/ui/index.js';
import { useToast } from '../context/ToastContext.jsx';
import { useTree } from '../context/TreeContext.jsx';
import { translate, useI18n } from '../i18n/index.jsx';
import { api, qs } from '../lib/api.js';
import { formatDate, fullName, isImage, rememberVisit } from '../lib/format.js';

/** Grid tile for a photo/document with hover actions. */
const PhotoCard = memo(function PhotoCard({ media, canEdit, onView, onEdit, onTag, onDelete }) {
  const title = media.title || translate('common.untitled');
  const actions = [
    { key: 'view', icon: Eye, onClick: onView },
    canEdit && { key: 'edit', icon: Pencil, onClick: onEdit },
    canEdit && { key: 'tag', icon: Tag, onClick: onTag },
    canEdit && { key: 'delete', icon: Trash2, onClick: onDelete },
  ].filter(Boolean);

  return (
    <article className="card group overflow-hidden transition hover:-translate-y-0.5 hover:shadow-lift">
      <div className="relative aspect-[4/3] overflow-hidden bg-cream-100 dark:bg-forest-800">
        <button type="button" onClick={() => onView(media)} className="block size-full" aria-label={translate('media.open', { title })}>
          {isImage(media) ? (
            <img src={media.file_path} alt={media.title || ''} loading="lazy" decoding="async" className="size-full object-cover transition duration-500 group-hover:scale-105" />
          ) : (
            <span className="flex size-full flex-col items-center justify-center gap-2 text-forest-700"><FileText className="size-10" aria-hidden /><span className="text-xs">{translate('media.pdf')}</span></span>
          )}
        </button>
        {media.is_restored && (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-[11px] font-medium text-forest-800 shadow-sm"><Wand2 className="size-3" aria-hidden /> {translate('photos.restored')}</span>
        )}
        <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1.5 bg-gradient-to-t from-forest-950/60 to-transparent p-3 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
          {actions.map(({ key, icon: Icon, onClick }) => {
            const action = translate(`photos.actions.${key}`);
            return (
              <button key={key} type="button" onClick={() => onClick(media)} title={action} aria-label={translate('photos.actionOn', { action, title })} className="rounded-lg bg-white/95 p-2 text-forest-800 shadow transition hover:bg-white hover:text-forest-950">
                <Icon className="size-4" />
              </button>
            );
          })}
        </div>
      </div>
      <div className="p-3.5">
        <h3 className="truncate font-sans text-sm font-semibold">{title}</h3>
        <p className="muted mt-0.5 truncate text-xs">
          {formatDate(media.taken_date) || translate('photos.noDate')}
          {media.location && <> · <MapPin className="inline size-3" aria-hidden /> {media.location}</>}
        </p>
        {media.tags.length > 0 && (
          <div className="mt-2 flex items-center gap-1.5">
            <div className="flex -space-x-1.5">
              {media.tags.slice(0, 4).map((p) => <Avatar key={p.id} person={p} size="xs" className="ring-2 ring-white dark:ring-forest-900" />)}
            </div>
            <span className="muted truncate text-xs">{media.tags.map(fullName).join(', ')}</span>
          </div>
        )}
      </div>
    </article>
  );
});

const PAGE_SIZE = 24;
const KIND_FILTERS = ['photo', 'documents', 'all'];

export default function PhotosPage() {
  const { treeId, canEdit, graph } = useTree();
  const { t } = useI18n();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState(() => localStorage.getItem('genmemory.photoView') || 'grid');
  const [kind, setKind] = useState('photo');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [viewer, setViewer] = useState(null); // { media, mode }
  const [deleting, setDeleting] = useState(null);
  const [uploadOpen, setUploadOpen] = useState(params.get('upload') === '1');
  const personFilter = Number(params.get('person')) || '';

  useEffect(() => { localStorage.setItem('genmemory.photoView', view); }, [view]);
  useEffect(() => { rememberVisit('/photos', 'photos.lastVisit'); }, []);

  const load = useCallback(async (pageToLoad = 1) => {
    if (!treeId) return;
    setLoading(true);
    setError('');
    try {
      const data = await api.get(`/trees/${treeId}/media${qs({ kind, search, personId: personFilter, page: pageToLoad, pageSize: PAGE_SIZE })}`);
      setItems((current) => (pageToLoad === 1 ? data.media : [...current, ...data.media]));
      setTotal(data.total);
      setPage(pageToLoad);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [treeId, kind, search, personFilter]);

  // Debounce search typing.
  useEffect(() => {
    const t = setTimeout(() => load(1), search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  // ?photo=ID (from the dashboard) opens that photo directly.
  useEffect(() => {
    const id = Number(params.get('photo'));
    if (!id) return;
    api.get(`/media/${id}`).then(({ media }) => setViewer({ media, mode: 'view' })).catch(() => {});
  }, [params]);

  const open = (media, mode = 'view') => setViewer({ media, mode });
  const replace = (updated) => setItems((list) => list.map((m) => (m.id === updated.id ? updated : m)));
  const removeLocal = (id) => { setItems((list) => list.filter((m) => m.id !== id)); setTotal((t) => t - 1); };

  const confirmDelete = async () => {
    try {
      await api.delete(`/media/${deleting.id}`);
      removeLocal(deleting.id);
      toast.success(t('photos.deleted'));
    } catch (e) {
      toast.error(e.message);
    } finally {
      setDeleting(null);
    }
  };

  const closeViewer = () => {
    setViewer(null);
    if (params.get('photo')) { params.delete('photo'); setParams(params, { replace: true }); }
  };

  const filteredPerson = personFilter && graph.persons.find((p) => p.id === personFilter);

  return (
    <Page
      title={t('photos.title')}
      subtitle={t(kind === 'photo' ? 'photos.subtitlePhotos' : 'photos.subtitleFiles', { count: total })
        + (filteredPerson ? t('photos.withPerson', { name: fullName(filteredPerson) }) : '')}
      actions={(
        <>
          <Link to="/restoration"><Button variant="secondary" icon={Wand2}>{t('photos.restore')}</Button></Link>
          {canEdit && <Button icon={Upload} onClick={() => setUploadOpen(true)}>{t('photos.upload')}</Button>}
        </>
      )}
      wide
    >
      <div className="card mb-5 flex flex-wrap items-center gap-2 p-3">
        <input type="search" className="input max-w-xs py-2" placeholder={t('photos.searchPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t('photos.searchLabel')} />
        <select className="input w-auto py-2" value={kind} onChange={(e) => setKind(e.target.value)} aria-label={t('photos.typeLabel')}>
          {KIND_FILTERS.map((k) => <option key={k} value={k}>{t(`photos.filters.${k}`)}</option>)}
        </select>
        <select
          className="input w-auto py-2"
          value={personFilter}
          onChange={(e) => setParams(e.target.value ? { person: e.target.value } : {}, { replace: true })}
          aria-label={t('photos.personFilter')}
        >
          <option value="">{t('photos.everyone')}</option>
          {graph.persons.map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
        </select>
        <div className="ml-auto flex rounded-xl bg-forest-900/5 p-1 dark:bg-white/10" role="radiogroup" aria-label={t('photos.layout')}>
          {[['grid', t('photos.grid'), Grid3x3], ['list', t('photos.list'), List]].map(([id, label, Icon]) => (
            <button key={id} type="button" role="radio" aria-checked={view === id} onClick={() => setView(id)} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ${view === id ? 'bg-white shadow-sm dark:bg-forest-700' : 'muted'}`}>
              <Icon className="size-4" aria-hidden /> {label}
            </button>
          ))}
        </div>
      </div>

      {error ? <div className="card"><ErrorState message={error} onRetry={() => load(1)} /></div>
        : loading && items.length === 0 ? <div className="py-16 text-center"><Spinner label={t('photos.loading')} /></div>
          : items.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={Images}
                title={t(search || personFilter ? 'photos.noMatch' : 'photos.empty')}
                message={t(search || personFilter ? 'photos.noMatchText' : 'photos.emptyText')}
                action={canEdit && !search && <Button icon={Upload} onClick={() => setUploadOpen(true)}>{t('photos.upload')}</Button>}
              />
            </div>
          ) : view === 'grid' ? (
            <div key="grid" className="grid animate-fade-in grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {items.map((m) => (
                <PhotoCard key={m.id} media={m} canEdit={canEdit} onView={(x) => open(x)} onEdit={(x) => open(x, 'edit')} onTag={(x) => open(x, 'tag')} onDelete={setDeleting} />
              ))}
            </div>
          ) : (
            <div key="list" className="card animate-fade-in overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-cream-50 text-left dark:bg-forest-800">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">{t('photos.columns.photo')}</th>
                    <th scope="col" className="px-4 py-3 font-medium">{t('photos.columns.date')}</th>
                    <th scope="col" className="px-4 py-3 font-medium">{t('photos.columns.location')}</th>
                    <th scope="col" className="px-4 py-3 font-medium">{t('photos.columns.people')}</th>
                    <th scope="col" className="px-4 py-3 font-medium">{t('photos.columns.uploadedBy')}</th>
                    <th scope="col" className="px-4 py-3"><span className="sr-only">{t('photos.columns.actions')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((m) => (
                    <tr key={m.id} className="border-t border-forest-900/6 hover:bg-mint-50/60 dark:border-white/5 dark:hover:bg-white/5">
                      <td className="px-4 py-2.5">
                        <button type="button" onClick={() => open(m)} className="flex items-center gap-3 text-left">
                          {isImage(m) ? <img src={m.file_path} alt="" loading="lazy" className="size-12 rounded-lg object-cover" /> : <span className="flex size-12 items-center justify-center rounded-lg bg-cream-200"><FileText className="size-5" aria-hidden /></span>}
                          <span className="font-medium hover:underline">{m.title || t('common.untitled')}</span>
                        </button>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(m.taken_date) || '—'}</td>
                      <td className="px-4 py-2.5">{m.location || '—'}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex -space-x-1.5">{m.tags.slice(0, 5).map((p) => <Avatar key={p.id} person={p} size="xs" className="ring-2 ring-white dark:ring-forest-900" />)}</div>
                        {m.tags.length > 5 && <span className="muted text-xs">+{m.tags.length - 5}</span>}
                      </td>
                      <td className="px-4 py-2.5">{m.uploader_first_name} {m.uploader_last_name}</td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {canEdit && (
                          <>
                            <Button size="icon-sm" variant="ghost" icon={Pencil} onClick={() => open(m, 'edit')} aria-label={t('photos.editAria', { title: m.title || t('common.untitled') })} />
                            <Button size="icon-sm" variant="ghost" icon={Tag} onClick={() => open(m, 'tag')} aria-label={t('photos.tagAria', { title: m.title || t('common.untitled') })} />
                            <Button size="icon-sm" variant="ghost" icon={Trash2} onClick={() => setDeleting(m)} aria-label={t('photos.deleteAria', { title: m.title || t('common.untitled') })} />
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

      {items.length < total && !error && (
        <div className="mt-6 text-center">
          <Button variant="secondary" loading={loading} onClick={() => load(page + 1)}>{t('photos.loadMore', { count: total - items.length })}</Button>
        </div>
      )}

      {viewer && (
        <PhotoViewer
          media={viewer.media}
          mode={viewer.mode}
          onClose={closeViewer}
          onChanged={replace}
          onDeleted={removeLocal}
        />
      )}
      <UploadModal open={uploadOpen} onClose={() => setUploadOpen(false)} onUploaded={() => load(1)} />
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={confirmDelete} title={t('photos.deleteTitle')} message={t('photos.deleteMessage', { title: deleting?.title || t('common.untitled') })} />
    </Page>
  );
}
