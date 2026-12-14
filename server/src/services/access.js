// Tree-level authorization. Every route that touches tree data goes through here.
import { query } from '../db.js';
import { forbidden, notFound } from '../utils.js';

const ROLE_RANK = { viewer: 1, editor: 2, owner: 3 };

export async function getTreeRole(userId, treeId) {
  const { rows } = await query(
    'SELECT role FROM tree_members WHERE tree_id = $1 AND user_id = $2',
    [treeId, userId],
  );
  return rows[0]?.role ?? null;
}

/**
 * Throws unless the user has at least `minRole` in the tree. Returns the role.
 * Non-members get 404 so tree ids cannot be probed.
 */
export async function assertTreeRole(userId, treeId, minRole = 'viewer') {
  const role = await getTreeRole(userId, treeId);
  if (!role) throw notFound('This family tree was not found.');
  if (ROLE_RANK[role] < ROLE_RANK[minRole]) {
    throw forbidden(minRole === 'owner'
      ? 'Only the tree owner can do this.'
      : 'You have view-only access to this tree.');
  }
  return role;
}

/** Loads a row of `table` by id, checks access to its tree, returns { row, role }. */
export async function loadWithAccess(table, id, userId, minRole, label) {
  const allowed = ['persons', 'events', 'media', 'relations', 'invitations'];
  if (!allowed.includes(table)) throw new Error(`loadWithAccess: unsupported table ${table}`);
  const { rows } = await query(`SELECT * FROM ${table} WHERE id = $1`, [id]);
  if (!rows[0]) throw notFound(`${label} was not found.`); // e.g. "This person was not found." (translated in i18n.js)
  const role = await assertTreeRole(userId, rows[0].tree_id, minRole);
  return { row: rows[0], role };
}

/** Throws unless every id in personIds belongs to treeId. */
export async function assertPersonsInTree(db, treeId, personIds) {
  const unique = [...new Set(personIds)];
  if (unique.length === 0) return;
  const { rows } = await db.query(
    'SELECT COUNT(*)::int AS n FROM persons WHERE tree_id = $1 AND id = ANY($2::int[])',
    [treeId, unique],
  );
  if (rows[0].n !== unique.length) throw notFound('One of the selected people is not in this tree.');
}
