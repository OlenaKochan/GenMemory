// Family relationship rules. The database only stores two kinds of links:
//   parent_child (person1 = parent, person2 = child) and partner (person1 < person2).
// Everything else (siblings, grandparents, cousins…) is derived from these.
// All functions take a `db` (pool or transaction client) so they can run inside a transaction.
import { badRequest, conflict } from '../utils.js';
import { assertPersonsInTree } from './access.js';

export async function parentsOf(db, personId) {
  const { rows } = await db.query(
    `SELECT person1_id AS id FROM relations WHERE type = 'parent_child' AND person2_id = $1`,
    [personId],
  );
  return rows.map((r) => r.id);
}

export async function partnersOf(db, personId) {
  const { rows } = await db.query(
    `SELECT CASE WHEN person1_id = $1 THEN person2_id ELSE person1_id END AS id
       FROM relations WHERE type = 'partner' AND (person1_id = $1 OR person2_id = $1)`,
    [personId],
  );
  return rows.map((r) => r.id);
}

/** True if `ancestorId` is a parent, grandparent, … of `personId`. */
export async function isAncestor(db, ancestorId, personId) {
  const { rows } = await db.query(
    `WITH RECURSIVE up(id) AS (
       SELECT person1_id FROM relations WHERE type = 'parent_child' AND person2_id = $2
       UNION
       SELECT r.person1_id FROM relations r JOIN up ON r.person2_id = up.id
        WHERE r.type = 'parent_child'
     )
     SELECT EXISTS (SELECT 1 FROM up WHERE id = $1) AS found`,
    [ancestorId, personId],
  );
  return rows[0].found;
}

async function relationExists(db, p1, p2, type) {
  const { rowCount } = await db.query(
    'SELECT 1 FROM relations WHERE person1_id = $1 AND person2_id = $2 AND type = $3',
    [p1, p2, type],
  );
  return rowCount > 0;
}

async function loadPeople(db, ids) {
  const { rows } = await db.query(
    'SELECT id, first_name, birth_date, death_date FROM persons WHERE id = ANY($1::int[])',
    [ids],
  );
  return Object.fromEntries(rows.map((p) => [p.id, p]));
}

const yearsBetween = (from, to) => (new Date(to) - new Date(from)) / (365.25 * 24 * 3600 * 1000);

/** Creates a parent → child link after checking every family rule. */
export async function linkParentChild(db, { treeId, parentId, childId, subtype = 'biological' }) {
  if (parentId === childId) throw badRequest('A person cannot be their own parent.');
  await assertPersonsInTree(db, treeId, [parentId, childId]);

  if (await relationExists(db, parentId, childId, 'parent_child')) {
    throw conflict('This parent–child relationship already exists.');
  }
  if (await relationExists(db, childId, parentId, 'parent_child')) {
    throw badRequest('This person is already recorded as the other person’s child.');
  }
  const existingParents = await parentsOf(db, childId);
  if (existingParents.length >= 2) {
    throw badRequest('This person already has two parents.');
  }
  const [a, b] = [parentId, childId].sort((x, y) => x - y);
  if (await relationExists(db, a, b, 'partner')) {
    throw badRequest('Partners cannot also be parent and child.');
  }
  if (await isAncestor(db, childId, parentId)) {
    throw badRequest('This would create a loop: the child is already an ancestor of the parent.');
  }

  const people = await loadPeople(db, [parentId, childId]);
  const parent = people[parentId];
  const child = people[childId];
  if (parent.birth_date && child.birth_date) {
    if (parent.birth_date >= child.birth_date) {
      throw badRequest('A parent must be born before their child.');
    }
    if (yearsBetween(parent.birth_date, child.birth_date) < 10) {
      throw badRequest('A parent must be at least 10 years older than their child.');
    }
  }
  if (parent.death_date && child.birth_date && yearsBetween(parent.death_date, child.birth_date) > 1) {
    throw badRequest('The child is born more than a year after this parent’s death.');
  }

  const { rows } = await db.query(
    `INSERT INTO relations (tree_id, person1_id, person2_id, type, subtype)
     VALUES ($1, $2, $3, 'parent_child', $4) RETURNING *`,
    [treeId, parentId, childId, subtype],
  );
  return rows[0];
}

/** Creates a partner/spouse link after checking it is not an impossible relationship. */
export async function linkPartners(db, { treeId, personId, partnerId, subtype = 'married', startDate = null }) {
  if (personId === partnerId) throw badRequest('A person cannot be their own partner.');
  await assertPersonsInTree(db, treeId, [personId, partnerId]);
  const [p1, p2] = [personId, partnerId].sort((x, y) => x - y);

  if (await relationExists(db, p1, p2, 'partner')) throw conflict('These two people are already partners.');
  if ((await isAncestor(db, p1, p2)) || (await isAncestor(db, p2, p1))) {
    throw badRequest('A person cannot be the partner of their own ancestor or descendant.');
  }
  const [parentsA, parentsB] = [await parentsOf(db, p1), await parentsOf(db, p2)];
  if (parentsA.some((id) => parentsB.includes(id))) {
    throw badRequest('Siblings cannot be recorded as partners.');
  }

  const { rows } = await db.query(
    `INSERT INTO relations (tree_id, person1_id, person2_id, type, subtype, start_date)
     VALUES ($1, $2, $3, 'partner', $4, $5) RETURNING *`,
    [treeId, p1, p2, subtype, startDate],
  );
  return rows[0];
}

/**
 * Adds `childId` as a child of `parentId`.
 * otherParentId: undefined → if the parent has exactly one partner, the child is linked
 * to that partner too (Father + Mother → Child); null → single parent only; a number → that person.
 * Returns the list of created relations.
 */
export async function addChild(db, { treeId, parentId, childId, otherParentId }) {
  const created = [await linkParentChild(db, { treeId, parentId, childId })];

  let second = otherParentId;
  if (second === undefined) {
    const partners = await partnersOf(db, parentId);
    second = partners.length === 1 ? partners[0] : null;
  } else if (second !== null) {
    const partners = await partnersOf(db, parentId);
    if (!partners.includes(second)) {
      throw badRequest('The second parent must be a partner of the first parent.');
    }
  }
  if (second) created.push(await linkParentChild(db, { treeId, parentId: second, childId }));
  return created;
}

/**
 * Adds `parentId` as a parent of `childId`. If the child already had one parent,
 * the two parents are linked as partners (unless they already are).
 */
export async function addParent(db, { treeId, childId, parentId }) {
  const existing = await parentsOf(db, childId);
  const created = [await linkParentChild(db, { treeId, parentId, childId })];
  if (existing.length === 1) {
    const partners = await partnersOf(db, existing[0]);
    if (!partners.includes(parentId)) {
      created.push(await linkPartners(db, { treeId, personId: existing[0], partnerId: parentId }));
    }
  }
  return created;
}

/**
 * Adds a partner. Children of `personId` that have no second parent yet
 * become children of the new partner as well, when `shareChildren` is true.
 */
export async function addPartner(db, { treeId, personId, partnerId, shareChildren = false, subtype }) {
  const created = [await linkPartners(db, { treeId, personId, partnerId, subtype })];
  if (shareChildren) {
    const { rows } = await db.query(
      `SELECT r.person2_id AS id FROM relations r
        WHERE r.type = 'parent_child' AND r.person1_id = $1
          AND (SELECT COUNT(*) FROM relations x WHERE x.type = 'parent_child' AND x.person2_id = r.person2_id) = 1`,
      [personId],
    );
    for (const { id } of rows) {
      created.push(await linkParentChild(db, { treeId, parentId: partnerId, childId: id }));
    }
  }
  return created;
}
