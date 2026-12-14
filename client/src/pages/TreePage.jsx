import { ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { Network, Settings2, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CreateTreeModal } from '../components/TreeModals.jsx';
import { TreeSwitcher } from '../components/layout/TreeSwitcher.jsx';
import { PersonProfilePanel } from '../components/person/PersonProfilePanel.jsx';
import { buildFanRings, FanChart } from '../components/tree/FanChart.jsx';
import { ListView } from '../components/tree/ListView.jsx';
import { StandardTree } from '../components/tree/StandardTree.jsx';
import { GenerationSelector, PersonSearch, TreeControls, ViewModeSwitcher } from '../components/tree/TreeControls.jsx';
import { TreeSettingsDrawer } from '../components/tree/TreeControls.jsx';
import { Button, EmptyState, ErrorState, PageLoader } from '../components/ui/index.js';
import { useTree } from '../context/TreeContext.jsx';
import { useI18n } from '../i18n/index.jsx';
import { fullName } from '../lib/format.js';
import { rememberVisit } from '../lib/format.js';
import { closeBranch, EMPTY_VIEW, hiddenCount, openBranch, selectVisiblePeople } from '../lib/treeLayout.js';

/** People whose wedding anniversary (partner start_date) is within the next 14 days. */
function upcomingAnniversaries(relations) {
  const ids = new Set();
  const today = new Date();
  for (const r of relations) {
    if (r.type !== 'partner' || !r.start_date || r.end_date) continue;
    const [, m, d] = r.start_date.split('-').map(Number);
    const next = new Date(today.getFullYear(), m - 1, d);
    if (next < new Date(today.getFullYear(), today.getMonth(), today.getDate())) next.setFullYear(today.getFullYear() + 1);
    if ((next - today) / 86400000 <= 14) { ids.add(r.person1_id); ids.add(r.person2_id); }
  }
  return ids;
}

function TreeWorkspace() {
  const {
    tree, graph, index, rootId, relationshipOf, settings, updateSettings, canEdit,
  } = useTree();
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const flow = useReactFlow();
  const fanRef = useRef(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Which branches are opened / folded. Shared by the tree and the fan, so switching views keeps them.
  const [view, setView] = useState(EMPTY_VIEW);
  const [focusRequest, setFocusRequest] = useState(null);
  const [highlightId, setHighlightId] = useState(null);

  const mode = settings.viewMode || 'tree';
  const generations = settings.generations >= 5 ? Infinity : settings.generations;
  const selectedId = Number(params.get('person')) || null;
  const panelTab = params.get('tab') || 'profile';
  // Labels like "Ви", "Мати", "Двоюрідна сестра" relative to the root person (translated in TreeContext).
  const labelOf = relationshipOf;
  const anniversaries = useMemo(() => upcomingAnniversaries(graph.relations), [graph.relations]);

  useEffect(() => { setView(EMPTY_VIEW); }, [rootId]);

  // Only these people are drawn; the rest of the tree stays loaded but folded away.
  const { visible } = useMemo(() => selectVisiblePeople(index, rootId, generations, view), [index, rootId, generations, view]);
  const fanRings = useMemo(() => buildFanRings(index, rootId, visible), [index, rootId, visible]);
  const shownCount = mode === 'fan' ? fanRings.flat().filter((id) => id != null).length : visible.size;

  /** Brings a hidden person onto the canvas (search, "show in tree", a relative just added). */
  const reveal = useCallback((id) => {
    if (!index.byId.has(id) || visible.has(id)) return;
    setView((v) => openBranch(index, rootId, generations, v, { id, dir: 'reveal' }));
  }, [index, rootId, generations, visible]);

  // People added while the tree is open (e.g. a new parent of the top ancestor) appear right away.
  const knownIds = useRef(null);
  useEffect(() => {
    const ids = graph.persons.map((p) => p.id);
    const previous = knownIds.current;
    knownIds.current = { treeId: tree?.id, ids: new Set(ids) };
    if (!previous || previous.treeId !== tree?.id) return;
    const added = ids.filter((id) => !previous.ids.has(id));
    added.forEach((id) => setView((v) => openBranch(index, rootId, generations, v, { id, dir: 'reveal' })));
  }, [graph.persons, tree?.id, index, rootId, generations]);

  // "Add person" from the dashboard opens the root's Add relative tab.
  useEffect(() => {
    if (params.get('add') && rootId) setParams({ person: rootId, tab: 'add' }, { replace: true });
  }, [params, rootId, setParams]);

  useEffect(() => {
    const person = selectedId && index.byId.get(selectedId);
    if (person) rememberVisit(`/tree?person=${selectedId}`, 'tree.lastVisitPerson', { person: fullName(person), tree: tree?.name });
    else rememberVisit('/tree', 'tree.lastVisitTree', { tree: tree?.name });
  }, [selectedId, index, tree?.name]);

  const openPerson = useCallback((id, tab = 'profile') => {
    setParams(tab === 'profile' ? { person: id } : { person: id, tab }, { replace: false });
  }, [setParams]);
  const closePanel = useCallback(() => setParams({}, { replace: false }), [setParams]);
  const onEdit = useCallback((id) => openPerson(id, 'edit'), [openPerson]);
  const onAdd = useCallback((id) => openPerson(id, 'add'), [openPerson]);

  /**
   * + / – on a card: "+" opens the branch (parents with their whole family, or all descendants)
   * and folds other large branches; "–" closes it. Data is never changed, only the view.
   */
  const [anchorId, setAnchorId] = useState(null);
  const onToggleBranch = useCallback((id, direction, currentlyShown) => {
    setAnchorId(id);
    setView((v) => (currentlyShown
      ? closeBranch(index, rootId, generations, v, id, direction)
      : openBranch(index, rootId, generations, v, { id, dir: direction })));
  }, [index, rootId, generations]);
  const onFanExpand = useCallback((id) => onToggleBranch(id, 'up', false), [onToggleBranch]);
  const fanHiddenCount = useCallback((id) => hiddenCount(index, rootId, generations, visible, id, 'up'), [index, rootId, generations, visible]);

  const onSearchPick = (id) => {
    reveal(id);
    setFocusRequest({ id, at: Date.now() });
    setHighlightId(id);
    setTimeout(() => setHighlightId(null), 2500);
    openPerson(id);
  };

  const controls = mode === 'fan'
    ? { onZoomIn: () => fanRef.current?.zoomIn(), onZoomOut: () => fanRef.current?.zoomOut(), onFit: () => fanRef.current?.fit(), onCenter: () => fanRef.current?.center() }
    : {
      onZoomIn: () => flow.zoomIn({ duration: 200 }),
      onZoomOut: () => flow.zoomOut({ duration: 200 }),
      onFit: () => flow.fitView({ padding: 0.15, duration: 300 }),
      onCenter: () => setFocusRequest({ id: rootId, at: Date.now() }),
    };

  return (
    <div className="flex h-[calc(100dvh-4rem)] flex-col lg:h-dvh">
      {/* Toolbar */}
      <div className="relative z-20 flex flex-wrap items-center gap-2 border-b border-forest-900/8 bg-white/80 px-3 py-2.5 backdrop-blur sm:px-4 dark:border-white/10 dark:bg-forest-900/80">
        <div className="mr-auto min-w-0">
          {/* "Current tree ▼": switch to another tree or create a new one */}
          <TreeSwitcher />
          {/* Tree / fan: people drawn right now of everyone in the tree; the list shows everyone. */}
          <p className="muted text-xs">
            {mode === 'list'
              ? t('tree.people', { count: graph.persons.length })
              : t('tree.peopleShown', { shown: shownCount, count: graph.persons.length })}
          </p>
        </div>
        <PersonSearch persons={graph.persons} onPick={onSearchPick} className="order-last w-full sm:order-none sm:w-56" />
        {mode !== 'list' && <GenerationSelector value={settings.generations} onChange={(n) => updateSettings({ generations: n })} />}
        <ViewModeSwitcher value={mode} onChange={(m) => updateSettings({ viewMode: m })} />
        <Button variant="secondary" size="icon" icon={Settings2} onClick={() => setSettingsOpen(true)} aria-label={t('tree.settings')} />
        {canEdit && (
          <Button icon={UserPlus} onClick={() => onAdd(selectedId || rootId)} aria-label={t('tree.addRelative')}>
            <span className="hidden sm:inline">{t('tree.addRelative')}</span>
          </Button>
        )}
      </div>

      {/* Canvas */}
      <div className="relative flex-1 overflow-hidden bg-gradient-to-b from-cream-50 to-mint-50/40 dark:from-forest-950 dark:to-forest-950">
        <div key={mode} className="size-full animate-fade-in">
          {mode === 'tree' && (
            <StandardTree
              index={index}
              rootId={rootId}
              generations={generations}
              visible={visible}
              settings={settings}
              relationshipOf={labelOf}
              selectedId={selectedId}
              highlightId={highlightId}
              focusRequest={focusRequest}
              onToggleBranch={onToggleBranch}
              anchorId={anchorId}
              onSelect={openPerson}
              onEdit={onEdit}
              onAdd={onAdd}
              canEdit={canEdit}
              anniversaries={settings.showAnniversaries ? anniversaries : null}
            />
          )}
          {mode === 'fan' && (
            <FanChart
              ref={fanRef}
              index={index}
              rootId={rootId}
              rings={fanRings}
              visible={visible}
              onExpand={onFanExpand}
              hiddenCountOf={fanHiddenCount}
              settings={settings}
              selectedId={selectedId}
              highlightId={highlightId}
              onSelect={openPerson}
            />
          )}
          {mode === 'list' && (
            <div className="size-full bg-white dark:bg-forest-900">
              <ListView persons={graph.persons} relationshipOf={labelOf} selectedId={selectedId} onSelect={openPerson} onEdit={onEdit} canEdit={canEdit} focusRequest={focusRequest} />
            </div>
          )}
        </div>
        {mode !== 'list' && <TreeControls {...controls} />}

        {selectedId && index.byId.has(selectedId) && (
          <PersonProfilePanel
            key={selectedId}
            personId={selectedId}
            initialTab={panelTab}
            onClose={closePanel}
            onSelect={openPerson}
            onFocus={mode === 'list' ? null : (id) => { reveal(id); setFocusRequest({ id, at: Date.now() }); }}
          />
        )}
      </div>

      <TreeSettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

export default function TreePage() {
  const { trees, tree, graphLoading, error, rootId } = useTree();
  const { t } = useI18n();
  const [createOpen, setCreateOpen] = useState(false);
  const navigate = useNavigate();

  if (trees === null || (graphLoading && !tree)) return <PageLoader label={t('tree.loading')} />;
  if (error) return <ErrorState message={error} onRetry={() => window.location.reload()} />;
  if (trees.length === 0 || !tree) {
    return (
      <div className="p-6">
        <div className="card mx-auto max-w-xl">
          <EmptyState icon={Network} title={t('trees.noTree')} message={t('trees.noTreeText')} action={<Button onClick={() => setCreateOpen(true)}>{t('dashboard.createTree')}</Button>} />
        </div>
        <CreateTreeModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={() => navigate('/tree')} />
      </div>
    );
  }
  if (!rootId) {
    return (
      <div className="p-4 sm:p-6">
        <TreeSwitcher />
        <EmptyState icon={Network} title={t('trees.noRoot')} />
      </div>
    );
  }

  return (
    <ReactFlowProvider>
      <TreeWorkspace />
    </ReactFlowProvider>
  );
}
