// Family graph helpers: indexes, derived siblings and relationship names ("Grandmother", "2nd cousin").
// Only parent→child and partner links are stored; everything here is derived from them.
// Names are produced through the i18n `t` function, so they follow the selected language.

/** Builds lookup maps from the /graph API response. */
export function buildFamilyIndex(persons, relations) {
  const byId = new Map(persons.map((p) => [p.id, p]));
  const parents = new Map();
  const children = new Map();
  const partners = new Map();
  const push = (map, key, value) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  };
  for (const r of relations) {
    if (!byId.has(r.person1_id) || !byId.has(r.person2_id)) continue;
    if (r.type === 'parent_child') {
      push(parents, r.person2_id, r.person1_id);
      push(children, r.person1_id, r.person2_id);
    } else {
      push(partners, r.person1_id, r.person2_id);
      push(partners, r.person2_id, r.person1_id);
    }
  }
  const get = (map, id) => map.get(id) || [];
  return {
    byId,
    parentsOf: (id) => get(parents, id),
    childrenOf: (id) => get(children, id),
    partnersOf: (id) => get(partners, id),
    siblingsOf: (id) => {
      const set = new Set();
      for (const parent of get(parents, id)) for (const c of get(children, parent)) if (c !== id) set.add(c);
      return [...set];
    },
  };
}

/** Map of ancestorId → generations up (the person themself at 0). */
function ancestorDistances(index, id) {
  const dist = new Map([[id, 0]]);
  const queue = [id];
  while (queue.length) {
    const current = queue.shift();
    for (const parent of index.parentsOf(current)) {
      if (!dist.has(parent)) {
        dist.set(parent, dist.get(current) + 1);
        queue.push(parent);
      }
    }
  }
  return dist;
}

/** Closest common ancestor: generations up from root (up) and down to the person (down). */
function bloodRelation(index, rootUp, personId) {
  const personUp = ancestorDistances(index, personId);
  let best = null;
  for (const [ancestor, down] of personUp) {
    if (!rootUp.has(ancestor)) continue;
    const up = rootUp.get(ancestor);
    if (!best || up + down < best.up + best.down) best = { up, down };
  }
  return best;
}

const pick = (gender, male, female, neutral) => (gender === 'male' ? male : gender === 'female' ? female : neutral);

/** Translated relationship name for a blood relative. */
function bloodLabel(t, up, down, gender, half) {
  const greats = (n) => (n <= 0 ? '' : n === 1 ? t('relationship.great1') : t('relationship.greatN', { count: n }));
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const withGreats = (key, n) => cap(t(`relationship.${key}`, { greats: greats(n) }));

  if (up === 0) {
    if (down === 1) return t(`relationship.${pick(gender, 'son', 'daughter', 'child')}`);
    return withGreats(pick(gender, 'grandson', 'granddaughter', 'grandchild'), down - 2);
  }
  if (down === 0) {
    if (up === 1) return t(`relationship.${pick(gender, 'father', 'mother', 'parent')}`);
    return withGreats(pick(gender, 'grandfather', 'grandmother', 'grandparent'), up - 2);
  }
  if (up === 1 && down === 1) {
    return t(`relationship.${half ? pick(gender, 'halfBrother', 'halfSister', 'halfSibling') : pick(gender, 'brother', 'sister', 'sibling')}`);
  }
  if (up === 1) return withGreats(pick(gender, 'nephew', 'niece', 'nibling'), down - 2);
  if (down === 1) return withGreats(pick(gender, 'uncle', 'aunt', 'auntUncle'), up - 2);

  // Cousins: degree = generations to the common ancestor minus one; "removed" = generation gap.
  const degree = Math.min(up, down) - 1;
  const removed = Math.abs(up - down);
  const ending = t(`relationship.cousinEnding.${pick(gender, 'male', 'female', 'other')}`);
  const ordinalKey = `relationship.ordinal.${degree}`;
  const ordinal = t(ordinalKey) === ordinalKey ? t('relationship.ordinal.n', { count: degree }) : t(ordinalKey);
  const base = degree === 1
    ? t('relationship.cousin1', { ending })
    : t('relationship.cousinN', { ordinal, ending });
  const removedText = removed === 0 ? '' : removed === 1 ? t('relationship.removed1')
    : removed === 2 ? t('relationship.removed2') : t('relationship.removedN', { count: removed });
  return base + removedText;
}

/**
 * Returns a function personId → translated relationship relative to rootId,
 * e.g. "Mother" / "Мати", "2nd cousin once removed". 'self' for the root, null when unrelated.
 */
export function makeRelationshipLabeller(index, rootId, t) {
  if (!rootId || !index.byId.has(rootId)) return () => null;
  const rootUp = ancestorDistances(index, rootId);
  const rootPartners = index.partnersOf(rootId);
  const rootGender = index.byId.get(rootId)?.gender;
  const cache = new Map();

  const blood = (personId) => {
    if (cache.has(personId)) return cache.get(personId);
    const rel = bloodRelation(index, rootUp, personId);
    let label = null;
    if (rel && (rel.up || rel.down)) {
      const gender = index.byId.get(personId)?.gender;
      const sharedParents = index.parentsOf(personId).filter((p) => index.parentsOf(rootId).includes(p)).length;
      const half = rel.up === 1 && rel.down === 1 && sharedParents === 1
        && (index.parentsOf(personId).length > 1 || index.parentsOf(rootId).length > 1);
      label = { ...rel, text: bloodLabel(t, rel.up, rel.down, gender, half) };
    }
    cache.set(personId, label);
    return label;
  };

  return (personId) => {
    if (personId === rootId) return 'self';
    const person = index.byId.get(personId);
    if (!person) return null;
    const g = person.gender;

    if (rootPartners.includes(personId)) return t(`relationship.${pick(g, 'husband', 'wife', 'partner')}`);

    const direct = blood(personId);
    if (direct) return direct.text;

    // Partner of a blood relative: step-parent, son-in-law, sister-in-law…
    for (const partnerId of index.partnersOf(personId)) {
      const rel = blood(partnerId);
      if (!rel) continue;
      if (rel.up === 1 && rel.down === 0) return t(`relationship.${pick(g, 'stepfather', 'stepmother', 'stepparent')}`);
      if (rel.up === 0 && rel.down === 1) return t(`relationship.${pick(g, 'sonInLaw', 'daughterInLaw', 'childInLaw')}`);
      if (rel.up === 1 && rel.down === 1) return t(`relationship.${pick(g, 'siblingSpouseM', 'siblingSpouseF', 'siblingSpouseX')}`);
      return t('relationship.spouseOf', {
        spouse: t(`relationship.${pick(g, 'husband', 'wife', 'partner')}`),
        relative: rel.text.toLowerCase(),
      });
    }

    // Blood relative of root's partner: in-laws and stepchildren.
    for (const spouse of rootPartners) {
      const spouseRel = bloodRelation(index, ancestorDistances(index, spouse), personId);
      if (!spouseRel || (!spouseRel.up && !spouseRel.down)) continue;
      const { up, down } = spouseRel;
      if (up === 1 && down === 0) {
        // Ukrainian distinguishes the wife's in-laws (свекор) from the husband's (тесть).
        const specific = rootGender === 'female' ? 'OfWife' : rootGender === 'male' ? 'OfHusband' : '';
        const key = pick(g, 'fatherInLaw', 'motherInLaw', 'parentInLaw');
        const specificKey = `relationship.${key}${specific}`;
        return specific && t(specificKey) !== specificKey ? t(specificKey) : t(`relationship.${key}`);
      }
      if (up === 0 && down === 1) return t(`relationship.${pick(g, 'stepson', 'stepdaughter', 'stepchild')}`);
      if (up === 1 && down === 1) return t(`relationship.${pick(g, 'spouseSiblingM', 'spouseSiblingF', 'spouseSiblingX')}`);
      return t('relationship.byMarriage', { relative: bloodLabel(t, up, down, g, false) });
    }
    return null;
  };
}

/**
 * Generation of every person connected to root: 0 = root's generation,
 * negative = ancestors, positive = descendants. Partners share a generation.
 */
export function computeGenerations(index, rootId) {
  const gen = new Map([[rootId, 0]]);
  const queue = [rootId];
  while (queue.length) {
    const id = queue.shift();
    const g = gen.get(id);
    const visit = (other, value) => {
      if (!gen.has(other)) {
        gen.set(other, value);
        queue.push(other);
      }
    };
    index.partnersOf(id).forEach((p) => visit(p, g));
    index.parentsOf(id).forEach((p) => visit(p, g - 1));
    index.childrenOf(id).forEach((c) => visit(c, g + 1));
  }
  return gen;
}
