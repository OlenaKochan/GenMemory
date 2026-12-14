// Checks the translations: every static t('…') / translate('…') key used in src/ must exist in
// both dictionaries, and uk.js and en.js must contain the same keys.
// Run: npm run i18n:check
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const en = (await import(new URL('../src/i18n/en.js', import.meta.url))).default;
const uk = (await import(new URL('../src/i18n/uk.js', import.meta.url))).default;

const PLURAL = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);
function flatten(obj, prefix = '', out = new Set()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    const isPlural = v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every((x) => PLURAL.has(x));
    if (v && typeof v === 'object' && !Array.isArray(v) && !isPlural) flatten(v, key, out);
    else out.add(key);
  }
  return out;
}
const enKeys = flatten(en);
const ukKeys = flatten(uk);

const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== 'i18n') walk(full); } else if (/\.(jsx?|mjs)$/.test(entry.name)) files.push(full);
  }
})(root);

const used = new Map();
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/\b(?:t|tr|translate)\(\s*'([a-zA-Z0-9_.]+)'/g)) {
    if (!used.has(m[1])) used.set(m[1], path.relative(root, file));
  }
}

let problems = 0;
// Keys that are intentionally only in one language (Ukrainian in-law forms; English has no cousin endings difference).
const optional = (key) => /OfWife$|OfHusband$|^relationship\.ordinal\./.test(key);
for (const [key, file] of used) {
  if (!enKeys.has(key)) { console.log(`missing in en.js: ${key}  (${file})`); problems++; }
  if (!ukKeys.has(key)) { console.log(`missing in uk.js: ${key}  (${file})`); problems++; }
}
for (const key of enKeys) if (!ukKeys.has(key) && !optional(key)) { console.log(`only in en.js: ${key}`); problems++; }
for (const key of ukKeys) if (!enKeys.has(key) && !optional(key)) { console.log(`only in uk.js: ${key}`); problems++; }

console.log(problems ? `\n${problems} problem(s) found.` : `OK: ${used.size} keys used, ${enKeys.size} defined in each language.`);
process.exitCode = problems ? 1 : 0;
