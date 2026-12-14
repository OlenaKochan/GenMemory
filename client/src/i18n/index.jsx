// Minimal i18n: dictionaries per language, t('a.b', { name }) with {placeholders},
// and plurals as { one, few, many, other } objects chosen with Intl.PluralRules.
// Ukrainian is the default. The choice is kept in localStorage (before login) and in the
// user's preferences on the server (after login).
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import en from './en.js';
import uk from './uk.js';

export const LANGUAGES = [
  { code: 'uk', label: 'Українська' },
  { code: 'en', label: 'English' },
];
const DICTIONARIES = { uk, en };
const STORAGE_KEY = 'genmemory.language';
export const DEFAULT_LANGUAGE = 'uk';

const isSupported = (code) => Boolean(DICTIONARIES[code]);

function initialLanguage() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isSupported(stored)) return stored;
  } catch {
    // storage unavailable: use the default
  }
  return DEFAULT_LANGUAGE;
}

// Module-level copy so non-React code (API client, formatters) can read the language.
let current = initialLanguage();
document.documentElement.lang = current;
export const getLanguage = () => current;

function lookup(dict, key) {
  return key.split('.').reduce((node, part) => (node == null ? undefined : node[part]), dict);
}

/** Translates `key` for `lang`. Falls back to English, then to the key itself (visible in dev). */
export function translate(key, params = {}, lang = current) {
  let value = lookup(DICTIONARIES[lang], key);
  if (value === undefined) value = lookup(DICTIONARIES.en, key);
  if (value === undefined) {
    if (import.meta.env.DEV) console.warn(`Missing translation: ${key}`);
    return key;
  }
  if (Array.isArray(value)) return value; // e.g. month names
  if (typeof value === 'object') {
    const form = new Intl.PluralRules(lang).select(Number(params.count ?? 0));
    value = value[form] ?? value.other;
  }
  return String(value).replace(/\{(\w+)\}/g, (_, name) => (params[name] ?? `{${name}}`));
}

const I18nContext = createContext(null);

export function I18nProvider({ children }) {
  const [language, setLanguageState] = useState(current);

  const setLanguage = useCallback((code) => {
    if (!isSupported(code)) return;
    current = code;
    document.documentElement.lang = code;
    try { localStorage.setItem(STORAGE_KEY, code); } catch { /* not critical */ }
    setLanguageState(code);
  }, []);

  const t = useCallback((key, params) => translate(key, params, language), [language]);
  const value = useMemo(() => ({ language, setLanguage, t }), [language, setLanguage, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
