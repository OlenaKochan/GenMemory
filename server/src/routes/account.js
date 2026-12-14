// "My account": registration, login, sessions, profile, avatar and password.
// Mounted at /api, so the paths are /api/auth/* and /api/users/me/*.
import { Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { validate } from '../middleware/errorHandler.js';
import { fileUrl, removeUpload, uploadImages } from '../middleware/upload.js';
import { badRequest, conflict, dateString, GENDERS, optionalText, unauthorized } from '../utils.js';

const router = Router();
const BCRYPT_ROUNDS = 12;

/** The user as sent to the client (never the password hash). */
async function findPublicUser(id) {
  const { rows } = await query(
    `SELECT id, email, first_name, last_name, birth_date, gender, biography, avatar_url, preferences, created_at, updated_at
       FROM users WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(72, 'Password must be at most 72 characters.');

const registerSchema = z
  .object({
    firstName: z.string().trim().min(1, 'First name is required.').max(100),
    lastName: z.string().trim().min(1, 'Last name is required.').max(100),
    email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(255),
    password: passwordSchema,
    confirmPassword: z.string(),
    birthDate: dateString.refine(
      (value) => value <= new Date().toISOString().slice(0, 10) && value >= '1900-01-01',
      'Enter a real date of birth.',
    ),
    gender: z.enum(GENDERS, { message: 'Choose a gender option.' }),
    // UI language chosen on the login page; stored as the account's language preference.
    language: z.enum(['uk', 'en']).default('uk'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.'),
});

const profileSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required.').max(100).optional(),
  lastName: z.string().trim().min(1, 'Last name is required.').max(100).optional(),
  birthDate: dateString.optional(),
  gender: z.enum(GENDERS).optional(),
  biography: optionalText(5000),
  preferences: z.record(z.string(), z.unknown()).optional(),
});

const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password.'),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

// ----- authentication -----

router.post('/auth/register', validate(registerSchema), async (req, res) => {
  const { firstName, lastName, email, password, birthDate, gender, language } = req.body;

  const existing = await query('SELECT 1 FROM users WHERE LOWER(email) = $1', [email]);
  if (existing.rowCount) throw conflict('An account with this email already exists.');

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const { rows } = await query(
    `INSERT INTO users (email, password_hash, first_name, last_name, birth_date, gender, preferences)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, token_version`,
    [email, passwordHash, firstName, lastName, birthDate, gender, JSON.stringify({ language })],
  );

  // Registration logs the user in straight away.
  res.status(201).json({ token: signToken(rows[0]), user: await findPublicUser(rows[0].id) });
});

router.post('/auth/login', validate(loginSchema), async (req, res) => {
  const { email, password } = req.body;
  const { rows } = await query(
    'SELECT id, password_hash, token_version FROM users WHERE LOWER(email) = $1',
    [email],
  );
  const user = rows[0];
  // Same message for unknown email and wrong password, so accounts cannot be enumerated.
  const valid = user && (await bcrypt.compare(password, user.password_hash));
  if (!valid) throw unauthorized('Incorrect email or password.');

  res.json({ token: signToken(user), user: await findPublicUser(user.id) });
});

router.get('/auth/me', requireAuth, async (req, res) => {
  res.json({ user: await findPublicUser(req.user.id) });
});

/** Invalidates every token issued so far (all devices). */
router.post('/auth/logout-all', requireAuth, async (req, res) => {
  await query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [req.user.id]);
  res.json({ ok: true });
});

// ----- profile -----

router.patch('/users/me', requireAuth, validate(profileSchema), async (req, res) => {
  const b = req.body;
  await query(
    `UPDATE users SET
       first_name  = COALESCE($2, first_name),
       last_name   = COALESCE($3, last_name),
       birth_date  = COALESCE($4, birth_date),
       gender      = COALESCE($5, gender),
       biography   = CASE WHEN $6::boolean THEN $7 ELSE biography END,
       preferences = preferences || COALESCE($8::jsonb, '{}'::jsonb),
       updated_at  = now()
     WHERE id = $1`,
    [
      req.user.id, b.firstName ?? null, b.lastName ?? null, b.birthDate ?? null, b.gender ?? null,
      b.biography !== undefined, b.biography ?? null, b.preferences ? JSON.stringify(b.preferences) : null,
    ],
  );
  res.json({ user: await findPublicUser(req.user.id) });
});

router.post('/users/me/avatar', requireAuth, uploadImages.single('avatar'), async (req, res) => {
  if (!req.file) throw badRequest('Choose an image to upload.');
  const before = await findPublicUser(req.user.id);
  await query('UPDATE users SET avatar_url = $2, updated_at = now() WHERE id = $1', [req.user.id, fileUrl(req.file.filename)]);
  removeUpload(before?.avatar_url);
  res.json({ user: await findPublicUser(req.user.id) });
});

router.put('/users/me/password', requireAuth, validate(passwordChangeSchema), async (req, res) => {
  const { rows } = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  const ok = await bcrypt.compare(req.body.currentPassword, rows[0].password_hash);
  if (!ok) throw badRequest('Your current password is incorrect.', { currentPassword: 'Incorrect password.' });

  const hash = await bcrypt.hash(req.body.newPassword, BCRYPT_ROUNDS);
  // Bumping token_version signs out other devices; this device gets a fresh token.
  const updated = await query(
    `UPDATE users SET password_hash = $2, token_version = token_version + 1, updated_at = now()
     WHERE id = $1 RETURNING id, token_version`,
    [req.user.id, hash],
  );
  res.json({ token: signToken(updated.rows[0]) });
});

export default router;
