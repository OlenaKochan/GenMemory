import { FileText, ImagePlus, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useToast } from '../../context/ToastContext.jsx';
import { useTree } from '../../context/TreeContext.jsx';
import { api } from '../../lib/api.js';
import { useI18n } from '../../i18n/index.jsx';
import { fullName, mediaKindOptions, todayIso } from '../../lib/format.js';
import { Alert, Button, Input, Modal, Select, Textarea } from '../ui/index.js';
import { PeoplePicker } from './PhotoViewer.jsx';


const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,application/pdf';
const MAX_SIZE = 20 * 1024 * 1024;

/** Drag & drop upload of one or more files with metadata, tags and progress. */
export function UploadModal({ open, onClose, onUploaded, personId = null, defaultKind = 'photo' }) {
  const { treeId, graph } = useTree();
  const { t } = useI18n();
  const toast = useToast();
  const inputRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [meta, setMeta] = useState({ title: '', takenDate: '', location: '', description: '', kind: defaultKind, personId: personId ?? '' });
  const [tags, setTags] = useState(personId ? [personId] : []);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setFiles([]); setProgress(null); setError('');
      setMeta({ title: '', takenDate: '', location: '', description: '', kind: defaultKind, personId: personId ?? '' });
      setTags(personId && defaultKind === 'photo' ? [personId] : []);
    }
  }, [open, personId, defaultKind]);

  // Object URLs for previews, revoked when files change.
  const [previews, setPreviews] = useState([]);
  useEffect(() => {
    const urls = files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : null));
    setPreviews(urls);
    return () => urls.forEach((u) => u && URL.revokeObjectURL(u));
  }, [files]);

  const addFiles = (list) => {
    const incoming = [...list];
    const rejected = incoming.filter((f) => !ACCEPT.split(',').includes(f.type) || f.size > MAX_SIZE);
    if (rejected.length) setError(t('upload.rejected', { files: rejected.map((f) => f.name).join(', ') }));
    else setError('');
    setFiles((current) => [...current, ...incoming.filter((f) => !rejected.includes(f))].slice(0, 20));
  };

  const set = (key) => (e) => setMeta((m) => ({ ...m, [key]: e.target.value }));

  const upload = async () => {
    if (uploading) return;
    if (!files.length) { setError(t('upload.chooseOne')); return; }
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    Object.entries(meta).forEach(([k, v]) => v !== '' && form.append(k, v));
    form.append('tagPersonIds', JSON.stringify(tags));
    setProgress(0);
    setError('');
    try {
      const { media } = await api.post(`/trees/${treeId}/media`, form, { onUploadProgress: setProgress });
      toast.success(media.length === 1 ? t('upload.uploadedOne') : t('upload.uploadedMany', { count: media.length }));
      onUploaded?.(media);
      onClose();
    } catch (err) {
      setError(err.message);
      setProgress(null);
    }
  };

  const uploading = progress !== null;

  return (
    <Modal
      open={open}
      onClose={uploading ? () => {} : onClose}
      title={t('upload.title')}
      size="lg"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={uploading}>{t('common.cancel')}</Button>
          <Button icon={Upload} onClick={upload} loading={uploading}>{t('upload.uploadButton')} {files.length > 0 && `(${files.length})`}</Button>
        </>
      )}
    >
      <div className="space-y-5">
        {error && <Alert>{error}</Alert>}

        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
          className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition
            ${dragging ? 'border-forest-500 bg-mint-50 dark:bg-forest-800' : 'border-forest-900/15 bg-cream-50 dark:border-white/15 dark:bg-forest-950'}`}
        >
          <ImagePlus className="mb-2 size-8 text-forest-500" aria-hidden />
          <p className="text-sm font-medium">{t('upload.drop')}</p>
          <p className="muted mb-3 text-xs">{t('upload.rules')}</p>
          <Button variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>{t('upload.choose')}</Button>
          <input ref={inputRef} type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
        </div>

        {files.length > 0 && (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="group relative aspect-square overflow-hidden rounded-xl bg-cream-100 dark:bg-forest-800">
                {previews[i] ? <img src={previews[i]} alt={f.name} className="size-full object-cover" /> : (
                  <div className="flex size-full flex-col items-center justify-center p-2 text-center"><FileText className="size-6 text-forest-600" aria-hidden /><span className="mt-1 line-clamp-2 text-[10px]">{f.name}</span></div>
                )}
                {!uploading && (
                  <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} className="absolute top-1 right-1 rounded-full bg-white/90 p-1 shadow" aria-label={t('upload.removeFile', { name: f.name })}>
                    <X className="size-3" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {uploading && (
          <div>
            <div className="mb-1 flex justify-between text-xs"><span>{t('upload.uploading')}</span><span>{progress}%</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-forest-900/10" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-forest-600 transition-[width]" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('upload.title_')} value={meta.title} onChange={set('title')} placeholder={t('upload.titlePlaceholder')} />
          <Select label={t('upload.type')} value={meta.kind} onChange={set('kind')} options={mediaKindOptions()} />
          <Input label={t('upload.date')} type="date" max={todayIso()} value={meta.takenDate} onChange={set('takenDate')} />
          <Input label={t('upload.location')} value={meta.location} onChange={set('location')} placeholder={t('upload.locationPlaceholder')} />
        </div>
        <Select
          label={t('upload.attach')}
          value={meta.personId}
          onChange={set('personId')}
          placeholder={t('upload.notAttached')}
          options={graph.persons.map((p) => ({ value: String(p.id), label: fullName(p) }))}
          hint={t('upload.attachHint')}
        />
        <Textarea label={t('upload.description')} value={meta.description} onChange={set('description')} rows={3} />
        <PeoplePicker value={tags} onChange={setTags} label={t('upload.tagPeople')} />
      </div>
    </Modal>
  );
}
