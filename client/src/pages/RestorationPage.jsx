import {
  AlertTriangle, Check, Download, Film, History, ImageUp, Images, Palette, RotateCcw, ScanFace, Sparkles, Trash2, Wand2, ZoomIn, ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Page } from '../components/layout/AppLayout.jsx';
import { Alert, Badge, Button, Card, EmptyState, Modal, Spinner } from '../components/ui/index.js';
import { useToast } from '../context/ToastContext.jsx';
import { useTree } from '../context/TreeContext.jsx';
import { translate, useI18n } from '../i18n/index.jsx';
import { api } from '../lib/api.js';
import { formatDate, timeAgo } from '../lib/format.js';

/**
 * Before/after comparison: the result is revealed from the left as the handle moves.
 * Works with mouse, touch and keyboard (arrow keys on the slider handle).
 */
export function CompareSlider({ before, after, zoom = 1, afterLabel = translate('restoration.labelResult') }) {
  const [position, setPosition] = useState(50);
  const ref = useRef(null);
  const dragging = useRef(false);

  const moveTo = (clientX) => {
    const rect = ref.current.getBoundingClientRect();
    setPosition(Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100)));
  };

  return (
    <div className="overflow-auto rounded-2xl bg-forest-950">
      <div
        ref={ref}
        className="relative mx-auto touch-none select-none"
        style={{ width: `${zoom * 100}%` }}
        onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); moveTo(e.clientX); }}
        onPointerMove={(e) => dragging.current && moveTo(e.clientX)}
        onPointerUp={() => { dragging.current = false; }}
      >
        <img src={before} alt={translate('restoration.originalAlt')} className="block w-full" draggable={false} />
        <img
          src={after}
          alt={translate('restoration.resultAlt')}
          className="absolute inset-0 block size-full object-cover"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
          draggable={false}
        />
        <span className="pointer-events-none absolute top-3 left-3 rounded-full bg-forest-700/90 px-2.5 py-1 text-xs font-medium text-white">{afterLabel}</span>
        <span className="pointer-events-none absolute top-3 right-3 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">{translate('restoration.labelOriginal')}</span>
        <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.4)]" style={{ left: `${position}%` }} />
        <button
          type="button"
          role="slider"
          aria-label={translate('restoration.compareAria')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(position)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setPosition((p) => Math.max(0, p - 5));
            if (e.key === 'ArrowRight') setPosition((p) => Math.min(100, p + 5));
          }}
          className="absolute top-1/2 flex size-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-forest-700 text-white shadow-lift"
          style={{ left: `${position}%` }}
        >
          <span aria-hidden className="text-sm">⇆</span>
        </button>
      </div>
    </div>
  );
}

const POLL_MS = 2500;
const FAILURE_CODES = ['unavailable', 'timeout', 'bad_image', 'no_face', 'model_missing', 'interrupted', 'failed'];
// The four operations of the AI module. `service` is the key in the AI service's /health answer.
const OPERATIONS = [
  { id: 'restore', icon: Wand2, service: 'restore', needs: 'restore' },
  { id: 'colorize', icon: Palette, service: 'colorize', needs: 'colorize' },
  { id: 'restore_colorize', icon: Sparkles, service: 'restore-colorize', needs: 'colorize' },
  { id: 'animate', icon: Film, service: 'animate', needs: 'animate' },
];
const isVideo = (job) => job?.operation === 'animate';

/** Result of PhotoAnalyzer: what the photo looks like and what we recommend. Nothing runs automatically. */
function AnalysisCard({ analysis, loading }) {
  const { t } = useI18n();
  if (loading) return <Card title={t('restoration.analysisTitle')}><div className="flex items-center gap-3 text-sm"><Spinner /> {t('restoration.analyzing')}</div></Card>;
  if (!analysis) return null;
  const good = (text, key) => <li key={key} className="flex items-center gap-2"><Check className="size-4 text-forest-600" aria-hidden /> {text}</li>;
  const warn = (text, key) => <li key={key} className="flex items-center gap-2"><AlertTriangle className="size-4 text-amber-600" aria-hidden /> {text}</li>;
  return (
    <Card title={t('restoration.analysisTitle')}>
      <ul className="space-y-1.5 text-sm">
        {analysis.faces > 0 ? good(t('restoration.analysis.faces', { count: analysis.faces })) : warn(t('restoration.analysis.noFaces'))}
        {good(t(`restoration.analysis.color.${analysis.colorMode}`))}
        {analysis.issues.includes('low_resolution')
          ? warn(t('restoration.analysis.lowRes', { w: analysis.width, h: analysis.height }))
          : good(t('restoration.analysis.resolution', { w: analysis.width, h: analysis.height }))}
        {analysis.issues.filter((i) => i !== 'low_resolution').map((i) => warn(t(`restoration.analysis.issues.${i}`), i))}
        {good(t('restoration.analysis.quality', { quality: t(`restoration.analysis.qualities.${analysis.quality}`), score: analysis.qualityScore }))}
      </ul>
      {analysis.recommended.length > 0 && (
        <p className="mt-3 text-sm">
          <span className="font-medium">{t('restoration.recommended')}</span>{' '}
          {analysis.recommended.map((r) => <Badge key={r} tone="mint" className="mr-1">{t(`restoration.ops.${r}.short`)}</Badge>)}
        </p>
      )}
      <p className="muted mt-2 text-xs">{t('restoration.analysisNote')}</p>
    </Card>
  );
}

/** Choose a photo that is already in the Photos archive. It is copied; the archive photo stays unchanged. */
function PhotoPickerModal({ open, onClose, onPick }) {
  const { treeId } = useTree();
  const { t } = useI18n();
  const [photos, setPhotos] = useState(null);
  useEffect(() => {
    if (!open || !treeId) return;
    setPhotos(null);
    api.get(`/trees/${treeId}/media?kind=photo&pageSize=60`).then((r) => setPhotos(r.media)).catch(() => setPhotos([]));
  }, [open, treeId]);
  return (
    <Modal open={open} onClose={onClose} title={t('restoration.pickTitle')} description={t('restoration.pickText')} size="xl">
      {photos === null ? <Spinner /> : photos.length === 0 ? <EmptyState title={t('restoration.pickEmpty')} className="py-6" /> : (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-5">
          {photos.filter((m) => m.mime_type?.startsWith('image/')).map((m) => (
            <button key={m.id} type="button" onClick={() => onPick(m)} className="group overflow-hidden rounded-xl border border-forest-900/10 text-left hover:border-forest-500">
              <img src={m.file_path} alt="" className="aspect-square w-full object-cover transition group-hover:scale-105" loading="lazy" />
              <p className="truncate px-2 py-1 text-xs">{m.title || m.original_name}</p>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

/**
 * AI photo module: Restore, Colorize, Restore + Colorize and Animate.
 * The browser only talks to our backend; the backend forwards the photo to the local Python
 * AI service and keeps every result in the AI history, where it can be viewed, compared and
 * downloaded. Results are not added to Photos from this page; originals are never changed.
 */
export default function RestorationPage() {
  const { treeId } = useTree();
  const { t } = useI18n();
  const toast = useToast();
  const inputRef = useRef(null);
  const [service, setService] = useState(null); // { configured, operations, animationModes }
  // Sequential processing: `source` is what the next operation works on. It starts as the original
  // photo and becomes the result of every successful photo operation (currentImage), so
  // Original -> Restore -> Colorize -> Animate works on the latest result. The original never changes.
  const [source, setSource] = useState(null);   // { kind: 'file' | 'media' | 'job' (its original) | 'result' (its result) }
  const [rootSource, setRootSource] = useState(null); // the original photo, to start again from it
  const [rootUrl, setRootUrl] = useState(null);       // the original photo shown in the comparison
  const [preview, setPreview] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [operation, setOperation] = useState('restore');
  const [mode, setMode] = useState('natural');
  const [job, setJob] = useState(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = useState('compare'); // compare | side
  const [zoom, setZoom] = useState(1);
  const [history, setHistory] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Failures are stored as codes on the server and translated here.
  const failureText = (code) => t(`restoration.failures.${FAILURE_CODES.includes(code) ? code : 'failed'}`);
  const opReady = (op) => Boolean(service?.operations?.[OPERATIONS.find((o) => o.id === op).service]);

  const loadHistory = useCallback(() => api.get('/restoration').then((r) => setHistory(r.restorations)).catch(() => setHistory([])), []);
  useEffect(() => {
    api.get('/restoration/status').then(setService).catch(() => setService({ configured: false, operations: {}, animationModes: [] }));
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (source?.kind !== 'file') { setPreview(source?.kind === 'media' ? source.media.file_path : null); return undefined; }
    const url = URL.createObjectURL(source.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [source]);

  // Poll the backend while the AI service is working. A failed poll is shown but polling continues.
  useEffect(() => {
    if (job?.status !== 'processing') return undefined;
    const timer = setInterval(async () => {
      try {
        const { restoration } = await api.get(`/restoration/${job.id}`);
        setError('');
        if (restoration.status !== 'processing') {
          setJob(restoration);
          if (restoration.analysis) setAnalysis(restoration.analysis);
          loadHistory();
          if (restoration.status === 'succeeded') {
            toast.success(t(`restoration.ops.${restoration.operation}.done`));
            // currentImage = the new result; the next operation (also Animate) starts from it.
            if (!isVideo(restoration)) {
              const next = { kind: 'result', job: restoration };
              setSource(next);
              runAnalysis(next);
            }
          }
        }
      } catch (e) {
        setError(e.message);
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [job, loadHistory, toast, t]);

  /** Fields that tell the backend where the photo comes from. */
  const sourceForm = (src) => {
    const form = new FormData();
    if (src.kind === 'file') form.append('photo', src.file);
    if (src.kind === 'media') form.append('mediaId', src.media.id);
    if (src.kind === 'job') form.append('fromId', src.job.id);
    if (src.kind === 'result') form.append('fromResultId', src.job.id);
    return form;
  };

  const runAnalysis = async (src) => {
    if (!service?.configured) return;
    setAnalyzing(true);
    try {
      const { analysis: a } = await api.post('/restoration/analyze', sourceForm(src));
      setAnalysis(a);
      // Pre-select the first recommendation, but never start anything.
      const first = a.recommended.includes('restore') && a.recommended.includes('colorize') ? 'restore_colorize' : a.recommended[0];
      if (first) setOperation(first);
    } catch {
      setAnalysis(null);
    } finally {
      setAnalyzing(false);
    }
  };

  const chooseSource = (src) => {
    setError('');
    setJob(null);
    setAnalysis(null);
    setZoom(1);
    setSource(src);
    setRootSource(src);
    setRootUrl(null);
    runAnalysis(src);
  };

  const pick = (f) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) { setError(t('restoration.notImage')); return; }
    if (f.size > 20 * 1024 * 1024) { setError(t('restoration.tooLarge')); return; }
    chooseSource({ kind: 'file', file: f });
  };

  const start = async () => {
    if (starting || !source) return;
    const form = sourceForm(source);
    form.append('operation', operation);
    if (operation === 'animate') form.append('mode', mode);
    if (treeId) form.append('treeId', treeId);
    setStarting(true);
    setError('');
    try {
      const { restoration } = await api.post('/restoration', form);
      setJob(restoration);
      // The first job stores the original; starting again from the original reuses it (no new upload).
      if (rootSource?.kind === 'file' || rootSource?.kind === 'media') {
        setRootSource({ kind: 'job', job: restoration });
        setRootUrl(restoration.original_path);
      }
      if (source.kind === 'file') setSource({ kind: 'job', job: restoration });
      loadHistory();
    } catch (e) {
      setError(e.message);
    } finally {
      setStarting(false);
    }
  };

  const reset = () => { setSource(null); setRootSource(null); setRootUrl(null); setJob(null); setAnalysis(null); setError(''); };
  /** Back to the untouched original: the next operation starts from it again. */
  const startOver = () => {
    if (!rootSource) return;
    setSource(rootSource); setJob(null); setZoom(1); runAnalysis(rootSource);
  };
  const openFromHistory = (r) => {
    const root = { kind: 'job', job: r };
    setRootSource(root); setRootUrl(r.original_path);
    // A finished photo becomes the current image, so the chain can be continued from it.
    setSource(r.status === 'succeeded' && !isVideo(r) ? { kind: 'result', job: r } : root);
    setJob(r); setAnalysis(r.analysis || null); setZoom(1);
    setOperation(r.operation || 'restore');
    if (r.options?.mode) setMode(r.options.mode);
  };
  const removeFromHistory = async (r) => {
    try {
      await api.delete(`/restoration/${r.id}`);
      if (job?.id === r.id) reset();
      loadHistory();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const result = job?.status === 'succeeded' ? job.result_path : null;
  const processing = starting || job?.status === 'processing';
  // The comparison always shows the untouched original; while working, the photo being processed.
  const original = result
    ? (rootUrl || job.original_path)
    : (job?.original_path || (source?.kind === 'result' ? source.job.result_path : null) || rootUrl || preview);
  const opLabel = (op) => t(`restoration.ops.${op}.title`);
  const chainOf = (r) => [...(r.options?.chain || []), r.operation || 'restore'];
  const chainText = (ops) => [t('restoration.labelOriginal'), ...ops.map((op) => t(`restoration.ops.${op}.short`))].join(' → ');
  const currentChain = source?.kind === 'result' ? chainOf(source.job) : [];
  const resultLabel = job ? t(`restoration.ops.${job.operation || 'restore'}.label`) : t('restoration.labelResult');
  const downloadName = job ? `genmemory-${job.operation || 'restore'}-${job.id}${isVideo(job) ? '.mp4' : '.png'}` : undefined;

  return (
    <Page title={t('restoration.title')} subtitle={t('restoration.subtitle')}>
      {service?.configured === false && (
        <div className="mb-5"><Alert tone="info">{t('restoration.serviceDown')}</Alert></div>
      )}
      {error && <div className="mb-5"><Alert>{error}</Alert></div>}

      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          {!original ? (
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files[0]); }}
              className={`card flex flex-col items-center justify-center border-2 border-dashed px-6 py-16 text-center transition ${dragging ? 'border-forest-500 bg-mint-50' : ''}`}
            >
              <span className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-mint-100 text-forest-700"><ImageUp className="size-8" aria-hidden /></span>
              <h2 className="text-xl font-semibold">{t('restoration.uploadTitle')}</h2>
              <p className="muted mt-1 mb-5 max-w-md text-sm">{t('restoration.uploadText')}</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button icon={ImageUp} onClick={() => inputRef.current?.click()}>{t('restoration.choose')}</Button>
                {treeId && <Button variant="secondary" icon={Images} onClick={() => setPickerOpen(true)}>{t('restoration.fromPhotos')}</Button>}
              </div>
              <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { pick(e.target.files[0]); e.target.value = ''; }} />
            </div>
          ) : (
            <Card
              title={result ? `${t('restoration.beforeAfter')} · ${chainOf(job).map((op) => t(`restoration.ops.${op}.short`)).join(' → ')}` : t('restoration.original')}
              action={<Button size="sm" variant="ghost" icon={RotateCcw} onClick={reset}>{t('restoration.newPhoto')}</Button>}
            >
              {result && isVideo(job) ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <figure className="overflow-hidden rounded-2xl bg-forest-950">
                      <img src={original} alt={t('restoration.originalAlt')} className="block w-full" />
                      <figcaption className="bg-white px-3 py-2 text-center text-xs font-medium dark:bg-forest-900">{t('restoration.labelOriginal')}</figcaption>
                    </figure>
                    <figure className="overflow-hidden rounded-2xl bg-forest-950">
                      {/* muted + playsInline let browsers autoplay; the video has no sound anyway */}
                      <video src={result} className="block w-full" controls autoPlay loop muted playsInline />
                      <figcaption className="bg-white px-3 py-2 text-center text-xs font-medium dark:bg-forest-900">
                        {resultLabel} · {t(`restoration.modes.${job.options?.mode || 'natural'}.title`)}
                      </figcaption>
                    </figure>
                  </div>
                  <p className="muted mt-3 text-xs">{t('restoration.videoOnlyHere')}</p>
                </>
              ) : result ? (
                <>
                  <div className="mb-4 flex flex-wrap items-center gap-2">
                    <div className="flex rounded-xl bg-forest-900/5 p-1 text-sm dark:bg-white/10" role="radiogroup" aria-label={t('restoration.compareMode')}>
                      {[['compare', t('restoration.slider')], ['side', t('restoration.sideBySide')]].map(([id, label]) => (
                        <button key={id} type="button" role="radio" aria-checked={view === id} onClick={() => setView(id)} className={`rounded-lg px-3 py-1.5 font-medium ${view === id ? 'bg-white shadow-sm dark:bg-forest-700' : 'muted'}`}>{label}</button>
                      ))}
                    </div>
                    <div className="ml-auto flex items-center gap-1">
                      <Button size="icon" variant="secondary" icon={ZoomOut} onClick={() => setZoom((z) => Math.max(1, z - 0.5))} disabled={zoom <= 1} aria-label={t('restoration.zoomOut')} />
                      <span className="w-12 text-center text-sm">{Math.round(zoom * 100)}%</span>
                      <Button size="icon" variant="secondary" icon={ZoomIn} onClick={() => setZoom((z) => Math.min(4, z + 0.5))} disabled={zoom >= 4} aria-label={t('restoration.zoomIn')} />
                    </div>
                  </div>
                  {view === 'compare' ? <CompareSlider before={original} after={result} zoom={zoom} afterLabel={resultLabel} /> : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {[[t('restoration.labelOriginal'), original], [resultLabel, result]].map(([label, src]) => (
                        <figure key={label} className="overflow-auto rounded-2xl bg-forest-950">
                          <img src={src} alt={label} style={{ width: `${zoom * 100}%`, maxWidth: 'none' }} className="block" />
                          <figcaption className="bg-white px-3 py-2 text-center text-xs font-medium dark:bg-forest-900">{label}</figcaption>
                        </figure>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="relative overflow-hidden rounded-2xl bg-forest-950">
                  <img src={original} alt={t('restoration.originalAlt')} className={`mx-auto max-h-[60vh] transition ${processing ? 'opacity-60 blur-[1px]' : ''}`} />
                  {processing && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-forest-950/40 px-6 text-center text-white">
                      <Sparkles className="size-8 animate-pulse" aria-hidden />
                      <p className="font-medium">{t(`restoration.ops.${job?.operation || operation}.working`)}</p>
                      <p className="max-w-md text-xs text-white/75">{t(`restoration.ops.${job?.operation || operation}.workingText`)}</p>
                    </div>
                  )}
                </div>
              )}

              {result && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <a href={result} download={downloadName} className="inline-flex h-10 items-center gap-2 rounded-xl border border-forest-900/15 bg-white px-4 text-sm font-medium hover:bg-forest-50 dark:bg-forest-900">
                    <Download className="size-4" aria-hidden /> {t('common.download')}
                  </a>
                  {job.duration_seconds && <span className="muted text-xs">{t('restoration.tookSeconds', { seconds: Math.round(job.duration_seconds) })}</span>}
                </div>
              )}
              {job?.status === 'failed' && <div className="mt-4"><Alert>{failureText(job.error_message)}</Alert></div>}
            </Card>
          )}

          {original && <AnalysisCard analysis={analysis} loading={analyzing} />}

          {original && !processing && (
            <Card title={t('restoration.whatToDo')}>
              <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-forest-900/5 px-3 py-2 text-sm dark:bg-white/10">
                <span className="muted">{t('restoration.appliesTo')}</span>
                <span className="font-medium">{currentChain.length ? chainText(currentChain) : t('restoration.labelOriginal')}</span>
                {currentChain.length > 0 && rootSource && (
                  <Button size="sm" variant="ghost" icon={RotateCcw} onClick={startOver} className="ml-auto">{t('restoration.startOver')}</Button>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label={t('restoration.whatToDo')}>
                {OPERATIONS.map(({ id, icon: Icon }) => {
                  const ready = opReady(id);
                  const recommended = analysis?.recommended.includes(id)
                    || (id === 'restore_colorize' && analysis?.recommended.includes('restore') && analysis?.recommended.includes('colorize'));
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={operation === id}
                      disabled={!ready}
                      onClick={() => setOperation(id)}
                      className={`flex items-start gap-3 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${operation === id ? 'border-forest-600 bg-mint-50 ring-1 ring-forest-600 dark:bg-white/5' : 'border-forest-900/12 hover:border-forest-900/30 dark:border-white/15'}`}
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-mint-100 text-forest-700"><Icon className="size-5" aria-hidden /></span>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-1.5 font-medium">{opLabel(id)} {recommended && <Badge tone="mint">{t('restoration.recommendedBadge')}</Badge>}</span>
                        <span className="muted block text-xs">{ready ? t(`restoration.ops.${id}.text`) : t('restoration.notInstalled')}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {operation === 'animate' && (
                <fieldset className="mt-4">
                  <legend className="mb-2 text-sm font-medium">{t('restoration.animationType')}</legend>
                  <div className="flex flex-wrap gap-2">
                    {(service?.animationModes || []).map((m) => (
                      <label key={m} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${mode === m ? 'border-forest-600 bg-mint-50 dark:bg-white/5' : 'border-forest-900/12 dark:border-white/15'}`}>
                        <input type="radio" name="animation-mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="accent-forest-700" />
                        <span>
                          <span className="font-medium">{t(`restoration.modes.${m}.title`)}</span>
                          <span className="muted block text-xs">{t(`restoration.modes.${m}.text`)}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {analysis && analysis.faces === 0 && <p className="mt-2 text-xs text-amber-700">{t('restoration.animateNeedsFace')}</p>}
                  {analysis?.faces > 1 && <p className="muted mt-2 text-xs">{t('restoration.animateManyFaces')}</p>}
                </fieldset>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button size="lg" icon={operation === 'animate' ? Film : Wand2} onClick={start} disabled={!opReady(operation)} loading={starting}>
                  {job?.status === 'failed' && job.operation === operation ? t('restoration.retry') : t(`restoration.ops.${operation}.button`)}
                </Button>
                {service?.device === 'cpu' && <span className="muted text-xs">{t('restoration.cpuHint')}</span>}
              </div>
            </Card>
          )}

        </div>

        <Card title={<span className="inline-flex items-center gap-2"><History className="size-4" aria-hidden /> {t('restoration.history')}</span>}>
          {history === null ? <Spinner /> : history.length === 0 ? <EmptyState title={t('restoration.noHistory')} className="py-4" /> : (
            <ul className="space-y-2">
              {history.map((r) => (
                <li key={r.id} className={`flex items-center gap-3 rounded-xl p-1.5 ${job?.id === r.id ? 'bg-mint-50 dark:bg-white/5' : ''}`}>
                  <button type="button" onClick={() => openFromHistory(r)} className="flex flex-1 items-center gap-3 text-left">
                    <span className="relative shrink-0">
                      <img src={isVideo(r) || !r.result_path ? r.original_path : r.result_path} alt="" className="size-12 rounded-lg object-cover" loading="lazy" />
                      {isVideo(r) && <Film className="absolute right-0.5 bottom-0.5 size-4 rounded bg-black/60 p-0.5 text-white" aria-hidden />}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium break-words">
                        {r.options?.chain?.length ? chainOf(r).map((op) => t(`restoration.ops.${op}.short`)).join(' → ') : opLabel(r.operation || 'restore')}
                        {isVideo(r) && r.options?.mode ? ` · ${t(`restoration.modes.${r.options.mode}.title`)}` : ''}
                      </p>
                      <Badge tone={r.status === 'succeeded' ? 'green' : r.status === 'failed' ? 'red' : 'amber'}>{t(`restoration.status.${r.status}`)}</Badge>
                      <p className="muted mt-0.5 text-xs">{timeAgo(r.created_at)}</p>
                    </div>
                  </button>
                  <Button size="icon-sm" variant="ghost" icon={Trash2} onClick={() => removeFromHistory(r)} aria-label={t('restoration.deleteAria', { date: formatDate(r.created_at) })} />
                </li>
              ))}
            </ul>
          )}
          <p className="muted mt-3 flex items-start gap-1.5 text-xs"><ScanFace className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {t('restoration.historyNote')}</p>
        </Card>
      </div>

      <PhotoPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(m) => { setPickerOpen(false); chooseSource({ kind: 'media', media: m }); }}
      />
    </Page>
  );
}
