import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { fileUrl, removeUpload, uploadDocuments } from '../middleware/upload.js';
import { validate } from '../middleware/errorHandler.js';
import { assertPersonsInTree, assertTreeRole, loadWithAccess } from '../services/access.js';
import { logActivity } from '../services/activity.js';
import { badRequest, idParam, MEDIA_KINDS, optionalDate, optionalText } from '../utils.js';

const router = Router();
router.use(requireAuth);

const metadataSchema = z.object({
  title: optionalText(255),
  takenDate: optionalDate,
  location: optionalText(255),
  description: optionalText(5000),
  kind: z.enum(MEDIA_KINDS).optional(),
  personId: idParam.nullable().optional(),
});

const listSchema = z.object({
  kind: z.enum([...MEDIA_KINDS, 'documents', 'all']).default('photo'),
  personId: idParam.optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
});

const tagsSchema = z.object({ personIds: z.array(idParam).max(200) });

// Each media row comes back with its tagged people and uploader name.
const MEDIA_SELECT = `
  SELECT m.*, u.first_name AS uploader_first_name, u.last_name AS uploader_last_name,
         COALESCE(json_agg(json_build_object('id', p.id, 'first_name', p.first_name, 'last_name', p.last_name,
                  'avatar_url', p.avatar_url) ORDER BY p.first_name) FILTER (WHERE p.id IS NOT NULL), '[]') AS tags
    FROM media m
    LEFT JOIN users u ON u.id = m.uploaded_by
    LEFT JOIN photo_tags t ON t.media_id = m.id
    LEFT JOIN persons p ON p.id = t.person_id`;

async function loadMedia(id) {
  const { rows } = await query(`${MEDIA_SELECT} WHERE m.id = $1 GROUP BY m.id, u.id`, [id]);
  return rows[0];
}

router.get('/trees/:treeId/media', validate(listSchema, 'query'), async (req, res) => {
  const treeId = idParam.parse(req.params.treeId);
  await assertTreeRole(req.user.id, treeId);
  const { kind, personId, search, page, pageSize } = req.validatedQuery;

  const where = ['m.tree_id = $1'];
  const params = [treeId];
  if (kind === 'documents') where.push(`m.kind <> 'photo'`);
  else if (kind !== 'all') { params.push(kind); where.push(`m.kind = $${params.length}`); }
  if (personId) {
    params.push(personId);
    where.push(`(m.person_id = $${params.length} OR EXISTS (SELECT 1 FROM photo_tags x WHERE x.media_id = m.id AND x.person_id = $${params.length}))`);
  }
  if (search) {
    params.push(`%${search}%`);
    where.push(`(m.title ILIKE $${params.length} OR m.location ILIKE $${params.length} OR m.description ILIKE $${params.length})`);
  }
  const whereSql = where.join(' AND ');

  const total = (await query(`SELECT COUNT(*)::int AS n FROM media m WHERE ${whereSql}`, params)).rows[0].n;
  params.push(pageSize, (page - 1) * pageSize);
  const { rows } = await query(
    `${MEDIA_SELECT} WHERE ${whereSql} GROUP BY m.id, u.id
     ORDER BY COALESCE(m.taken_date, m.created_at::date) DESC, m.id DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  res.json({ media: rows, total, page, pageSize });
});

/**
 * Upload one or more files (field "files"). Text fields: title, takenDate, location,
 * description, kind, personId, tagPersonIds (JSON array).
 */
router.post('/trees/:treeId/media', uploadDocuments.array('files', 20), async (req, res) => {
  const treeId = idParam.parse(req.params.treeId);
  const files = req.files || [];
  try {
    await assertTreeRole(req.user.id, treeId, 'editor');
    if (files.length === 0) throw badRequest('Choose at least one file to upload.');

    const meta = metadataSchema.safeParse({
      ...req.body,
      personId: req.body.personId ? req.body.personId : null,
    });
    if (!meta.success) throw badRequest(meta.error.issues[0].message);
    let tagIds = [];
    try {
      tagIds = tagsSchema.parse({ personIds: JSON.parse(req.body.tagPersonIds || '[]') }).personIds;
    } catch {
      throw badRequest('The list of tagged people is not valid.');
    }

    const m = meta.data;
    const created = await withTransaction(async (db) => {
      await assertPersonsInTree(db, treeId, [...tagIds, ...(m.personId ? [m.personId] : [])]);
      const ids = [];
      for (const [index, file] of files.entries()) {
        const kind = m.kind ?? (file.mimetype.startsWith('image/') ? 'photo' : 'document');
        const title = m.title
          ? (files.length > 1 ? `${m.title} (${index + 1})` : m.title)
          : file.originalname.replace(/\.[^.]+$/, '');
        const { rows } = await db.query(
          `INSERT INTO media (tree_id, person_id, uploaded_by, kind, file_path, original_name, mime_type,
                              size_bytes, title, taken_date, location, description)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [treeId, m.personId ?? null, req.user.id, kind, fileUrl(file.filename), file.originalname,
            file.mimetype, file.size, title, m.takenDate ?? null, m.location ?? null, m.description ?? null],
        );
        for (const personId of tagIds) {
          await db.query('INSERT INTO photo_tags (media_id, person_id, created_by) VALUES ($1, $2, $3)', [rows[0].id, personId, req.user.id]);
        }
        ids.push(rows[0].id);
      }
      return ids;
    });

    await logActivity({
      treeId, userId: req.user.id, action: 'photo_uploaded', entityType: 'media', entityId: created[0],
      summary: files.length === 1 ? `uploaded “${m.title || files[0].originalname}”` : `uploaded ${files.length} files`,
      details: files.length === 1
        ? { key: 'photo_uploaded', title: m.title || files[0].originalname }
        : { key: 'photos_uploaded', count: files.length },
    });
    res.status(201).json({ media: await Promise.all(created.map(loadMedia)) });
  } catch (error) {
    // Nothing was saved, so remove the files multer already wrote to disk.
    files.forEach((f) => removeUpload(fileUrl(f.filename)));
    throw error;
  }
});

router.get('/media/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { role } = await loadWithAccess('media', id, req.user.id, 'viewer', 'This file');
  res.json({ media: await loadMedia(id), role });
});

router.patch('/media/:id', validate(metadataSchema), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { row } = await loadWithAccess('media', id, req.user.id, 'editor', 'This file');
  const b = req.body;
  if (b.personId) await assertPersonsInTree({ query }, row.tree_id, [b.personId]);
  const set = (key) => [b[key] !== undefined, b[key] ?? null];
  await query(
    `UPDATE media SET
       title       = CASE WHEN $2::boolean THEN $3 ELSE title END,
       taken_date  = CASE WHEN $4::boolean THEN $5::date ELSE taken_date END,
       location    = CASE WHEN $6::boolean THEN $7 ELSE location END,
       description = CASE WHEN $8::boolean THEN $9 ELSE description END,
       kind        = COALESCE($10, kind),
       person_id   = CASE WHEN $11::boolean THEN $12::int ELSE person_id END,
       updated_at  = now()
     WHERE id = $1`,
    [id, ...set('title'), ...set('takenDate'), ...set('location'), ...set('description'), b.kind ?? null, ...set('personId')],
  );
  res.json({ media: await loadMedia(id) });
});

router.delete('/media/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { row } = await loadWithAccess('media', id, req.user.id, 'editor', 'This file');
  await query('DELETE FROM media WHERE id = $1', [id]);
  removeUpload(row.file_path);
  res.json({ ok: true });
});

/** Replaces the full set of people tagged in a photo. */
router.put('/media/:id/tags', validate(tagsSchema), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { row } = await loadWithAccess('media', id, req.user.id, 'editor', 'This photo');
  const personIds = [...new Set(req.body.personIds)];
  await withTransaction(async (db) => {
    await assertPersonsInTree(db, row.tree_id, personIds);
    await db.query('DELETE FROM photo_tags WHERE media_id = $1 AND NOT (person_id = ANY($2::int[]))', [id, personIds]);
    for (const personId of personIds) {
      await db.query(
        `INSERT INTO photo_tags (media_id, person_id, created_by) VALUES ($1, $2, $3)
         ON CONFLICT (media_id, person_id) DO NOTHING`,
        [id, personId, req.user.id],
      );
    }
  });
  res.json({ media: await loadMedia(id) });
});

router.delete('/media/:id/tags/:personId', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const personId = idParam.parse(req.params.personId);
  await loadWithAccess('media', id, req.user.id, 'editor', 'This photo');
  await query('DELETE FROM photo_tags WHERE media_id = $1 AND person_id = $2', [id, personId]);
  res.json({ media: await loadMedia(id) });
});

export default router;
