// AI photo module: restore, colorize, restore + colorize and animate.
// Every result is kept in the AI history (table `restorations`), where it can be viewed and
// downloaded; results are never added to Photos from here. Original files are never changed.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { fileUrl, removeUpload, uploadImages } from '../middleware/upload.js';
import { assertTreeRole, loadWithAccess } from '../services/access.js';
import { logActivity } from '../services/activity.js';
import { analyzeImage, getServiceStatus, OPERATIONS, processImage } from '../services/localRestoration.js';
import { badRequest, HttpError, idParam, notFound } from '../utils.js';

const router = Router();
router.use(requireAuth);

const IMAGE_MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };
// Dashboard feed: all AI jobs use the action photo_restored; details.key picks the text.
const ACTIVITY = {
  restore: ['photo_restored', 'restored an old photo with AI'],
  colorize: ['photo_colorized', 'colorized an old photo with AI'],
  restore_colorize: ['photo_restored_colorized', 'restored and colorized an old photo with AI'],
  animate: ['photo_animated', 'animated an old photo with AI'],
};

const startSchema = z.object({
  operation: z.enum(Object.keys(OPERATIONS)).default('restore'),
  mode: z.string().max(30).optional(),
  treeId: idParam.optional(),
  mediaId: idParam.optional(), // use a photo from the Photos archive (it is copied, not changed)
  fromId: idParam.optional(),  // use the original of an earlier AI job
  fromResultId: idParam.optional(), // use the RESULT of an earlier AI job (sequential processing)
});

const localPath = (urlPath) => path.join(config.uploadsDir, path.basename(urlPath));
const mimeOf = (urlPath) => IMAGE_MIME[path.extname(urlPath).toLowerCase()] || 'image/jpeg';

async function loadJob(id, userId) {
  const { rows } = await query('SELECT * FROM restorations WHERE id = $1 AND user_id = $2', [id, userId]);
  if (!rows[0]) throw notFound('This restoration was not found.');
  return rows[0];
}

/** Copies a stored file under a new random name, so every job owns its own original. */
async function copyUpload(urlPath) {
  const fileName = `${crypto.randomUUID()}${path.extname(urlPath).toLowerCase()}`;
  await fs.copyFile(localPath(urlPath), path.join(config.uploadsDir, fileName));
  return fileUrl(fileName);
}

/** The finished photo of an earlier job, used as the input of the next operation. Videos can't be processed further. */
async function loadResultJob(id, userId) {
  const job = await loadJob(id, userId);
  if (job.status !== 'succeeded' || job.operation === 'animate') throw badRequest('Only a finished photo can be processed further.');
  return job;
}

/**
 * Where the photo comes from: a new upload, a photo in the Photos archive, the original of an
 * earlier job, or the result of an earlier job (Original -> Restore -> Colorize -> Animate).
 * Returns { originalPath, treeId, sourceMediaId, chain }. `chain` lists the operations that
 * were already applied to this photo, so the history can show e.g. "Restore -> Colorize".
 */
async function resolveSource(req, body) {
  if (req.file) return { originalPath: fileUrl(req.file.filename), treeId: body.treeId ?? null, sourceMediaId: null, chain: [] };
  if (body.fromResultId) {
    const job = await loadResultJob(body.fromResultId, req.user.id);
    return {
      originalPath: await copyUpload(job.result_path), // a copy: the earlier result is never changed
      treeId: body.treeId ?? job.tree_id,
      sourceMediaId: job.source_media_id,
      chain: [...(job.options?.chain || []), job.operation],
    };
  }
  if (body.mediaId) {
    const { row } = await loadWithAccess('media', body.mediaId, req.user.id, 'viewer', 'This photo');
    if (!row.mime_type?.startsWith('image/')) throw badRequest('Only photos can be processed with AI.');
    return { originalPath: await copyUpload(row.file_path), treeId: row.tree_id, sourceMediaId: row.id, chain: [] };
  }
  if (body.fromId) {
    const job = await loadJob(body.fromId, req.user.id);
    return { originalPath: await copyUpload(job.original_path), treeId: body.treeId ?? job.tree_id, sourceMediaId: job.source_media_id, chain: job.options?.chain || [] };
  }
  throw badRequest('Choose a photo to restore.');
}

/** Runs the operation in the background (local AI service) and stores the result. */
async function processJob(job) {
  try {
    const result = await processImage(job.operation, localPath(job.original_path), mimeOf(job.original_path), job.options || {});
    const fileName = `${crypto.randomUUID()}${result.extension}`;
    await fs.writeFile(path.join(config.uploadsDir, fileName), result.buffer);
    await query(
      `UPDATE restorations SET status = 'succeeded', result_path = $2, steps = $3, analysis = COALESCE($4, analysis),
              duration_seconds = $5, completed_at = now() WHERE id = $1`,
      [job.id, fileUrl(fileName), JSON.stringify(result.steps), result.analysis ? JSON.stringify(result.analysis) : null, result.seconds],
    );
    const [key, summary] = ACTIVITY[job.operation];
    await logActivity({ treeId: job.tree_id, userId: job.user_id, action: 'photo_restored', entityType: 'restoration', entityId: job.id, summary, details: { key } });
  } catch (error) {
    console.error(`AI job ${job.id} (${job.operation}) failed:`, error.message);
    // Store a code; the client shows the matching message in the user's language.
    const code = { UNAVAILABLE: 'unavailable', TIMEOUT: 'timeout', BAD_IMAGE: 'bad_image', NO_FACE: 'no_face', MODEL_MISSING: 'model_missing' }[error.code] || 'failed';
    await query(
      `UPDATE restorations SET status = 'failed', error_message = $2, completed_at = now() WHERE id = $1`,
      [job.id, code],
    );
  }
}

/** Which operations the AI service can run right now. */
router.get('/status', async (req, res) => {
  const status = await getServiceStatus();
  res.json({
    configured: Boolean(status),
    device: status?.device ?? null,
    operations: status?.operations ?? {},
    animationModes: status?.animationModes ?? [],
  });
});

router.get('/', async (req, res) => {
  const { rows } = await query(
    'SELECT * FROM restorations WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30',
    [req.user.id],
  );
  res.json({ restorations: rows });
});

/**
 * PhotoAnalyzer: returns the analysis of a photo without storing anything.
 * Multipart field "photo", or "mediaId" / "fromId" for a photo that is already stored.
 */
router.post('/analyze', uploadImages.single('photo'), async (req, res) => {
  const body = startSchema.parse(req.body);
  try {
    if (!(await getServiceStatus())) throw new HttpError(503, 'The AI restoration service is not running. Start it and try again.');
    let file;
    if (req.file) file = req.file.path;
    else if (body.mediaId) file = localPath((await loadWithAccess('media', body.mediaId, req.user.id, 'viewer', 'This photo')).row.file_path);
    else if (body.fromResultId) file = localPath((await loadResultJob(body.fromResultId, req.user.id)).result_path);
    else if (body.fromId) file = localPath((await loadJob(body.fromId, req.user.id)).original_path);
    else throw badRequest('Choose a photo to restore.');
    const data = await fs.readFile(file);
    try {
      res.json({ analysis: await analyzeImage(data, mimeOf(file), path.basename(file)) });
    } catch (error) {
      throw error.code === 'BAD_IMAGE' ? badRequest('This image could not be read.') : new HttpError(503, 'The AI restoration service is not running. Start it and try again.');
    }
  } finally {
    if (req.file) removeUpload(fileUrl(req.file.filename)); // analysis only: nothing is kept
  }
});

/** Starts an AI job. Fields: operation, mode (animate), treeId, and the photo (see resolveSource). Poll GET /:id. */
router.post('/', uploadImages.single('photo'), async (req, res) => {
  let body;
  try {
    body = startSchema.parse(req.body);
    const status = await getServiceStatus();
    if (!status) throw new HttpError(503, 'The AI restoration service is not running. Start it and try again.');
    if (!status.operations?.[body.operation.replace('_', '-')]) {
      throw new HttpError(503, 'This AI model is not installed yet. Run download_weights.py in the ai-service folder.');
    }
    if (body.operation === 'animate') {
      body.mode = body.mode || 'natural';
      if (!status.animationModes.includes(body.mode)) throw badRequest('Choose one of the animation types.');
    }
    if (body.treeId) await assertTreeRole(req.user.id, body.treeId);
  } catch (error) {
    if (req.file) removeUpload(fileUrl(req.file.filename));
    throw error;
  }

  const source = await resolveSource(req, body);
  const { rows } = await query(
    `INSERT INTO restorations (user_id, tree_id, original_path, operation, options, source_media_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [req.user.id, source.treeId, source.originalPath, body.operation,
      JSON.stringify({ ...(body.operation === 'animate' ? { mode: body.mode } : {}), chain: source.chain }), source.sourceMediaId],
  );
  // Not awaited: the client polls for progress. Any unexpected error is logged, never crashes the API.
  processJob(rows[0]).catch((error) => console.error(`AI job ${rows[0].id} could not be updated:`, error));
  res.status(202).json({ restoration: rows[0] });
});

router.get('/:id', async (req, res) => {
  res.json({ restoration: await loadJob(idParam.parse(req.params.id), req.user.id) });
});

/** Deletes an AI history entry and its files. Photos already in the archive are separate copies and stay. */
router.delete('/:id', async (req, res) => {
  const job = await loadJob(idParam.parse(req.params.id), req.user.id);
  await query('DELETE FROM restorations WHERE id = $1', [job.id]);
  removeUpload(job.original_path);
  removeUpload(job.result_path);
  res.json({ ok: true });
});

export default router;
