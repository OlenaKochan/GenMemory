import { FileText, ImagePlus, Upload } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useToast } from '../../context/ToastContext.jsx';
import { useTree } from '../../context/TreeContext.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { formatDate, fullName, isImage, lifeSpan } from '../../lib/format.js';
import { PhotoViewer } from '../photos/PhotoViewer.jsx';
import { UploadModal } from '../photos/UploadModal.jsx';
import { Avatar, Button } from '../ui/index.js';

/** Loads a person's full profile (relatives, events, media). */
export function usePerson(id) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      setData(await api.get(`/persons/${id}`));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    setData(null);
    reload();
  }, [reload]);

  return { data, loading, error, reload };
}

// Profile sections shared by the side panel and the full profile page.

/** Parents, partners, siblings (derived) and children, each clickable. */
export function RelativesList({ relatives, onSelect }) {
  const { relationshipOf } = useTree();
  const { t } = useI18n();
  const groups = [
    ['parents', relatives.parents],
    ['partners', relatives.partners],
    ['siblings', relatives.siblings],
    ['children', relatives.children],
  ].filter(([, list]) => list.length);

  if (!groups.length) return <p className="muted text-sm">{t('person.relatives.none')}</p>;
  return (
    <div className="space-y-4">
      {groups.map(([group, list]) => (
        <section key={group}>
          <h4 className="muted mb-1.5 text-[11px] font-semibold tracking-wider uppercase">{t(`person.relatives.${group}`)}</h4>
          <ul className="space-y-1">
            {list.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => onSelect(p.id)} className="flex w-full items-center gap-3 rounded-xl p-1.5 text-left transition hover:bg-mint-50 dark:hover:bg-white/5">
                  <Avatar person={p} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{fullName(p)}</p>
                    <p className="muted truncate text-xs">
                      {[relationshipOf(p.id), group === 'siblings' && p.full_sibling === false ? t('relationship.halfSiblingNote') : null, lifeSpan(p)].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Photos (thumbnails) and documents (list) attached to or tagged with a person. */
export function PersonMedia({ personId, media, canEdit, onChanged, only }) {
  const { t } = useI18n();
  const [viewing, setViewing] = useState(null);
  const [upload, setUpload] = useState(null); // 'photo' | 'document'
  const photos = media.filter((m) => m.kind === 'photo');
  const documents = media.filter((m) => m.kind !== 'photo');

  return (
    <div className="space-y-6">
      {only !== 'documents' && (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="font-sans text-sm font-semibold">{t('media.photos', { count: photos.length })}</h4>
            {canEdit && <Button size="sm" variant="soft" icon={ImagePlus} onClick={() => setUpload('photo')}>{t('common.add')}</Button>}
          </div>
          {photos.length === 0 ? <p className="muted text-sm">{t('media.noPhotos')}</p> : (
            <div className="grid grid-cols-3 gap-2">
              {photos.map((m) => (
                <button key={m.id} type="button" onClick={() => setViewing(m.id)} className="aspect-square overflow-hidden rounded-xl bg-cream-100" aria-label={t('media.open', { title: m.title || t('common.untitled') })}>
                  <img src={m.file_path} alt="" loading="lazy" className="size-full object-cover transition hover:scale-105" />
                </button>
              ))}
            </div>
          )}
        </section>
      )}
      {only !== 'photos' && (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="font-sans text-sm font-semibold">{t('media.documents', { count: documents.length })}</h4>
            {canEdit && <Button size="sm" variant="soft" icon={Upload} onClick={() => setUpload('document')}>{t('common.add')}</Button>}
          </div>
          {documents.length === 0 ? <p className="muted text-sm">{t('media.noDocuments')}</p> : (
            <ul className="space-y-1.5">
              {documents.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => setViewing(m.id)} className="flex w-full items-center gap-3 rounded-xl border border-forest-900/8 p-2 text-left hover:bg-mint-50 dark:border-white/10 dark:hover:bg-white/5">
                    {isImage(m) ? <img src={m.file_path} alt="" className="size-10 rounded-lg object-cover" /> : <span className="flex size-10 items-center justify-center rounded-lg bg-cream-200"><FileText className="size-5 text-forest-700" aria-hidden /></span>}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{m.title || m.original_name}</p>
                      <p className="muted text-xs">{t(`media.kinds.${m.kind}`)} {m.taken_date && `· ${formatDate(m.taken_date)}`}</p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {viewing && <MediaById id={viewing} onClose={() => setViewing(null)} onChanged={onChanged} />}
      <UploadModal open={Boolean(upload)} onClose={() => setUpload(null)} personId={personId} defaultKind={upload === 'document' ? 'document' : 'photo'} onUploaded={onChanged} />
    </div>
  );
}

/** Loads full media (with tags) before opening the viewer. */
function MediaById({ id, onClose, onChanged }) {
  const toast = useToast();
  const [media, setMedia] = useState(null);
  useEffect(() => {
    let cancelled = false;
    api.get(`/media/${id}`)
      .then((r) => !cancelled && setMedia(r.media))
      .catch((e) => { toast.error(e.message); onClose(); });
    return () => { cancelled = true; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!media) return null;
  return <PhotoViewer media={media} onClose={onClose} onChanged={onChanged} onDeleted={onChanged} />;
}
