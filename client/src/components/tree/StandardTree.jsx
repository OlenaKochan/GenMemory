import { Background, BaseEdge, Handle, Position, ReactFlow, useNodesInitialized, useReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Cake, Minus, Pencil, Plus } from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { translate } from '../../i18n/index.jsx';
import { eventType } from '../../lib/eventTypes.js';
import { isDeceased, lifeSpan } from '../../lib/format.js';
import { CARD_HEIGHT, CARD_WIDTH, hiddenCount, layoutFamilyTree } from '../../lib/treeLayout.js';
import { Avatar } from '../ui/index.js';

const GENDER_BORDER = {
  male: 'border-sky-300 dark:border-sky-700',
  female: 'border-rose-300 dark:border-rose-700',
};

function hasBirthdaySoon(person) {
  if (!person.birth_date || isDeceased(person)) return false;
  const [, m, d] = person.birth_date.split('-').map(Number);
  const today = new Date();
  let next = new Date(today.getFullYear(), m - 1, d);
  if (next < new Date(today.getFullYear(), today.getMonth(), today.getDate())) next.setFullYear(today.getFullYear() + 1);
  return (next - today) / 86400000 <= 14;
}

/**
 * Card used for a person in the tree. What it shows is driven by the personal tree settings.
 * Fixed size so the layout algorithm can rely on it.
 */
export const PersonCard = memo(function PersonCard({
  person, relationship, settings, selected, highlighted, isRoot, onEdit, onAdd, width, height, anniversary,
}) {
  const deceased = isDeceased(person);
  const name = [person.first_name, person.last_name].filter(Boolean).join(' ');
  return (
    <div
      style={{ width, height }}
      className={`group relative flex items-center gap-3 rounded-2xl border-2 bg-white px-3 text-left shadow-soft transition-all duration-200
        hover:-translate-y-0.5 hover:shadow-lift dark:bg-forest-900
        ${GENDER_BORDER[person.gender] || 'border-forest-200 dark:border-forest-700'}
        ${selected ? 'ring-4 ring-forest-500/40' : ''} ${highlighted ? 'ring-4 ring-amber-400/70' : ''}
        ${isRoot ? 'bg-mint-50 dark:bg-forest-800' : ''}`}
    >
      {settings.showDeceased && deceased && (
        // Black ribbon in the corner for deceased people
        <span className="absolute -top-px -left-px h-5 w-5 overflow-hidden rounded-tl-2xl" aria-hidden>
          <span className="absolute top-1 -left-2 block h-1.5 w-8 -rotate-45 bg-forest-950 dark:bg-cream-100" />
        </span>
      )}
      {settings.showPhotos && <Avatar person={person} size="md" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm leading-tight font-semibold" title={name}>{name}</p>
        {settings.showDates && <p className="muted truncate text-xs">{lifeSpan(person)}</p>}
        {settings.showRelationship && relationship && (
          <p className="truncate text-[11px] font-medium text-forest-600 dark:text-mint-300">{relationship}</p>
        )}
        {settings.showBioPreview && person.biography_preview && (
          <p className="muted truncate text-[11px] italic">{person.biography_preview}</p>
        )}
        {settings.showFacts && (
          <p className="muted truncate text-[11px]">{translate('tree.factsPhotos', { facts: person.event_count, photos: person.photo_count })}</p>
        )}
      </div>

      <div className="absolute -top-2.5 right-2 flex gap-1">
        {settings.showBirthdays && hasBirthdaySoon(person) && (
          <span className="rounded-full bg-amber-100 p-1 text-amber-700 shadow-sm" title={translate('tree.birthdaySoon')}><Cake className="size-3" aria-label={translate('tree.birthdaySoon')} /></span>
        )}
        {settings.showAnniversaries && anniversary && (
          <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 shadow-sm" title={translate('tree.anniversarySoon')}>♥</span>
        )}
        {settings.showEventIcons && person.event_types?.slice(0, 3).map((t) => {
          const Icon = eventType(t).icon;
          return <span key={t} className="rounded-full bg-white p-1 text-forest-700 shadow-sm dark:bg-forest-800 dark:text-mint-300" title={eventType(t).label}><Icon className="size-3" aria-hidden /></span>;
        })}
      </div>

      {settings.showEditButtons && (onEdit || onAdd) && (
        <div className="absolute right-1.5 bottom-1.5 flex gap-0.5 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
          {onEdit && (
            <button type="button" onClick={(e) => { e.stopPropagation(); onEdit(); }} className="rounded-md p-1 text-forest-700 hover:bg-forest-100 dark:text-mint-300 dark:hover:bg-forest-700" aria-label={translate('tree.editPerson', { name })}>
              <Pencil className="size-3.5" />
            </button>
          )}
          {onAdd && (
            <button type="button" onClick={(e) => { e.stopPropagation(); onAdd(); }} className="rounded-md p-1 text-forest-700 hover:bg-forest-100 dark:text-mint-300 dark:hover:bg-forest-700" aria-label={translate('tree.addRelativeOf', { name })}>
              <Plus className="size-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
});

/** + / – button on the top (parents) or bottom (children) edge of a card; "+" shows how many people it opens. */
function CollapseButton({ position, collapsed, count, onClick, label }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      aria-label={label}
      aria-expanded={!collapsed}
      title={label}
      className={`nodrag absolute left-1/2 z-10 flex h-6 min-w-6 -translate-x-1/2 items-center justify-center gap-0.5 rounded-full border border-forest-900/15 px-1
        bg-white text-forest-800 shadow-sm transition hover:scale-110 hover:bg-mint-100 dark:border-white/20 dark:bg-forest-800 dark:text-mint-200
        ${position === 'top' ? '-top-3' : '-bottom-3'}`}
    >
      {collapsed ? <Plus className="size-3.5" /> : <Minus className="size-3.5" />}
      {collapsed && count > 0 && <span className="pr-0.5 text-[11px] leading-none font-semibold">{count}</span>}
    </button>
  );
}

const collapseLabel = (key, person, count) => {
  const label = translate(key, { name: person.first_name });
  return count ? `${label} (${translate('tree.hiddenPeople', { count })})` : label;
};

const PersonNode = memo(function PersonNode({ data }) {
  const { person, collapse } = data;
  return (
    <div className="relative">
      {/* Invisible handles: React Flow needs them, our own connector paths do the drawing. */}
      <Handle type="target" position={Position.Top} className="!opacity-0" isConnectable={false} />
      {collapse.hasParents && (
        <CollapseButton position="top" collapsed={collapse.upCollapsed} count={collapse.upCount} onClick={collapse.toggleUp} label={collapseLabel(collapse.upCollapsed ? 'tree.showParents' : 'tree.hideParents', person, collapse.upCount)} />
      )}
      <PersonCard {...data.card} person={person} width={CARD_WIDTH} height={CARD_HEIGHT} />
      {collapse.hasChildren && (
        <CollapseButton position="bottom" collapsed={collapse.downCollapsed} count={collapse.downCount} onClick={collapse.toggleDown} label={collapseLabel(collapse.downCollapsed ? 'tree.showChildren' : 'tree.hideChildren', person, collapse.downCount)} />
      )}
      <Handle type="source" position={Position.Bottom} className="!opacity-0" isConnectable={false} />
    </div>
  );
});

/** Edge that draws a precomputed orthogonal path. */
function FamilyEdge({ data }) {
  return (
    <BaseEdge
      path={data.path}
      style={{
        stroke: data.kind === 'partner' ? '#d97786' : '#7cb993',
        strokeWidth: data.kind === 'partner' ? 2.5 : 2,
        strokeDasharray: data.dashed ? '6 4' : undefined,
      }}
    />
  );
}

const nodeTypes = { person: PersonNode };
const edgeTypes = { family: FamilyEdge };

/**
 * Standard hierarchical tree. Positions come from layoutFamilyTree(); nodes are not draggable,
 * so zoom/pan never changes the generational structure.
 */
export function StandardTree({
  index, rootId, generations, visible, settings, relationshipOf, selectedId, highlightId, focusRequest,
  onToggleBranch, anchorId, onSelect, onEdit, onAdd, canEdit, anniversaries,
}) {
  const { setCenter, fitView, getViewport } = useReactFlow();

  // Only the people opened right now are laid out (see selectVisiblePeople in treeLayout.js).
  const layout = useMemo(() => layoutFamilyTree(index, rootId, visible), [index, rootId, visible]);

  const nodes = useMemo(() => layout.people.map(({ id, x, y }) => {
    const person = index.byId.get(id);
    return {
      id: String(id),
      type: 'person',
      position: { x, y },
      draggable: false,
      connectable: false,
      data: {
        person,
        card: {
          relationship: relationshipOf(id),
          settings,
          selected: selectedId === id,
          highlighted: highlightId === id,
          isRoot: id === rootId,
          anniversary: anniversaries?.has(id),
          onEdit: canEdit ? () => onEdit(id) : null,
          onAdd: canEdit ? () => onAdd(id) : null,
        },
        collapse: (() => {
          // "+" while any parent / child is hidden (it opens that whole branch), "–" once all are shown.
          const upCollapsed = index.parentsOf(id).some((p) => !visible.has(p));
          const downCollapsed = index.childrenOf(id).some((c) => !visible.has(c));
          return {
            hasParents: index.parentsOf(id).length > 0,
            hasChildren: index.childrenOf(id).length > 0,
            upCollapsed,
            downCollapsed,
            upCount: upCollapsed ? hiddenCount(index, rootId, generations, visible, id, 'up') : 0,
            downCount: downCollapsed ? hiddenCount(index, rootId, generations, visible, id, 'down') : 0,
            toggleUp: () => onToggleBranch(id, 'up', !upCollapsed),
            toggleDown: () => onToggleBranch(id, 'down', !downCollapsed),
          };
        })(),
      },
    };
  }), [layout, index, visible, generations, relationshipOf, settings, selectedId, highlightId, rootId, canEdit, onEdit, onAdd, onToggleBranch, anniversaries]);

  const edges = useMemo(() => layout.connectors.map((c) => ({
    id: c.id,
    source: String(c.source),
    target: String(c.target),
    type: 'family',
    data: { path: c.path, kind: c.kind },
    selectable: false,
    focusable: false,
  })), [layout]);

  // Opening or closing a branch keeps the camera where it is: the layout keeps the root's part
  // of the chart in place and grows new branches around it, so nothing jumps. Only if the card
  // that was clicked moved out of sight does the camera glide to it. (The fit button re-centres.)
  const shown = useRef(null);
  const keptView = useRef(false);
  const pane = useRef(null);
  useLayoutEffect(() => {
    const previous = shown.current;
    shown.current = { layout, rootId, generations };
    keptView.current = false;
    if (!previous || anchorId == null || previous.rootId !== rootId || previous.generations !== generations) return;
    if (previous.layout === layout) return;
    keptView.current = true;
    const card = layout.people.find((p) => p.id === anchorId);
    if (!card) return;
    const { x, y, zoom } = getViewport();
    const left = card.x * zoom + x;
    const top = card.y * zoom + y;
    const width = pane.current?.clientWidth ?? 0;
    const height = pane.current?.clientHeight ?? 0;
    const outOfSight = left + CARD_WIDTH * zoom < 0 || left > width || top + CARD_HEIGHT * zoom < 0 || top > height;
    if (outOfSight) setCenter(card.x + CARD_WIDTH / 2, card.y + CARD_HEIGHT / 2, { zoom, duration: 400 });
  }, [layout, rootId, generations, anchorId, getViewport, setCenter]);

  // Re-fit when the set of visible people changes shape (generations, root, another tree).
  // Waiting for useNodesInitialized() makes sure React Flow has measured the cards first.
  const nodesInitialized = useNodesInitialized();
  useEffect(() => {
    if (!nodesInitialized || keptView.current) return undefined;
    const t = setTimeout(() => fitView({ padding: 0.15, duration: 300, maxZoom: 1.1 }), 30);
    return () => clearTimeout(t);
  }, [nodesInitialized, rootId, generations, fitView, layout.people.length]);

  // Search: move the camera to the requested person once they are on the canvas (a hidden person
  // is revealed first), after the re-fit above, and only once per request.
  const focusedRequest = useRef(null);
  useEffect(() => {
    if (!focusRequest || focusedRequest.current === focusRequest) return undefined;
    const p = layout.people.find((n) => n.id === focusRequest.id);
    if (!p) return undefined;
    const t = setTimeout(() => {
      focusedRequest.current = focusRequest;
      setCenter(p.x + CARD_WIDTH / 2, p.y + CARD_HEIGHT / 2, { zoom: 1.1, duration: 500 });
    }, 80);
    return () => clearTimeout(t);
  }, [focusRequest, layout.people, setCenter]);

  return (
    <ReactFlow
      ref={pane}
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodeClick={(_, node) => onSelect(Number(node.id))}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      onlyRenderVisibleElements={layout.people.length > 120}
      minZoom={0.1}
      maxZoom={2}
      fitView
      proOptions={{ hideAttribution: true }}
      aria-label={translate('tree.canvas')}
    >
      <Background color="#cfe3d6" gap={28} size={1.5} />
    </ReactFlow>
  );
}
