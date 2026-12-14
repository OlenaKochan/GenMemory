import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { translate } from '../../i18n/index.jsx';
import { fullName, initials, lifeSpan } from '../../lib/format.js';

// Fan chart geometry: the root in the centre, each ring one generation of ancestors.
// Ring g has 2^g slots; slot k's parents are slots 2k (father side) and 2k+1 (mother side).

export const FAN_START = -210; // degrees, 0 = pointing right, clockwise (SVG coordinates)
export const FAN_END = 30;     // a 240° fan opening upwards
export const CENTER_RADIUS = 90;
export const RING_WIDTH = 110;

/** Picks [father, mother] from a parent list (unknown gender keeps the stored order). */
function orderedParents(index, id) {
  const parents = index.parentsOf(id);
  const father = parents.find((p) => index.byId.get(p)?.gender === 'male');
  const mother = parents.find((p) => index.byId.get(p)?.gender === 'female');
  const rest = parents.filter((p) => p !== father && p !== mother);
  return [father ?? rest.shift() ?? null, mother ?? rest.shift() ?? null];
}

/** The fan never grows past this many rings (segments get too thin to read). */
export const FAN_MAX_RINGS = 9;

/**
 * Returns rings[g] = array of 2^g personIds or null. Only ancestors that are opened on the
 * canvas (`visible`, shared with the standard tree) are drawn, so both views show the same branches.
 */
export function buildFanRings(index, rootId, visible) {
  const rings = [[rootId]];
  for (let g = 1; g <= FAN_MAX_RINGS; g++) {
    const previous = rings[g - 1];
    const ring = [];
    for (const id of previous) {
      if (id == null) ring.push(null, null);
      else ring.push(...orderedParents(index, id).map((p) => (p != null && visible.has(p) ? p : null)));
    }
    if (ring.every((id) => id == null)) break;
    rings.push(ring);
  }
  return rings;
}

const toRad = (deg) => (deg * Math.PI) / 180;
const point = (r, deg) => [r * Math.cos(toRad(deg)), r * Math.sin(toRad(deg))];

/** SVG path for a ring segment between two radii and two angles. */
export function arcPath(r1, r2, a1, a2) {
  const large = a2 - a1 > 180 ? 1 : 0;
  const [x1, y1] = point(r2, a1);
  const [x2, y2] = point(r2, a2);
  const [x3, y3] = point(r1, a2);
  const [x4, y4] = point(r1, a1);
  return `M ${x1} ${y1} A ${r2} ${r2} 0 ${large} 1 ${x2} ${y2} L ${x3} ${y3} A ${r1} ${r1} 0 ${large} 0 ${x4} ${y4} Z`;
}

/** Segment geometry for slot k of ring g. */
export function segment(g, k) {
  const count = 2 ** g;
  const span = (FAN_END - FAN_START) / count;
  const a1 = FAN_START + k * span;
  const a2 = a1 + span;
  const r1 = CENTER_RADIUS + (g - 1) * RING_WIDTH;
  const r2 = r1 + RING_WIDTH;
  const midAngle = (a1 + a2) / 2;
  const midRadius = (r1 + r2) / 2;
  const [cx, cy] = point(midRadius, midAngle);
  // Inner rings: text follows the arc (tangential). Outer narrow rings: text is radial.
  const arcLength = toRad(span) * midRadius;
  const radial = arcLength < 90;
  let rotation = radial ? midAngle : midAngle + 90;
  // Keep text upright
  const norm = ((rotation % 360) + 360) % 360;
  if (norm > 90 && norm < 270) rotation += 180;
  const [ox, oy] = point(r2, midAngle); // middle of the outer edge: where the "+" sits
  return { path: arcPath(r1, r2, a1, a2), cx, cy, ox, oy, rotation, radial, arcLength, ringWidth: RING_WIDTH };
}

export const fanRadius = (generations) => CENTER_RADIUS + generations * RING_WIDTH;

// One hue per branch quadrant, lighter towards the outside — like a family "sunrise".
const BRANCH_COLORS = ['#7cb993', '#84d8b4', '#e2b77a', '#e59aa6'];

function segmentColor(g, k) {
  const quarter = Math.floor((k / 2 ** g) * 4);
  return BRANCH_COLORS[Math.min(quarter, 3)];
}

/** "+" on the outer edge of a segment (or above the centre) whose parents are still hidden. */
function ExpandButton({ x, y, count, name, onExpand }) {
  const label = `${translate('tree.showParents', { name })} (${translate('tree.hiddenPeople', { count })})`;
  const text = count > 99 ? '99+' : String(count);
  const width = 22 + text.length * 7;
  return (
    <g
      transform={`translate(${x} ${y})`}
      className="cursor-pointer"
      role="button"
      tabIndex={0}
      aria-label={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); onExpand(); }}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onExpand()}
    >
      <title>{label}</title>
      <rect x={-width / 2} y="-10" width={width} height="20" rx="10" fill="#ffffff" stroke="#1f5036" strokeOpacity="0.25" className="transition hover:fill-[#e6f4ec]" />
      <text x={-width / 2 + 11} y="4" textAnchor="middle" className="pointer-events-none fill-forest-800" style={{ fontSize: 14, fontWeight: 700 }}>+</text>
      <text x={-width / 2 + 18} y="4" className="pointer-events-none fill-forest-800" style={{ fontSize: 11, fontWeight: 600 }}>{text}</text>
    </g>
  );
}

const FanSegment = memo(function FanSegment({ g, k, person, selected, highlighted, showDates, onSelect }) {
  const s = segment(g, k);
  const name = person ? fullName(person) : '';
  const fontSize = g <= 2 ? 13 : g <= 4 ? 11 : 9;
  const maxChars = Math.max(4, Math.floor((s.radial ? s.ringWidth - 12 : s.arcLength - 10) / (fontSize * 0.58)));
  const clip = (text) => (text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text);
  const label = `${name}${person && lifeSpan(person) ? `, ${lifeSpan(person)}` : ''}`;

  return (
    <g
      className={person ? 'cursor-pointer' : ''}
      onClick={person ? () => onSelect(person.id) : undefined}
      onKeyDown={person ? (e) => (e.key === 'Enter' || e.key === ' ') && onSelect(person.id) : undefined}
      tabIndex={person ? 0 : -1}
      role={person ? 'button' : undefined}
      aria-label={person ? label : undefined}
    >
      <path
        d={s.path}
        fill={person ? segmentColor(g, k) : '#f2ede2'}
        fillOpacity={person ? 0.35 + 0.5 / g : 0.5}
        stroke={selected ? '#1f5036' : highlighted ? '#f59e0b' : '#ffffff'}
        strokeWidth={selected || highlighted ? 3 : 1.5}
        className="transition-[fill-opacity] duration-150 hover:fill-opacity-90"
      />
      {person && (
        <text
          transform={`translate(${s.cx} ${s.cy}) rotate(${s.rotation})`}
          textAnchor="middle"
          className="pointer-events-none select-none fill-forest-950"
          style={{ fontSize }}
        >
          <tspan x="0" dy={showDates ? '-0.2em' : '0.35em'} fontWeight="600">{clip(name)}</tspan>
          {showDates && <tspan x="0" dy="1.25em" fillOpacity="0.7">{clip(lifeSpan(person))}</tspan>}
        </text>
      )}
    </g>
  );
});

/**
 * Fan chart of ancestors. Supports wheel zoom and drag panning; the parent component
 * gets zoomIn/zoomOut/fit/center through the ref so the shared toolbar can drive it.
 */
export const FanChart = forwardRef(function FanChart({ index, rootId, rings, visible, settings, selectedId, highlightId, onSelect, onExpand, hiddenCountOf }, ref) {
  const containerRef = useRef(null);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const drag = useRef(null);
  const depth = rings.length - 1;
  const radius = fanRadius(Math.max(depth, 1));
  const root = index.byId.get(rootId);

  // People on the fan whose father or mother is not opened yet.
  const expandable = useMemo(() => {
    const result = [];
    rings.forEach((ring, g) => ring.forEach((id, k) => {
      if (id == null || !orderedParents(index, id).some((p) => p != null && !visible.has(p))) return;
      const count = hiddenCountOf(id);
      if (!count) return;
      const { ox, oy } = g === 0 ? { ox: 0, oy: -CENTER_RADIUS } : segment(g, k);
      result.push({ id, x: ox, y: oy, count });
    }));
    return result;
  }, [rings, visible, index, hiddenCountOf]);

  // Track the container size so the fan stays centred when the window resizes.
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const fit = useCallback(() => {
    const { width, height } = size;
    if (!width) return;
    // The fan spans 2r wide and about 1.5r tall (240° opening upwards).
    const scale = Math.min(width / (radius * 2 + 40), height / (radius * 1.55 + 40), 1.4);
    setView({ scale, x: 0, y: radius * 0.22 * scale });
  }, [radius, size]);

  useEffect(() => { fit(); }, [fit]);

  useImperativeHandle(ref, () => ({
    zoomIn: () => setView((v) => ({ ...v, scale: Math.min(v.scale * 1.25, 4) })),
    zoomOut: () => setView((v) => ({ ...v, scale: Math.max(v.scale / 1.25, 0.15) })),
    fit,
    center: () => setView((v) => ({ ...v, x: 0, y: radius * 0.22 * v.scale })),
  }), [fit, radius]);

  const onWheel = (e) => {
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    setView((v) => ({ ...v, scale: Math.min(Math.max(v.scale * factor, 0.15), 4) }));
  };
  const onPointerDown = (e) => {
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
  };
  const onPointerMove = (e) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    const dy = e.clientY - drag.current.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.current.moved = true;
    drag.current.x = e.clientX;
    drag.current.y = e.clientY;
    setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  };
  const endDrag = () => { drag.current = null; };

  if (!root) return null;

  return (
    <div
      ref={containerRef}
      className="relative size-full cursor-grab touch-none overflow-hidden active:cursor-grabbing"
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerLeave={endDrag}
    >
      <svg className="size-full" role="img" aria-label={translate('tree.fanLabel', { name: fullName(root) })}>
        <g transform={`translate(${size.width / 2 + view.x} ${size.height / 2 + view.y}) scale(${view.scale})`}>
          {rings.slice(1).map((ring, gi) => ring.map((id, k) => (
            <FanSegment
              // eslint-disable-next-line react/no-array-index-key
              key={`${gi + 1}-${k}`}
              g={gi + 1}
              k={k}
              person={id ? index.byId.get(id) : null}
              selected={id && id === selectedId}
              highlighted={id && id === highlightId}
              showDates={settings.showDates}
              onSelect={onSelect}
            />
          )))}
          {/* "+" where an ancestor's parents are still hidden: opens that branch (same as in the tree view) */}
          {expandable.map(({ id, x, y, count }) => (
            <ExpandButton key={id} x={x} y={y} count={count} name={index.byId.get(id)?.first_name} onExpand={() => onExpand(id)} />
          ))}
          {/* Root in the centre */}
          <g className="cursor-pointer" onClick={() => onSelect(rootId)} role="button" tabIndex={0} aria-label={fullName(root)}
            onKeyDown={(e) => e.key === 'Enter' && onSelect(rootId)}>
            <circle r={CENTER_RADIUS - 4} fill="#ffffff" stroke={selectedId === rootId ? '#1f5036' : '#acd5bb'} strokeWidth="3" />
            {settings.showPhotos && root.avatar_url ? (
              <>
                <clipPath id="fan-root-clip"><circle r="30" cy="-18" /></clipPath>
                <image href={root.avatar_url} x="-30" y="-48" width="60" height="60" clipPath="url(#fan-root-clip)" preserveAspectRatio="xMidYMid slice" />
              </>
            ) : (
              <>
                <circle r="30" cy="-18" fill="#1f5036" />
                <text y="-12" textAnchor="middle" className="fill-white" style={{ fontSize: 18, fontWeight: 600 }}>{initials(root)}</text>
              </>
            )}
            <text y="32" textAnchor="middle" className="fill-forest-950" style={{ fontSize: 13, fontWeight: 600 }}>{fullName(root)}</text>
            {settings.showDates && <text y="50" textAnchor="middle" className="fill-forest-900" fillOpacity="0.6" style={{ fontSize: 11 }}>{lifeSpan(root)}</text>}
          </g>
        </g>
      </svg>
      {depth === 0 && (
        <p className="muted pointer-events-none absolute inset-x-0 bottom-6 text-center text-sm">{translate('tree.fanEmpty')}</p>
      )}
    </div>
  );
});
