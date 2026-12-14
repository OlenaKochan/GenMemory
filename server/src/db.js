import pg from 'pg';
import { config } from './config.js';

// Return DATE columns as plain 'YYYY-MM-DD' strings instead of JS Dates,
// so birth dates are never shifted by time zones.
pg.types.setTypeParser(1082, (value) => value);

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  connectionTimeoutMillis: 5000, // fail fast instead of waiting forever for a connection
  query_timeout: 30000,          // no single query may hang a request
});

// An idle client can lose its connection (e.g. the database container restarts).
// Without this listener pg emits an unhandled 'error' event and the whole API process exits.
pool.on('error', (error) => {
  console.error('PostgreSQL idle client error (the pool will reconnect):', error.message);
});

export function query(text, params) {
  return pool.query(text, params);
}

/** Run `work(client)` inside a transaction; rolls back on any error. */
export async function withTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    // If the connection itself broke, ROLLBACK fails too; report the original error.
    await client.query('ROLLBACK').catch((rollbackError) => console.error('ROLLBACK failed:', rollbackError.message));
    throw error;
  } finally {
    client.release();
  }
}
