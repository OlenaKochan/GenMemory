// Small shared helpers: HTTP errors with user-safe messages and zod building blocks for validation.
import { z } from 'zod';

// ----- HTTP errors -----

/** An error whose message is safe to show to the user (translated in i18n.js). */
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (message, details) => new HttpError(400, message, details);
export const unauthorized = (message = 'Please log in to continue.') => new HttpError(401, message);
export const forbidden = (message = 'You do not have permission to do this.') => new HttpError(403, message);
export const notFound = (message = 'Not found.') => new HttpError(404, message);
export const conflict = (message) => new HttpError(409, message);

// ----- validation building blocks -----

export const GENDERS = ['male', 'female', 'other', 'unspecified'];
export const MEDIA_KINDS = ['photo', 'document', 'family_record', 'certificate', 'other'];

const isRealDate = (value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/** Required 'YYYY-MM-DD' date. */
export const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD.')
  .refine(isRealDate, 'This date does not exist.');

/** Optional date: '' and null become null; a missing field stays undefined (not changed). */
export const optionalDate = z
  .union([dateString, z.literal(''), z.null()])
  .optional()
  .transform((value) => (value === undefined ? undefined : value || null));

/** Optional trimmed text: '' becomes null. */
export const optionalText = (max = 255) =>
  z
    .union([z.string().trim().max(max, `Maximum ${max} characters.`), z.null()])
    .optional()
    .transform((value) => (value === undefined ? undefined : value || null));

/** Positive integer id from the URL. */
export const idParam = z.coerce.number().int().positive();
