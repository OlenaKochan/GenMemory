// Strict hierarchical family-tree layout, built like a genealogy chart.
//
// 1. The visible people come from selectVisiblePeople() (progressive disclosure, see below).
// 2. Each generation is one horizontal row (ancestors above the root, descendants below).
// 3. Partners are glued together into "units" that always sit side by side.
// 4. Families are composed as blocks with a left/right contour per row (a tidy-tree layout):
//    - a unit's children are packed side by side and the parents sit centred over them;
//    - from the root the chart grows upwards: each ancestor's parents sit above them, and their
//      brothers and sisters go to the outer side (a husband's family to the left, a wife's to the
//      right), so branches never have to cut through each other;
//    - blocks are pushed apart by their contours, so cards never overlap and big families get
//      the width they need.
// 5. Connector lines are orthogonal; families sharing the space between two rows get their own
//    horizontal "lane", so lines never run on top of each other.
//
// The result is plain data (positions + connector paths); React Flow only draws it.

import { computeGenerations } from './kinship.js';

export const CARD_WIDTH = 216;
export const CARD_HEIGHT = 88;
const PARTNER_GAP = 36;   // between partners' cards (the partner line)
const SIBLING_GAP = 44;   // between brothers and sisters in one row
const BRANCH_GAP = 88;    // between different families' branches
const LEVEL_GAP = 104;    // vertical space between generations (holds the connector lanes)
const ROW_HEIGHT = CARD_HEIGHT + LEVEL_GAP;

/**
 * @param index     result of buildFamilyIndex()
 * @param rootId    person in the centre (generation 0)
 * @param visible   Set of person ids to draw (from selectVisiblePeople()); always contains rootId
 */
export function layoutFamilyTree(index, rootId, visible) {
  if (!rootId || !index.byId.has(rootId) || !visible?.has(rootId)) return { people: [], connectors: [], bounds: null };

  const generationOf = computeGenerations(index, rootId);
  const levels = buildUnits(index, visible, generationOf);
  const units = [];
  const unitOf = new Map();
  for (const [row, list] of levels) {
    for (const members of list) {
      const unit = { members, row, x: 0 };
      units.push(unit);
      members.forEach((id) => unitOf.set(id, unit));
    }
  }
  composeChart(index, rootId, units, unitOf, groupFamilies(index, visible));

  const people = [];
  for (const unit of units) {
    unit.members.forEach((id, i) => {
      people.push({ id, x: unit.x + i * (CARD_WIDTH + PARTNER_GAP), y: unit.row * ROW_HEIGHT, generation: unit.row });
    });
  }
  const position = new Map(people.map((p) => [p.id, p]));
  const connectors = buildConnectors(index, visible, position, units);

  const xs = people.map((p) => p.x);
  const ys = people.map((p) => p.y);
  const bounds = {
    minX: Math.min(...xs), maxX: Math.max(...xs) + CARD_WIDTH,
    minY: Math.min(...ys), maxY: Math.max(...ys) + CARD_HEIGHT,
  };
  return { people, connectors, bounds };
}

const unitWidth = (unit) => unit.members.length * CARD_WIDTH + (unit.members.length - 1) * PARTNER_GAP;
const cardCenter = (unit, id) => unit.x + unit.members.indexOf(id) * (CARD_WIDTH + PARTNER_GAP) + CARD_WIDTH / 2;

/** Visible children grouped by their visible parents ("families"). */
function groupFamilies(index, visible) {
  const byKey = new Map();
  for (const childId of visible) {
    const parents = index.parentsOf(childId).filter((p) => visible.has(p));
    if (!parents.length) continue;
    const key = [...parents].sort((a, b) => a - b).join('-');
    if (!byKey.has(key)) byKey.set(key, { key, parents, children: [] });
    byKey.get(key).children.push(childId);
  }
  return [...byKey.values()];
}

// --- Blocks: placed units plus, for each row, the leftmost and rightmost occupied x (contour)
// and the exact occupied intervals. ------------------------------------------------------------

const newBlock = () => ({ units: new Set(), contour: new Map() });

/**
 * The x closest to `desired` where a unit of this width fits in its row without touching others,
 * looking only to the left (dir -1), only to the right (dir 1) or both ways (dir 0).
 */
function freeSpot(block, row, desired, width, dir = 0) {
  const taken = [...block.units].filter((u) => u.row === row).map((u) => [u.x, u.x + unitWidth(u)]);
  const fits = (x) => taken.every(([l, r]) => x + width + SIBLING_GAP <= l || x >= r + SIBLING_GAP);
  const options = [desired, ...taken.flatMap(([l, r]) => [r + SIBLING_GAP, l - SIBLING_GAP - width])]
    .filter((x) => dir === 0 || (dir < 0 ? x <= desired : x >= desired));
  return options.filter(fits).reduce((best, x) => (Math.abs(x - desired) < Math.abs(best - desired) ? x : best), Infinity);
}

function extend(contour, row, l, r) {
  const e = contour.get(row);
  if (!e) contour.set(row, { l, r });
  else { e.l = Math.min(e.l, l); e.r = Math.max(e.r, r); }
}
function addUnit(block, unit) {
  block.units.add(unit);
  extend(block.contour, unit.row, unit.x, unit.x + unitWidth(unit));
}
function shift(block, dx) {
  block.units.forEach((u) => { u.x += dx; });
  for (const e of block.contour.values()) { e.l += dx; e.r += dx; }
}
function merge(into, block) {
  block.units.forEach((u) => into.units.add(u));
  for (const [row, e] of block.contour) extend(into.contour, row, e.l, e.r);
}
/** Brothers and sisters sit closer than separate branches (rows below them). */
const gapFor = (row, topRow) => (row === topRow ? SIBLING_GAP : BRANCH_GAP);

/** Moves `block` to sit just right (side 1) or left (side -1) of `base`, then merges it. */
function attach(base, block, side) {
  const topRow = Math.min(...block.contour.keys());
  let dx = null;
  for (const [row, e] of block.contour) {
    const b = base.contour.get(row);
    if (!b) continue;
    const need = side > 0 ? b.r + gapFor(row, topRow) - e.l : b.l - gapFor(row, topRow) - e.r;
    dx = dx === null ? need : side > 0 ? Math.max(dx, need) : Math.min(dx, need);
  }
  if (dx === null) dx = 0; // nothing shares a row: no overlap possible
  shift(block, dx);
  merge(base, block);
}

/** Side (-1 / 1) where a block rises above the given card's row, or 0 if it does not. */
function risenSide(block, unit, member) {
  const risen = [...block.contour].filter(([row]) => row < unit.row);
  if (!risen.length) return 0;
  const mid = risen.reduce((sum, [, e]) => sum + (e.l + e.r) / 2, 0) / risen.length;
  return mid < cardCenter(unit, member) ? -1 : 1;
}

/** Mirrors a block left to right (a mirrored planar drawing stays free of crossings). */
function mirror(block) {
  let l = Infinity;
  let r = -Infinity;
  for (const e of block.contour.values()) { l = Math.min(l, e.l); r = Math.max(r, e.r); }
  for (const u of block.units) {
    u.x = l + r - (u.x + unitWidth(u));
    u.members.reverse();
  }
  for (const e of block.contour.values()) [e.l, e.r] = [l + r - e.r, l + r - e.l];
}

/**
 * Places every unit (sets unit.x).
 * Descendants hang under their parents; ancestors are added around the root's block, each
 * ancestor family on its outer side, recursively.
 */
function composeChart(index, rootId, units, unitOf, families) {
  const byBirth = (a, b) => {
    const pa = index.byId.get(a);
    const pb = index.byId.get(b);
    return (pa.birth_date || '9999').localeCompare(pb.birth_date || '9999') || a - b;
  };
  const upFamily = new Map(); // childId → family
  const downFamilies = new Map(); // unit → families
  for (const family of families) {
    family.children.sort(byBirth);
    family.children.forEach((c) => upFamily.set(c, family));
    const unit = unitOf.get(family.parents[0]);
    if (!downFamilies.has(unit)) downFamilies.set(unit, []);
    downFamilies.get(unit).push(family);
  }
  // A unit's families from left to right (by the partner the children come with).
  for (const [unit, list] of downFamilies) {
    list.sort((a, b) => Math.max(...a.parents.map((p) => unit.members.indexOf(p)))
      - Math.max(...b.parents.map((p) => unit.members.indexOf(p))));
  }
  const claimed = new Set();
  const familiesDone = new Set();

  /** A partner who brings their own visible parents into the chart. */
  const inLawOf = (unit, member) => unit.members.find((m) => m !== member && upFamily.has(m) && !familiesDone.has(upFamily.get(m)));

  /** Puts `id` at the left (side -1) or right (side 1) end of its unit. */
  const moveToSide = (unit, id, side) => {
    if (unit.members.length !== 2) return; // a person with several partners stays in the middle
    unit.members = unit.members.filter((m) => m !== id);
    if (side < 0) unit.members.unshift(id); else unit.members.push(id);
  };

  /** Children that are not placed yet, each with their unit. */
  const takeChildren = (familyList) => {
    const kids = [];
    for (const family of familyList) {
      for (const child of family.children) {
        const unit = unitOf.get(child);
        if (claimed.has(unit)) continue;
        claimed.add(unit);
        kids.push({ unit, member: child });
      }
    }
    return kids;
  };

  /** The unit with all its descendants: children packed side by side, parents centred above. */
  function descendants(unit) {
    claimed.add(unit);
    const kids = takeChildren(downFamilies.get(unit) || []);
    kids.forEach((k) => {
      k.inLaw = inLawOf(k.unit, k.member);
      k.block = descendants(k.unit);
      // Partners' families further down may rise above this child's row: such a child goes to
      // the end of the row on that side, so those families open outwards.
      k.side = risenSide(k.block, k.unit, k.member);
    });
    // Two such children cannot share one end: the second is turned to face the other way.
    const risers = kids.filter((k) => k.side);
    if (risers.length > 1 && risers.every((k) => k.side === risers[0].side)) {
      mirror(risers[1].block);
      risers[1].side = -risers[1].side;
    }
    // A child whose own partner brings a family goes to an end too, partner on the outer side.
    const withInLaws = kids.filter((k) => k.inLaw);
    withInLaws.filter((k) => !k.side).forEach((k, i) => { k.side = i === 1 ? -1 : 1; });
    withInLaws.forEach((k) => moveToSide(k.unit, k.inLaw, k.side));
    const ordered = [...kids.filter((k) => k.side < 0), ...kids.filter((k) => !k.side), ...kids.filter((k) => k.side > 0)];

    let block = null;
    for (const kid of ordered) {
      if (block) attach(block, kid.block, 1); else block = kid.block;
    }
    if (!block) {
      block = newBlock();
      unit.x = 0;
      addUnit(block, unit);
    } else {
      const centers = ordered.map((k) => cardCenter(k.unit, k.member));
      unit.x = (Math.min(...centers) + Math.max(...centers)) / 2 - unitWidth(unit) / 2;
      // Partners' families of the grandchildren may already reach this row.
      unit.x = freeSpot(block, unit.row, unit.x, unitWidth(unit));
      addUnit(block, unit);
    }
    withInLaws.forEach((k) => ancestors(k.inLaw, k.side, block));
    return block;
  }

  /**
   * Adds the family of `person` (already in `block`): brothers and sisters on the given side
   * (-1 left, 1 right, 0 both by birth order), parents centred above all of them, then the
   * parents' own families further out.
   */
  function ancestors(person, side, block) {
    const family = upFamily.get(person);
    if (!family || familiesDone.has(family)) return;
    familiesDone.add(family);
    const parentUnit = unitOf.get(family.parents[0]);
    const otherFamilies = (downFamilies.get(parentUnit) || []).filter((f) => f !== family);
    const siblings = takeChildren([family]);
    let halfSiblings = takeChildren(otherFamilies);
    // A parent with several partners stays in the middle of the unit: each half-family then goes
    // to the side where its parents stand.
    let halfInside = [];
    if (parentUnit && parentUnit.members.length > 2) {
      const place = (parents) => parents.reduce((sum, p) => sum + parentUnit.members.indexOf(p), 0) / parents.length;
      const own = place(family.parents);
      const onInner = (k) => (side < 0 ? place(upFamily.get(k.member).parents) > own : place(upFamily.get(k.member).parents) < own);
      halfInside = halfSiblings.filter(onInner);
      halfSiblings = halfSiblings.filter((k) => !onInner(k));
    }

    let left = [];
    let right = [];
    if (side < 0) { left = [...halfSiblings, ...siblings]; right = halfInside; }
    else if (side > 0) { right = [...siblings, ...halfSiblings]; left = halfInside; }
    else {
      const born = family.children.indexOf(person);
      left = [...halfInside, ...siblings.filter((k) => family.children.indexOf(k.member) < born)];
      right = [...siblings.filter((k) => family.children.indexOf(k.member) > born), ...halfSiblings];
    }
    // Brothers and sisters whose branches rise above their own row (partners' families) or who
    // bring an in-law family go outermost, turned so that part faces outwards.
    const place = (list, s) => {
      list.forEach((k) => {
        k.inLaw = inLawOf(k.unit, k.member);
        k.block = descendants(k.unit);
        const rise = risenSide(k.block, k.unit, k.member);
        if (rise && rise !== s) mirror(k.block);
        if (k.inLaw) moveToSide(k.unit, k.inLaw, s);
      });
      const special = list.filter((k) => k.inLaw || risenSide(k.block, k.unit, k.member));
      const ordered = [...list.filter((k) => !special.includes(k)), ...special]; // inner → outer
      for (const kid of ordered) attach(block, kid.block, s);
      return ordered;
    };
    const placed = [...place([...left].reverse(), -1), ...place(right, 1)];
    placed.forEach((k) => {
      if (k.inLaw) ancestors(k.inLaw, k.unit.members.indexOf(k.inLaw) === 0 ? -1 : 1, block);
    });

    if (!parentUnit || claimed.has(parentUnit)) return;
    claimed.add(parentUnit);
    // Partner order inside the parents' unit, so their lines do not cut through each other:
    //  - a parent with children from another partner stands on the side of those children
    //    (half-brothers and sisters are placed outermost; this line's own parent stands inside);
    //  - otherwise the parent with the bigger family of their own goes to the outer side.
    const halfParent = otherFamilies.find((f) => f.parents.length === 1)?.parents[0];
    if (family.parents.length > 1 && halfParent !== undefined) {
      moveToSide(parentUnit, halfParent, side < 0 ? -1 : 1);
    } else if (family.parents.length === 1) {
      moveToSide(parentUnit, family.parents[0], side === 0 ? -1 : -side);
    } else if (side !== 0 && parentUnit.members.length === 2) {
      const weight = (m) => {
        const f = upFamily.get(m);
        if (!f || familiesDone.has(f)) return 0;
        return f.children.length + (f.parents.some((p) => upFamily.has(p)) ? 2 : 0);
      };
      const inner = parentUnit.members[side < 0 ? 1 : 0];
      const outer = parentUnit.members[side < 0 ? 0 : 1];
      if (weight(inner) > weight(outer)) moveToSide(parentUnit, inner, side);
    }
    const centers = [...family.children, ...otherFamilies.flatMap((f) => f.children)]
      .map((c) => unitOf.get(c))
      .filter((u, i, all) => block.units.has(u) && all.indexOf(u) === i)
      .flatMap((u) => u.members.filter((m) => upFamily.get(m)?.parents.some((p) => parentUnit.members.includes(p))).map((m) => cardCenter(u, m)));
    if (!centers.length) centers.push(cardCenter(unitOf.get(person), person));
    const width = unitWidth(parentUnit);
    parentUnit.x = (Math.min(...centers) + Math.max(...centers)) / 2 - width / 2;
    // Keep clear of what already stands in that row: the nearest free place.
    // Look for room on the side of the partner this family belongs to, so the order is kept.
    const personUnit = unitOf.get(person);
    const at = personUnit.members.indexOf(person);
    const dir = personUnit.members.length < 2 ? 0 : at === 0 ? -1 : at === personUnit.members.length - 1 ? 1 : 0;
    parentUnit.x = freeSpot(block, parentUnit.row, parentUnit.x, width, dir);
    addUnit(block, parentUnit);

    // The parents' own families: the outer partner further out, the inner one towards the middle.
    const members = parentUnit.members;
    // Left to right, so each family finds room next to the one before it.
    const order = side < 0
      ? [[members[0], -1], ...members.slice(1).map((m) => [m, 1])]
      : side > 0
        ? [...members.slice(0, -1).map((m) => [m, -1]), [members.at(-1), 1]]
        : members.map((m, i) => [m, i < members.length / 2 ? -1 : 1]);
    for (const [member, s] of order) ancestors(member, s, block);
  }

  const rootUnit = unitOf.get(rootId);
  const chart = descendants(rootUnit);
  // The root: brothers and sisters on both sides by birth; with a partner, each family goes outwards.
  if (rootUnit.members.length === 1) ancestors(rootId, 0, chart);
  else rootUnit.members.forEach((m, i) => ancestors(m, i < rootUnit.members.length / 2 ? -1 : 1, chart));

  // Anyone not reached yet (e.g. in-laws of relatives opened elsewhere): attach outwards.
  const rootX = cardCenter(rootUnit, rootId);
  for (let guard = 0; guard < units.length; guard++) {
    let progress = false;
    for (const unit of [...chart.units]) {
      for (const m of unit.members) {
        if (!upFamily.has(m) || familiesDone.has(upFamily.get(m))) continue;
        const i = unit.members.indexOf(m);
        const side = unit.members.length > 1 ? (i === 0 ? -1 : 1) : (cardCenter(unit, m) < rootX ? -1 : 1);
        ancestors(m, side, chart);
        progress = true;
      }
    }
    if (!progress) break;
  }
  for (const unit of units) {
    if (!claimed.has(unit)) attach(chart, descendants(unit), 1);
  }
}

// ---------------------------------------------------------------------------------------------
// Progressive disclosure: which people are on the canvas (shared by the tree and the fan chart).
//
// The tree opens compact (the "core"): the root with partners, siblings and descendants, direct
// ancestors up to the generation limit, aunts/uncles and cousins.
// Everything else is revealed in "branches" the user opens with "+" on a card:
//   up     — the person's ancestors (generation limit) and the whole family of their parents
//            (brothers, sisters and all their descendants);
//   down   — all descendants of the person, so an ancestor's children never need opening one by one;
//   reveal — the shortest line from the root to a person found by search or just added.
// Partners always come together with the person. A branch is only a view: no data changes.
// ---------------------------------------------------------------------------------------------

/** A branch this big is "large": opening another large one folds it away. */
export const LARGE_BRANCH = 20;
/** Above this many people on the canvas, the oldest branches fold away to make room. */
export const VISIBLE_BUDGET = 90;

export const EMPTY_VIEW = { branches: [], hidden: [] };

const sameBranch = (a, b) => a.id === b.id && a.dir === b.dir;

const withPartners = (index, set, id) => {
  set.add(id);
  index.partnersOf(id).forEach((p) => set.add(p));
};

/** Adds the descendants of id (with partners) down to `depth` generations. */
function addDescendants(index, set, id, depth) {
  let frontier = [id];
  const seen = new Set([id]);
  for (let d = 0; d < depth && frontier.length; d++) {
    const next = [];
    for (const parent of frontier) {
      for (const child of index.childrenOf(parent)) {
        if (seen.has(child)) continue;
        seen.add(child);
        withPartners(index, set, child);
        next.push(child);
      }
    }
    frontier = next;
  }
}

/** Adds the direct ancestors of id (with partners) up to `depth` generations; returns them by level. */
function addAncestors(index, set, id, depth) {
  const levels = [];
  let frontier = [id];
  const seen = new Set([id]);
  for (let d = 0; d < depth && frontier.length; d++) {
    const next = [];
    for (const child of frontier) {
      for (const parent of index.parentsOf(child)) {
        if (seen.has(parent)) continue;
        seen.add(parent);
        withPartners(index, set, parent);
        next.push(parent);
      }
    }
    levels.push(next);
    frontier = next;
  }
  return levels;
}

/** The compact first view around the root. */
function corePeople(index, rootId, generations) {
  const set = new Set();
  withPartners(index, set, rootId);
  addDescendants(index, set, rootId, generations);
  const [parents = [], grandparents = []] = addAncestors(index, set, rootId, generations);
  parents.forEach((p) => addDescendants(index, set, p, 2));      // brothers, sisters, nephews
  grandparents.forEach((g) => addDescendants(index, set, g, 2)); // aunts, uncles, cousins
  return set;
}

/** Shortest line of relatives from the root to target (empty when they are not connected). */
function pathFromRoot(index, rootId, target) {
  const previous = new Map([[rootId, null]]);
  const queue = [rootId];
  while (queue.length && !previous.has(target)) {
    const id = queue.shift();
    for (const next of [...index.parentsOf(id), ...index.childrenOf(id), ...index.partnersOf(id)]) {
      if (previous.has(next)) continue;
      previous.set(next, id);
      queue.push(next);
    }
  }
  if (!previous.has(target)) return [];
  const path = [];
  for (let id = target; id != null; id = previous.get(id)) path.push(id);
  return path;
}

/** People a single branch brings onto the canvas. */
export function branchPeople(index, rootId, branch, generations) {
  const set = new Set();
  if (!index.byId.has(branch.id)) return set;
  withPartners(index, set, branch.id);
  if (branch.dir === 'up') {
    addAncestors(index, set, branch.id, generations);
    index.parentsOf(branch.id).forEach((p) => addDescendants(index, set, p, Infinity));
  } else if (branch.dir === 'down') {
    addDescendants(index, set, branch.id, Infinity);
  } else {
    pathFromRoot(index, rootId, branch.id).forEach((id) => withPartners(index, set, id));
    index.parentsOf(branch.id).forEach((p) => set.add(p));
    index.childrenOf(branch.id).forEach((c) => set.add(c));
  }
  return set;
}

/**
 * Resolves the view into the set of people on the canvas.
 * Branches apply in the order they were opened; a branch whose card is not on the canvas is
 * dropped, so closing a branch also closes the branches opened inside it.
 * `hidden` entries ({ id, dir }) are relatives folded with "–" on a card.
 * Only people linked to the root through shown links stay, so nothing floats on its own.
 * Returns { visible, branches } — the live branches with their size (people beyond the core).
 */
export function selectVisiblePeople(index, rootId, generations, view = EMPTY_VIEW) {
  if (!rootId || !index.byId.has(rootId)) return { visible: new Set(), branches: [] };
  const core = corePeople(index, rootId, generations);
  const candidate = new Set(core);
  const branches = [];
  for (const branch of view.branches) {
    // A branch hangs on a card that is already shown; a reveal starts from the root itself.
    if (branch.dir !== "reveal" && !candidate.has(branch.id)) continue;
    let size = 0;
    for (const id of branchPeople(index, rootId, branch, generations)) {
      if (!core.has(id)) size++;
      candidate.add(id);
    }
    branches.push({ ...branch, size });
  }

  const hideUp = new Set(view.hidden.filter((h) => h.dir === 'up').map((h) => h.id));
  const hideDown = new Set(view.hidden.filter((h) => h.dir === 'down').map((h) => h.id));
  const visible = new Set([rootId]);
  const queue = [rootId];
  const add = (id) => {
    if (visible.has(id) || !candidate.has(id)) return;
    visible.add(id);
    queue.push(id);
  };
  while (queue.length) {
    const id = queue.shift();
    index.partnersOf(id).forEach(add);
    if (!hideUp.has(id)) index.parentsOf(id).forEach(add);
    // A child folded by either parent stays hidden (unless it is on the line up from the root).
    index.childrenOf(id).filter((c) => !index.parentsOf(c).some((p) => hideDown.has(p))).forEach(add);
  }
  return { visible, branches: branches.filter((b) => visible.has(b.id)) };
}

/** Keeps only the branches that are still on the canvas. */
const keyOf = (b) => `${b.dir}:${b.id}`;

/** Keeps only the branches that are still on the canvas (and the folds they made). */
function prune(view, liveBranches) {
  const live = new Set(liveBranches.map(keyOf));
  return {
    branches: view.branches.filter((b) => live.has(keyOf(b))),
    hidden: view.hidden.filter((h) => !h.by || live.has(h.by)),
  };
}

/** The view without branch b and without the folds it made to fit in. */
const withoutBranch = (view, b) => ({
  branches: view.branches.filter((o) => !sameBranch(o, b)),
  hidden: view.hidden.filter((h) => h.by !== keyOf(b)),
});

/**
 * "+" on a card (or a reveal): opens the branch and keeps the canvas readable.
 *  - Opening a large branch folds the other large branches away.
 *  - Small branches stay open together while the canvas is under VISIBLE_BUDGET people.
 *  - Branches the new one hangs on (its card would disappear) are never folded.
 *  - If the new branch cannot be drawn without crossing lines (e.g. a grandmother's family has
 *    to open where the other grandparents stand), what is in its way is folded: another branch,
 *    or those ancestors (they keep a "+" and come back with one click).
 */
export function openBranch(index, rootId, generations, view, branch) {
  const resolve = (v) => selectVisiblePeople(index, rootId, generations, v);
  let next = {
    hidden: view.hidden.filter((h) => !(h.id === branch.id && h.dir === branch.dir)),
    branches: [...view.branches.filter((b) => !sameBranch(b, branch)), branch],
  };
  let state = resolve(next);
  // A reveal must reach its person: drop the folds that are in the way.
  if (branch.dir === 'reveal' && !state.visible.has(branch.id)) {
    next = { ...next, hidden: [] };
    state = resolve(next);
  }
  const opened = state.branches.find((b) => sameBranch(b, branch));
  if (!opened) return prune(next, state.branches);

  const fold = (b) => {
    const without = withoutBranch(next, b);
    const result = resolve(without);
    if (!result.visible.has(branch.id)) return; // the new branch hangs on this one
    next = without;
    state = result;
  };

  if (opened.size >= LARGE_BRANCH) {
    state.branches.filter((b) => b.size >= LARGE_BRANCH && !sameBranch(b, branch)).forEach(fold);
  }
  // Still too crowded: fold the oldest branches first.
  for (const b of [...next.branches]) {
    if (state.visible.size <= VISIBLE_BUDGET) break;
    if (!sameBranch(b, branch)) fold(b);
  }

  // Lines must stay readable: fold what makes them cross, one step at a time, choosing the step
  // that removes most problems and keeps most people. The new branch itself always stays.
  const required = [...branchPeople(index, rootId, branch, 1)].filter((id) => state.visible.has(id));
  const check = (v) => {
    const s = resolve(v);
    return { s, problems: layoutProblems(layoutFamilyTree(index, rootId, s.visible)) };
  };
  let current = check(next);
  for (let step = 0; step < 6 && current.problems.count > 0; step++) {
    const candidates = next.branches.filter((b) => !sameBranch(b, branch)).map((b) => withoutBranch(next, b));
    // Fold the ancestors of a person in a crossing family, or (below the root) that family's children.
    const fold = (id, dir) => candidates.push({ ...next, hidden: [...next.hidden, { id, dir, by: keyOf(branch) }] });
    const parentsInTrouble = new Set();
    for (const id of current.s.visible) {
      const parents = index.parentsOf(id).filter((p) => current.s.visible.has(p));
      if (parents.length && current.problems.families.has([...parents].sort((a, b) => a - b).join('-'))) {
        fold(id, 'up');
        parents.forEach((p) => parentsInTrouble.add(p));
      }
    }
    parentsInTrouble.forEach((p) => fold(p, 'down'));
    let best = null;
    for (const candidate of candidates) {
      const result = check(candidate);
      if (!result.s.branches.some((b) => sameBranch(b, branch)) || !required.every((id) => result.s.visible.has(id))) continue;
      if (!best || result.problems.count < best.result.problems.count
        || (result.problems.count === best.result.problems.count && result.s.visible.size > best.result.s.visible.size)) {
        best = { candidate, result };
      }
    }
    if (!best || best.result.problems.count >= current.problems.count) break;
    next = best.candidate;
    current = best.result;
  }
  return prune(next, current.s.branches);
}

/** "–" on a card: closes the branch opened there, or folds those relatives away. */
export function closeBranch(index, rootId, generations, view, id, dir) {
  let next = withoutBranch(view, { id, dir });
  const { visible } = selectVisiblePeople(index, rootId, generations, next);
  const related = dir === 'up' ? index.parentsOf(id) : index.childrenOf(id);
  if (related.some((r) => visible.has(r))) next = { ...next, hidden: [...next.hidden, { id, dir }] };
  return prune(next, selectVisiblePeople(index, rootId, generations, next).branches);
}

/** How many people "+" on this card would add (shown on the button). */
export function hiddenCount(index, rootId, generations, visible, id, dir) {
  let count = 0;
  for (const p of branchPeople(index, rootId, { id, dir }, generations)) if (!visible.has(p)) count++;
  return count;
}

/** Groups people of the same generation who are partners into ordered units. */
function buildUnits(index, visible, generationOf) {
  const levels = new Map();
  const assigned = new Set();
  // Deterministic order: by birth date, then id.
  const sorted = [...visible].sort((a, b) => {
    const pa = index.byId.get(a);
    const pb = index.byId.get(b);
    return (pa.birth_date || '9999').localeCompare(pb.birth_date || '9999') || a - b;
  });

  for (const start of sorted) {
    if (assigned.has(start)) continue;
    const level = generationOf.get(start);
    const samePartners = (id) =>
      index.partnersOf(id).filter((p) => visible.has(p) && generationOf.get(p) === level);

    // Collect the partner component.
    const component = [];
    const stack = [start];
    assigned.add(start);
    while (stack.length) {
      const id = stack.pop();
      component.push(id);
      for (const p of samePartners(id)) {
        if (!assigned.has(p)) {
          assigned.add(p);
          stack.push(p);
        }
      }
    }
    if (!levels.has(level)) levels.set(level, []);
    levels.get(level).push(orderPartners(index, component, samePartners));
  }
  return levels;
}

/**
 * Orders a partner group: a simple couple puts the man on the left (a convention, not a rule);
 * a person with several partners sits in the middle with partners on both sides.
 */
function orderPartners(index, component, samePartners) {
  if (component.length === 1) return component;
  if (component.length === 2) {
    const [a, b] = component;
    const ga = index.byId.get(a).gender;
    return ga === 'female' && index.byId.get(b).gender !== 'female' ? [b, a] : [a, b];
  }
  // Hub = person with most partners; alternate the rest left and right of them.
  const hub = component.reduce((best, id) => (samePartners(id).length > samePartners(best).length ? id : best));
  const others = component.filter((id) => id !== hub);
  const left = others.filter((_, i) => i % 2 === 1).reverse();
  const right = others.filter((_, i) => i % 2 === 0);
  return [...left, hub, ...right];
}

/**
 * Connector lines as SVG path strings:
 *  - partner: horizontal line between partners at card mid-height
 *  - family:  from the middle of the parents' partner line (or a single parent's card) down to
 *             the family's lane between the rows, across, and down to each child (orthogonal).
 * Families that share the space between two rows get separate lanes, ordered so that no
 * family's vertical line has to cross another family's horizontal one.
 */
function buildConnectors(index, visible, position, units) {
  const connectors = [];
  const mid = (id) => position.get(id).x + CARD_WIDTH / 2;

  for (const unit of units) {
    for (let i = 0; i < unit.members.length - 1; i++) {
      const a = position.get(unit.members[i]);
      const b = position.get(unit.members[i + 1]);
      const y = a.y + CARD_HEIGHT / 2;
      connectors.push({
        id: `partner-${unit.members[i]}-${unit.members[i + 1]}`,
        kind: 'partner',
        source: unit.members[i],
        target: unit.members[i + 1],
        path: `M ${a.x + CARD_WIDTH} ${y} H ${b.x}`,
      });
    }
  }

  // Families grouped by the gap between rows that their horizontal lines use.
  const gaps = new Map();
  for (const family of groupFamilies(index, visible)) {
    const ps = family.parents.map((p) => position.get(p));
    const adjacentCouple = ps.length === 2 && ps[0].y === ps[1].y
      && Math.abs(ps[0].x - ps[1].x) === CARD_WIDTH + PARTNER_GAP;
    const dropX = adjacentCouple ? (mid(family.parents[0]) + mid(family.parents[1])) / 2 : mid(family.parents[0]);
    const startY = adjacentCouple ? ps[0].y + CARD_HEIGHT / 2 : ps[0].y + CARD_HEIGHT;
    const top = Math.max(...ps.map((p) => p.y)) + CARD_HEIGHT;
    const childXs = family.children.map(mid);
    const entry = {
      family, dropX, startY, childXs,
      left: Math.min(dropX, ...childXs), right: Math.max(dropX, ...childXs),
      bottom: Math.min(...family.children.map((c) => position.get(c).y)),
    };
    if (!gaps.has(top)) gaps.set(top, []);
    gaps.get(top).push(entry);
  }

  for (const [top, entries] of gaps) {
    assignLanes(entries);
    const lanes = Math.max(...entries.map((e) => e.lane)) + 1;
    for (const e of entries) {
      const busY = Math.round(top + ((e.bottom - top) * (e.lane + 1)) / (lanes + 1));
      for (const childId of e.family.children) {
        connectors.push({
          id: `family-${e.family.key}-${childId}`,
          kind: 'family',
          family: e.family.key,
          source: e.family.parents[0],
          target: childId,
          path: `M ${e.dropX} ${e.startY} V ${busY} H ${mid(childId)} V ${position.get(childId).y}`,
        });
      }
    }
  }
  return connectors;
}

/**
 * Lanes inside one gap (0 = highest). A family whose drop line falls inside another family's
 * span must run above it; a family with a child line inside another's span must run below it.
 * Families whose spans overlap never share a lane.
 */
function assignLanes(entries) {
  const inside = (x, e) => x > e.left + 0.5 && x < e.right - 0.5;
  const above = new Map(entries.map((e) => [e, new Set()])); // e → families that must be above e
  for (const a of entries) {
    for (const b of entries) {
      if (a === b) continue;
      if (inside(a.dropX, b)) above.get(b).add(a);
      if (a.childXs.some((x) => inside(x, b))) above.get(a).add(b);
    }
  }
  const done = [];
  const pending = [...entries].sort((a, b) => a.left - b.left);
  while (pending.length) {
    let i = pending.findIndex((e) => [...above.get(e)].every((p) => done.includes(p)));
    if (i < 0) i = 0; // conflicting demands: these lines cannot avoid each other
    const [e] = pending.splice(i, 1);
    let lane = Math.max(-1, ...[...above.get(e)].filter((p) => done.includes(p)).map((p) => p.lane)) + 1;
    const overlaps = (o) => o.left < e.right + 12 && e.left < o.right + 12;
    while (done.some((o) => o.lane === lane && overlaps(o))) lane++;
    e.lane = lane;
    done.push(e);
  }
}

/**
 * Readability problems of a layout: crossing lines, lines running on top of each other and
 * lines through cards. Returns { count, families } (families involved, by key).
 */
export function layoutProblems(layout) {
  const segments = [];
  for (const c of layout.connectors) {
    const t = c.path.split(' ');
    let x = 0;
    let y = 0;
    for (let i = 0; i < t.length;) {
      const cmd = t[i++];
      if (cmd === 'M') { x = Number(t[i++]); y = Number(t[i++]); continue; }
      const v = Number(t[i++]);
      if (cmd === 'H' && v !== x) segments.push({ c, h: true, a: Math.min(x, v), b: Math.max(x, v), at: y });
      if (cmd === 'V' && v !== y) segments.push({ c, h: false, a: Math.min(y, v), b: Math.max(y, v), at: x });
      if (cmd === 'H') x = v; else y = v;
    }
  }
  const group = (c) => c.family ?? c.id;
  const families = new Set();
  let count = 0;
  const flag = (...cs) => { count++; cs.forEach((c) => c.family && families.add(c.family)); };
  const e = 0.5;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    for (let j = i + 1; j < segments.length; j++) {
      const q = segments[j];
      if (group(s.c) === group(q.c)) continue;
      if (s.h !== q.h) {
        const [hs, vs] = s.h ? [s, q] : [q, s];
        if (vs.at > hs.a + e && vs.at < hs.b - e && hs.at > vs.a + e && hs.at < vs.b - e) flag(s.c, q.c);
      } else if (Math.abs(s.at - q.at) < e && Math.min(s.b, q.b) - Math.max(s.a, q.a) > e) flag(s.c, q.c);
    }
    for (const p of layout.people) {
      const hit = s.h
        ? s.at > p.y + 2 && s.at < p.y + CARD_HEIGHT - 2 && s.b > p.x + 2 && s.a < p.x + CARD_WIDTH - 2
        : s.at > p.x + 2 && s.at < p.x + CARD_WIDTH - 2 && s.b > p.y + 2 && s.a < p.y + CARD_HEIGHT - 2;
      if (hit) flag(s.c);
    }
  }
  return { count, families };
}
