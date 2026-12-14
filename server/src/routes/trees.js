import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/errorHandler.js';
import { assertTreeRole } from '../services/access.js';
import { logActivity } from '../services/activity.js';
import { badRequest, idParam, notFound, optionalText } from '../utils.js';

const router = Router();
router.use(requireAuth);

const treeSchema = z.object({
  name: z.string().trim().min(1, 'Give the tree a name.').max(150),
  description: optionalText(2000),
});

const settingsSchema = z.record(z.string(), z.union([z.boolean(), z.string(), z.number()]));

const treeId = (req) => idParam.parse(req.params.treeId);

/** Trees the user can access, with their role and basic counts. */
router.get('/', async (req, res) => {
  const { rows } = await query(
    `SELECT t.id, t.name, t.description, t.owner_id, t.root_person_id, t.created_at, t.updated_at,
            m.role, m.person_id AS my_person_id, m.joined_at,
            o.first_name AS owner_first_name, o.last_name AS owner_last_name,
            (SELECT COUNT(*)::int FROM persons p WHERE p.tree_id = t.id) AS person_count,
            (SELECT COUNT(*)::int FROM tree_members x WHERE x.tree_id = t.id) AS member_count
       FROM trees t
       JOIN tree_members m ON m.tree_id = t.id AND m.user_id = $1
       JOIN users o ON o.id = t.owner_id
      ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, t.name`,
    [req.user.id],
  );
  res.json({ trees: rows });
});

/** Creates a tree. The creator becomes its owner and its first person (the root). */
router.post('/', validate(treeSchema), async (req, res) => {
  const tree = await withTransaction(async (db) => {
    const user = (await db.query('SELECT * FROM users WHERE id = $1', [req.user.id])).rows[0];
    const created = (
      await db.query(
        'INSERT INTO trees (name, description, owner_id) VALUES ($1, $2, $3) RETURNING *',
        [req.body.name, req.body.description, req.user.id],
      )
    ).rows[0];
    const me = (
      await db.query(
        `INSERT INTO persons (tree_id, first_name, last_name, gender, birth_date, avatar_url, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [created.id, user.first_name, user.last_name, user.gender, user.birth_date, user.avatar_url, user.id],
      )
    ).rows[0];
    await db.query('UPDATE trees SET root_person_id = $2 WHERE id = $1', [created.id, me.id]);
    await db.query(
      `INSERT INTO tree_members (tree_id, user_id, role, person_id) VALUES ($1, $2, 'owner', $3)`,
      [created.id, user.id, me.id],
    );
    await logActivity(
      { treeId: created.id, userId: user.id, action: 'tree_created', entityType: 'tree', entityId: created.id, summary: `created the tree “${created.name}”`, details: { tree: created.name } },
      db,
    );
    return { ...created, root_person_id: me.id, role: 'owner', my_person_id: me.id };
  });
  res.status(201).json({ tree });
});

router.get('/:treeId', async (req, res) => {
  const id = treeId(req);
  await assertTreeRole(req.user.id, id);
  const { rows } = await query(
    `SELECT t.*, m.role, m.person_id AS my_person_id, m.tree_settings
       FROM trees t JOIN tree_members m ON m.tree_id = t.id AND m.user_id = $2
      WHERE t.id = $1`,
    [id, req.user.id],
  );
  res.json({ tree: rows[0] });
});

router.patch('/:treeId', validate(treeSchema.partial()), async (req, res) => {
  const id = treeId(req);
  await assertTreeRole(req.user.id, id, 'owner');
  const { rows } = await query(
    `UPDATE trees SET name = COALESCE($2, name),
            description = CASE WHEN $3::boolean THEN $4 ELSE description END, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [id, req.body.name ?? null, req.body.description !== undefined, req.body.description ?? null],
  );
  res.json({ tree: rows[0] });
});

router.delete('/:treeId', async (req, res) => {
  const id = treeId(req);
  await assertTreeRole(req.user.id, id, 'owner');
  await query('DELETE FROM trees WHERE id = $1', [id]);
  res.json({ ok: true });
});

/** Sets which person the tree is centred on. */
router.put('/:treeId/root', validate(z.object({ personId: idParam })), async (req, res) => {
  const id = treeId(req);
  await assertTreeRole(req.user.id, id, 'editor');
  const { rowCount } = await query('SELECT 1 FROM persons WHERE id = $1 AND tree_id = $2', [req.body.personId, id]);
  if (!rowCount) throw notFound('This person is not in the tree.');
  await query('UPDATE trees SET root_person_id = $2, updated_at = now() WHERE id = $1', [id, req.body.personId]);
  res.json({ ok: true });
});

/**
 * Everything needed to draw the tree in one request: people (with event/photo counts),
 * the stored relations, and per-person event types for icons.
 */
router.get('/:treeId/graph', async (req, res) => {
  const id = treeId(req);
  await assertTreeRole(req.user.id, id);
  const [persons, relations] = await Promise.all([
    query(
      `SELECT p.id, p.first_name, p.last_name, p.maiden_name, p.gender, p.birth_date, p.birth_place,
              p.death_date, p.death_place, p.is_deceased, p.avatar_url,
              LEFT(p.biography, 160) AS biography_preview,
              (SELECT COUNT(*)::int FROM events e WHERE e.person_id = p.id) AS event_count,
              (SELECT COALESCE(array_agg(DISTINCT e.type), '{}') FROM events e WHERE e.person_id = p.id) AS event_types,
              (SELECT COUNT(DISTINCT m.id)::int FROM media m
                 LEFT JOIN photo_tags t ON t.media_id = m.id
                WHERE m.person_id = p.id OR t.person_id = p.id) AS photo_count
         FROM persons p WHERE p.tree_id = $1 ORDER BY p.id`,
      [id],
    ),
    query(
      `SELECT id, person1_id, person2_id, type, subtype, start_date, end_date
         FROM relations WHERE tree_id = $1 ORDER BY id`,
      [id],
    ),
  ]);
  res.json({ persons: persons.rows, relations: relations.rows });
});

/**
 * Personal view settings: stored per user per tree, so they never affect other members.
 * They are read together with the tree (GET /trees/:treeId returns tree_settings).
 */
router.put('/:treeId/settings', validate(settingsSchema), async (req, res) => {
  const id = treeId(req);
  await assertTreeRole(req.user.id, id);
  if (Object.keys(req.body).length > 50) throw badRequest('Too many settings.');
  const { rows } = await query(
    `UPDATE tree_members SET tree_settings = tree_settings || $3::jsonb
      WHERE tree_id = $1 AND user_id = $2 RETURNING tree_settings`,
    [id, req.user.id, JSON.stringify(req.body)],
  );
  res.json({ settings: rows[0].tree_settings });
});

/** Dashboard statistics. Generations are counted from the longest parent→child chain. */
router.get('/:treeId/stats', async (req, res) => {
  const id = treeId(req);
  await assertTreeRole(req.user.id, id);
  const { rows } = await query(
    `WITH RECURSIVE chain(id, depth) AS (
       SELECT p.id, 1 FROM persons p
        WHERE p.tree_id = $1
          AND NOT EXISTS (SELECT 1 FROM relations r WHERE r.type = 'parent_child' AND r.person2_id = p.id)
       UNION ALL
       SELECT r.person2_id, c.depth + 1 FROM relations r JOIN chain c ON r.person1_id = c.id
        WHERE r.type = 'parent_child' AND c.depth < 100
     )
     SELECT
       (SELECT COUNT(*)::int FROM persons WHERE tree_id = $1) AS people,
       (SELECT COALESCE(MAX(depth), 0)::int FROM chain) AS generations,
       (SELECT COUNT(*)::int FROM media WHERE tree_id = $1 AND kind = 'photo') AS photos,
       (SELECT COUNT(*)::int FROM media WHERE tree_id = $1 AND kind <> 'photo') AS documents,
       (SELECT COUNT(*)::int FROM media WHERE tree_id = $1 AND is_restored) AS restored,
       (SELECT COUNT(*)::int FROM relations WHERE tree_id = $1) AS relationships,
       (SELECT COUNT(*)::int FROM events WHERE tree_id = $1) AS events,
       (SELECT COUNT(*)::int FROM tree_members WHERE tree_id = $1) AS members,
       (SELECT COUNT(*)::int FROM persons WHERE tree_id = $1 AND (is_deceased OR death_date IS NOT NULL)) AS deceased`,
    [id],
  );
  res.json({ stats: rows[0] });
});

router.get('/:treeId/activity', async (req, res) => {
  const id = treeId(req);
  await assertTreeRole(req.user.id, id);
  const limit = Math.min(Number(req.query.limit) || 15, 50);
  const { rows } = await query(
    `SELECT a.id, a.action, a.entity_type, a.entity_id, a.summary, a.details, a.created_at,
            u.first_name AS user_first_name, u.last_name AS user_last_name, u.avatar_url AS user_avatar_url
       FROM activity a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.tree_id = $1 ORDER BY a.created_at DESC LIMIT $2`,
    [id, limit],
  );
  res.json({ activity: rows });
});

router.get('/:treeId/members', async (req, res) => {
  const id = treeId(req);
  await assertTreeRole(req.user.id, id);
  const { rows } = await query(
    `SELECT u.id, u.first_name, u.last_name, u.email, u.avatar_url, m.role, m.joined_at
       FROM tree_members m JOIN users u ON u.id = m.user_id
      WHERE m.tree_id = $1
      ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, m.joined_at`,
    [id],
  );
  res.json({ members: rows });
});

router.patch(
  '/:treeId/members/:userId',
  validate(z.object({ role: z.enum(['editor', 'viewer']) })),
  async (req, res) => {
    const id = treeId(req);
    const userId = idParam.parse(req.params.userId);
    await assertTreeRole(req.user.id, id, 'owner');
    if (userId === req.user.id) throw badRequest('You cannot change your own role.');
    const { rowCount } = await query(
      `UPDATE tree_members SET role = $3 WHERE tree_id = $1 AND user_id = $2 AND role <> 'owner'`,
      [id, userId, req.body.role],
    );
    if (!rowCount) throw notFound('This member was not found.');
    res.json({ ok: true });
  },
);

/** Owner removes a member, or a member leaves the tree. */
router.delete('/:treeId/members/:userId', async (req, res) => {
  const id = treeId(req);
  const userId = idParam.parse(req.params.userId);
  const myRole = await assertTreeRole(req.user.id, id);
  if (userId !== req.user.id && myRole !== 'owner') throw badRequest('Only the owner can remove members.');
  if (userId === req.user.id && myRole === 'owner') throw badRequest('The owner cannot leave their own tree.');
  await query(`DELETE FROM tree_members WHERE tree_id = $1 AND user_id = $2 AND role <> 'owner'`, [id, userId]);
  res.json({ ok: true });
});

export default router;
