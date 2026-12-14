// Creates all tables from database/schema.sql and runs small data migrations. Safe to run more than once.
import fs from 'node:fs/promises';
import { config } from '../config.js';
import { pool } from '../db.js';

// Activity rows written before localisation only have an English summary. Derive `details`
// from it so the dashboard can show them in Ukrainian too.
const SUMMARY_PATTERNS = [
  [/^created the (?:demo )?tree “(.+)”$/, (m) => ({ tree: m[1] })],
  [/^added (.+) as an? (parent|child|partner) of (.+)$/, (m) => ({ key: 'relative_added', person: m[1], relation: m[2], anchor: m[3] })],
  [/^added an? (.+) event for (.+)$/, (m) => ({ type: m[1].replace(/ /g, '_'), person: m[2] })],
  [/^added (.+)$/, (m) => ({ person: m[1] })],
  [/^updated (.+)$/, (m) => ({ person: m[1] })],
  [/^removed a relationship$/, () => ({})],
  [/^removed (.+)$/, (m) => ({ person: m[1] })],
  [/^linked two relatives$/, () => ({})],
  [/^uploaded (\d+) files$/, (m) => ({ key: 'photos_uploaded', count: Number(m[1]) })],
  [/^uploaded “(.+)”$/, (m) => ({ key: 'photo_uploaded', title: m[1] })],
  [/^restored an old photo with AI$/, () => ({})],
  [/^saved restored photo “(.+)” to the archive$/, (m) => ({ key: 'restored_saved', title: m[1] })],
  [/^invited (.+) as (editor|viewer)$/, (m) => ({ key: 'member_invited', email: m[1], role: m[2] })],
  [/^created an invitation link \((editor|viewer)\)$/, (m) => ({ key: 'link_created', role: m[1] })],
  [/^joined the tree as (editor|viewer)$/, (m) => ({ role: m[1] })],
];

async function backfillActivityDetails() {
  const { rows } = await pool.query('SELECT id, summary FROM activity WHERE details IS NULL');
  let updated = 0;
  for (const row of rows) {
    for (const [pattern, build] of SUMMARY_PATTERNS) {
      const match = row.summary.match(pattern);
      if (match) {
        await pool.query('UPDATE activity SET details = $2 WHERE id = $1', [row.id, JSON.stringify(build(match))]);
        updated += 1;
        break;
      }
    }
  }
  if (updated) console.log(`Localised ${updated} older activity entries.`);
}

const sql = await fs.readFile(config.schemaFile, 'utf8');
try {
  await pool.query(sql);
  await backfillActivityDetails();
  console.log('Database schema is up to date.');
} catch (error) {
  console.error('Could not apply schema:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
