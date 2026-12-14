import multer from 'multer';
import { ZodError } from 'zod';
import { requestLanguage, translateDetails, translateMessage } from '../i18n.js';
import { badRequest, HttpError } from '../utils.js';

/**
 * Request validation: checks req[source] with a zod schema and replaces it with the parsed value.
 * Invalid input becomes a 400 with { field: message } so forms can show errors inline.
 */
export function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      const fields = {};
      for (const issue of result.error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!fields[key]) fields[key] = issue.message;
      }
      return next(badRequest(Object.values(fields)[0] || 'Please check the form.', fields));
    }
    if (source === 'query') req.validatedQuery = result.data; // req.query is read-only in Express 5
    else req[source] = result.data;
    next();
  };
}

// PostgreSQL error codes we translate into readable messages.
const PG_MESSAGES = {
  '23505': 'This record already exists.',
  '23503': 'A related record could not be found.',
  '23514': 'Some of the values are not valid (check the dates).',
  '22007': 'One of the dates is not valid.',
  '22008': 'One of the dates is out of range.',
};
// Connection-level failures (database down / restarting, pool timeout).
const DB_UNAVAILABLE = ['ECONNREFUSED', 'ECONNRESET', '57P01', '57P03', '08006', '08001'];

function send(req, res, status, message, details) {
  const lang = requestLanguage(req);
  res.status(status).json({ error: translateMessage(message, lang), details: translateDetails(details, lang) });
}

export function notFoundHandler(req, res) {
  send(req, res, 404, 'This API endpoint does not exist.');
}

// Every error from any route ends here: the client always gets JSON with a readable message,
// the real error is logged on the server, and the process keeps running.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    console.error('Error after response was sent:', err);
    return undefined;
  }
  if (err instanceof HttpError) return send(req, res, err.status, err.message, err.details);
  if (err instanceof ZodError) {
    // Thrown by idParam.parse() on malformed ids in the URL.
    return send(req, res, 400, 'The request contains an invalid id.');
  }
  if (err instanceof multer.MulterError) {
    return send(req, res, 400, err.code === 'LIMIT_FILE_SIZE' ? 'The file is too large (max 20 MB).' : 'The upload could not be processed.');
  }
  if (err?.code && PG_MESSAGES[err.code]) {
    console.warn(`[${req.method} ${req.originalUrl}] database constraint ${err.code}: ${err.detail || err.message}`);
    return send(req, res, 400, PG_MESSAGES[err.code]);
  }
  if (DB_UNAVAILABLE.includes(err?.code) || /timeout exceeded when trying to connect|Connection terminated/i.test(err?.message || '')) {
    console.error(`[${req.method} ${req.originalUrl}] database unavailable:`, err.message);
    return send(req, res, 503, 'The database is temporarily unavailable. Please try again in a moment.');
  }
  if (err?.type === 'entity.parse.failed') return send(req, res, 400, 'The request body is not valid JSON.');

  // Unknown error: log the details on the server, never send them to the client.
  console.error(`[${req.method} ${req.originalUrl}] unexpected error:`, err);
  return send(req, res, 500, 'Something went wrong on our side. Please try again.');
}
