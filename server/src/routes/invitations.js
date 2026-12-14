import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/errorHandler.js';
import { assertTreeRole, loadWithAccess } from '../services/access.js';
import { logActivity } from '../services/activity.js';
import { badRequest, idParam, notFound } from '../utils.js';

const router = Router();
router.use(requireAuth);

const createSchema = z.object({
  // With an email the invitation is "pending" for that person; without one it is an open "active" link.
  email: z.union([z.string().trim().toLowerCase().email('Enter a valid email address.'), z.literal('')])
    .optional()
    .transform((v) => v || null),
  role: z.enum(['editor', 'viewer']),
  expiresInDays: z.coerce.number().int().min(1).max(90).default(14),
});

/** Marks invitations whose date has passed as expired. */
async function expireOld(treeId) {
  await query(
    `UPDATE invitations SET status = 'expired'
      WHERE tree_id = $1 AND status IN ('pending', 'active') AND expires_at < now()`,
    [treeId],
  );
}

router.get('/trees/:treeId/invitations', async (req, res) => {
  const treeId = idParam.parse(req.params.treeId);
  await assertTreeRole(req.user.id, treeId, 'editor');
  await expireOld(treeId);
  const { rows } = await query(
    `SELECT i.*, u.first_name AS accepted_first_name, u.last_name AS accepted_last_name
       FROM invitations i LEFT JOIN users u ON u.id = i.accepted_by
      WHERE i.tree_id = $1 ORDER BY i.created_at DESC`,
    [treeId],
  );
  res.json({ invitations: rows });
});

router.post('/trees/:treeId/invitations', validate(createSchema), async (req, res) => {
  const treeId = idParam.parse(req.params.treeId);
  const role = await assertTreeRole(req.user.id, treeId, 'editor');
  if (role !== 'owner' && req.body.role === 'editor') {
    throw badRequest('Only the tree owner can invite editors.');
  }
  const token = crypto.randomBytes(24).toString('base64url');
  const { rows } = await query(
    `INSERT INTO invitations (tree_id, token, email, role, status, invited_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(days => $7)) RETURNING *`,
    [treeId, token, req.body.email, req.body.role, req.body.email ? 'pending' : 'active', req.user.id, req.body.expiresInDays],
  );
  await logActivity({
    treeId, userId: req.user.id, action: 'member_invited', entityType: 'invitation', entityId: rows[0].id,
    summary: req.body.email ? `invited ${req.body.email} as ${req.body.role}` : `created an invitation link (${req.body.role})`,
    details: req.body.email
      ? { key: 'member_invited', email: req.body.email, role: req.body.role }
      : { key: 'link_created', role: req.body.role },
  });
  res.status(201).json({ invitation: rows[0] });
});

/** Revokes an invitation (it is marked expired so the history stays visible). */
router.delete('/invitations/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  await loadWithAccess('invitations', id, req.user.id, 'editor', 'This invitation');
  await query(`UPDATE invitations SET status = 'expired' WHERE id = $1 AND status IN ('pending', 'active')`, [id]);
  res.json({ ok: true });
});

/** Preview shown on the "join tree" page before accepting. */
router.get('/invitations/token/:token', async (req, res) => {
  const { rows } = await query(
    `SELECT i.id, i.role, i.status, i.email, i.expires_at, t.id AS tree_id, t.name AS tree_name,
            u.first_name AS inviter_first_name, u.last_name AS inviter_last_name
       FROM invitations i JOIN trees t ON t.id = i.tree_id LEFT JOIN users u ON u.id = i.invited_by
      WHERE i.token = $1`,
    [req.params.token],
  );
  const invitation = rows[0];
  if (!invitation) throw notFound('This invitation link is not valid.');
  if (['pending', 'active'].includes(invitation.status) && new Date(invitation.expires_at) < new Date()) {
    invitation.status = 'expired';
  }
  const alreadyMember = !!(await query(
    'SELECT 1 FROM tree_members WHERE tree_id = $1 AND user_id = $2', [invitation.tree_id, req.user.id],
  )).rowCount;
  res.json({ invitation: { ...invitation, already_member: alreadyMember } });
});

/** Loads an invitation (locked for update) and checks it is still usable by this user. */
async function loadUsableInvitation(db, where, value, userId) {
  const { rows } = await db.query(`SELECT * FROM invitations WHERE ${where} = $1 FOR UPDATE`, [value]);
  const inv = rows[0];
  // Ids are guessable, so by id only invitations addressed to this user's email can be used;
  // open links need their secret token.
  if (!inv || (where === 'id' && !inv.email)) throw notFound('This invitation link is not valid.');
  if (inv.status === 'accepted') throw badRequest('This invitation has already been used.');
  if (inv.status === 'declined') throw badRequest('This invitation was declined.');
  if (inv.status === 'expired' || new Date(inv.expires_at) < new Date()) throw badRequest('This invitation has expired.');

  const user = (await db.query('SELECT email FROM users WHERE id = $1', [userId])).rows[0];
  if (inv.email && inv.email.toLowerCase() !== user.email.toLowerCase()) {
    // For id-based routes this also hides other people's invitations.
    throw where === 'id' ? notFound('This invitation link is not valid.') : badRequest('This invitation was sent to a different email address.');
  }
  return inv;
}

/**
 * Accepting ADDS one tree_members row. The user's existing trees and memberships are never
 * touched, so their own tree stays available next to the new one.
 */
async function acceptInvitation(db, inv, userId) {
  const member = await db.query(
    `INSERT INTO tree_members (tree_id, user_id, role) VALUES ($1, $2, $3)
     ON CONFLICT (tree_id, user_id) DO NOTHING RETURNING user_id`,
    [inv.tree_id, userId, inv.role],
  );
  // Email invitations are single-use; open links stay active for other relatives.
  if (inv.email) {
    await db.query(
      `UPDATE invitations SET status = 'accepted', accepted_by = $2, accepted_at = now() WHERE id = $1`,
      [inv.id, userId],
    );
  }
  if (member.rowCount) {
    await logActivity({
      treeId: inv.tree_id, userId, action: 'member_joined', entityType: 'user', entityId: userId,
      summary: `joined the tree as ${inv.role}`,
      details: { role: inv.role },
    }, db);
  }
  return { treeId: inv.tree_id, joined: member.rowCount > 0 };
}

/** Declining gives no access; only email invitations can be declined (open links are simply not used). */
async function declineInvitation(db, inv) {
  if (!inv.email) throw badRequest('Open invitation links cannot be declined.');
  await db.query(`UPDATE invitations SET status = 'declined', declined_at = now() WHERE id = $1`, [inv.id]);
  return { declined: true };
}

router.post('/invitations/token/:token/accept', async (req, res) => {
  res.json(await withTransaction(async (db) => acceptInvitation(db, await loadUsableInvitation(db, 'token', req.params.token, req.user.id), req.user.id)));
});

router.post('/invitations/token/:token/decline', async (req, res) => {
  res.json(await withTransaction(async (db) => declineInvitation(db, await loadUsableInvitation(db, 'token', req.params.token, req.user.id))));
});

/** Pending, unexpired invitations addressed to the current user's email (for the bell). */
router.get('/invitations/incoming', async (req, res) => {
  const { rows } = await query(
    `SELECT i.id, i.role, i.status, i.expires_at, i.created_at, t.id AS tree_id, t.name AS tree_name,
            inv.first_name AS inviter_first_name, inv.last_name AS inviter_last_name,
            o.first_name AS owner_first_name, o.last_name AS owner_last_name
       FROM invitations i
       JOIN users me ON me.id = $1
       JOIN trees t ON t.id = i.tree_id
       JOIN users o ON o.id = t.owner_id
       LEFT JOIN users inv ON inv.id = i.invited_by
      WHERE LOWER(i.email) = LOWER(me.email) AND i.status = 'pending' AND i.expires_at > now()
        AND NOT EXISTS (SELECT 1 FROM tree_members m WHERE m.tree_id = i.tree_id AND m.user_id = $1)
      ORDER BY i.created_at DESC`,
    [req.user.id],
  );
  res.json({ invitations: rows });
});

router.post('/invitations/:id/accept', async (req, res) => {
  const id = idParam.parse(req.params.id);
  res.json(await withTransaction(async (db) => acceptInvitation(db, await loadUsableInvitation(db, 'id', id, req.user.id), req.user.id)));
});

router.post('/invitations/:id/decline', async (req, res) => {
  const id = idParam.parse(req.params.id);
  res.json(await withTransaction(async (db) => declineInvitation(db, await loadUsableInvitation(db, 'id', id, req.user.id))));
});

export default router;
