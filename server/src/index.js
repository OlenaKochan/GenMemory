import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';

// Log anything that escapes a handler instead of dying silently.
// Request errors are already handled by the Express error middleware; this is a safety net.
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});
process.on('uncaughtException', (error) => {
  console.error('Uncaught exception — shutting down:', error);
  process.exit(1); // state may be inconsistent; let `node --watch` / the operator restart cleanly
});

try {
  await pool.query('SELECT 1');
} catch (error) {
  console.error(`Cannot connect to PostgreSQL (${error.message}). Is the database running? See README.md.`);
  process.exit(1);
}

// Restorations that were running when the API stopped can never finish: mark them failed
// so the UI does not poll them forever.
const stale = await pool.query(
  `UPDATE restorations SET status = 'failed', error_message = 'interrupted', completed_at = now()
    WHERE status = 'processing' RETURNING id`,
);
if (stale.rowCount) console.log(`Marked ${stale.rowCount} interrupted restoration(s) as failed.`);

const server = createApp().listen(config.port, () => {
  console.log(`GenMemory API listening on http://localhost:${config.port}`);
});
// Uploads and restorations can be slow, but no request should stay open forever.
server.requestTimeout = 10 * 60 * 1000;
