// Display helpers: names, dates, genders, files, activity texts and "continue where you left off".
// Text follows the selected language (see i18n).
import { translate } from '../i18n/index.jsx';

export const fullName = (p) => (p ? [p.first_name, p.last_name].filter(Boolean).join(' ') : '');

export const initials = (p) =>
  ((p?.first_name?.[0] || '') + (p?.last_name?.[0] || '')).toUpperCase() || '?';

/** '1987-05-05' → '5 May 1987' / '5 трав. 1987'. Works on plain date strings, so no time-zone shifts. */
export function formatDate(value) {
  if (!value) return '';
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
  if (!y) return '';
  const months = translate('date.months');
  return `${d} ${months[m - 1]} ${y}`;
}

export const year = (value) => (value ? String(value).slice(0, 4) : '');

/** '1932 – 2012', 'b. 1987' / 'нар. 1987', or ''. */
export function lifeSpan(p) {
  const born = year(p.birth_date);
  const died = year(p.death_date);
  if (born && died) return `${born} – ${died}`;
  if (died) return translate('date.died', { year: died });
  if (born) return translate('date.born', { year: born });
  return isDeceased(p) ? translate('date.deceased') : '';
}

export const isDeceased = (p) => Boolean(p?.is_deceased || p?.death_date);

export function age(p) {
  if (!p?.birth_date) return null;
  const end = p.death_date ? new Date(p.death_date) : new Date();
  const birth = new Date(p.birth_date);
  let years = end.getFullYear() - birth.getFullYear();
  const beforeBirthday = end.getMonth() < birth.getMonth()
    || (end.getMonth() === birth.getMonth() && end.getDate() < birth.getDate());
  if (beforeBirthday) years -= 1;
  return years;
}

/** "3 minutes ago" / "3 хв тому", "yesterday", "12 Mar 2026". */
export function timeAgo(value) {
  const seconds = (Date.now() - new Date(value).getTime()) / 1000;
  if (seconds < 60) return translate('date.justNow');
  if (seconds < 3600) return translate('date.minutesAgo', { count: Math.floor(seconds / 60) });
  if (seconds < 86400) return translate('date.hoursAgo', { count: Math.floor(seconds / 3600) });
  if (seconds < 172800) return translate('date.yesterday');
  if (seconds < 604800) return translate('date.daysAgo', { count: Math.floor(seconds / 86400) });
  return formatDate(new Date(value).toISOString());
}

export const GENDERS = ['male', 'female', 'other', 'unspecified'];
export const genderLabel = (gender) => translate(`gender.${gender || 'unspecified'}`);
/** Options for gender <select>s in the current language. */
export const genderOptions = () => GENDERS.map((value) => ({ value, label: genderLabel(value) }));

export const todayIso = () => new Date().toISOString().slice(0, 10);

/** Turns '' into null for optional API fields. */
export const emptyToNull = (obj) =>
  Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, v === '' ? null : v]));

const MEDIA_KINDS = ['photo', 'document', 'family_record', 'certificate', 'other'];
/** Media type options for <select>s in the current language. */
export const mediaKindOptions = () => MEDIA_KINDS.map((value) => ({ value, label: translate(`media.kinds.${value}`) }));

/** True for media rows that are images (photos), false for PDFs. */
export const isImage = (m) => Boolean(m.mime_type?.startsWith('image/'));

/**
 * A dashboard activity row in the current language. New rows carry `details` (names, types,
 * roles); rows created before localisation only have an English `summary`, which is shown as is.
 */
export function activityText(a) {
  const d = a.details;
  if (!d) return a.summary;
  const params = { ...d };
  if (d.type) params.type = translate(`events.types.${d.type}`);
  if (d.role) params.role = translate(`roles.${d.role}`);
  if (d.relation) params.relation = translate(`activity.relationAs.${d.relation}`);
  const key = d.key || a.action;
  const text = translate(`activity.${key}`, params);
  return text === `activity.${key}` ? a.summary : text;
}

// "Continue where you left off": pages record the last meaningful place the user visited.
// The label is stored as an i18n key + params, so it is shown in the current language.
const LAST_VISIT_KEY = 'genmemory.lastVisit';

export function rememberVisit(path, labelKey, params = {}) {
  try {
    localStorage.setItem(LAST_VISIT_KEY, JSON.stringify({ path, labelKey, params, at: new Date().toISOString() }));
  } catch {
    // storage unavailable (private mode) — the feature simply stays empty
  }
}

export function lastVisit() {
  try {
    return JSON.parse(localStorage.getItem(LAST_VISIT_KEY));
  } catch {
    return null;
  }
}
