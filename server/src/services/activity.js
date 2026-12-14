import { query } from '../db.js';

/**
 * Records an item in the dashboard activity feed. Never throws.
 * `details` holds the values the client needs to render the text in any language
 * (e.g. { person: 'Ivan Melnyk' }); `summary` is a plain English fallback.
 */
export async function logActivity({ treeId, userId, action, entityType, entityId, summary, details = null }, db = { query }) {
  try {
    await db.query(
      `INSERT INTO activity (tree_id, user_id, action, entity_type, entity_id, summary, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [treeId ?? null, userId ?? null, action, entityType ?? null, entityId ?? null, summary, details ? JSON.stringify(details) : null],
    );
  } catch (error) {
    console.error('Could not record activity:', error.message);
  }
}

export const fullName = (p) => [p.first_name, p.last_name].filter(Boolean).join(' ');
