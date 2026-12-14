// Small fetch wrapper for the GenMemory API.
// Adds the JWT and the UI language, parses JSON, applies a timeout and turns every failure
// into an ApiError with a readable, translated message. It never throws anything else.
import { getLanguage, translate } from '../i18n/index.jsx';

// API address. Default '/api': the same origin as the page (Vite proxy in development, Express in
// production), so HTTPS of the site also covers the API. Can be changed with VITE_API_URL at build time.
const API_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
const TOKEN_KEY = 'genmemory.token';
const TIMEOUT_MS = 30_000;          // normal requests
const UPLOAD_TIMEOUT_MS = 5 * 60_000; // file uploads

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields || {};
  }
}

// AuthContext registers a handler so an expired token sends the user to /auth.
let onUnauthorized = () => {};
export const setUnauthorizedHandler = (handler) => { onUnauthorized = handler; };

async function request(method, path, body, { onUploadProgress } = {}) {
  const headers = { 'Accept-Language': getLanguage() };
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;

  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  const payload = body === undefined ? undefined : isForm ? body : JSON.stringify(body);

  let response;
  try {
    // fetch() has no upload progress, so uploads that need it use XMLHttpRequest.
    response = onUploadProgress
      ? await xhrRequest(method, `${API_URL}${path}`, headers, payload, onUploadProgress)
      : await fetch(`${API_URL}${path}`, {
        method, headers, body: payload, signal: AbortSignal.timeout(isForm ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS),
      });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError';
    throw new ApiError(0, translate(timedOut ? 'errors.timeout' : 'errors.network'));
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && token) onUnauthorized(translate('errors.sessionExpired'));
    // The Vite proxy answers 502/504 when the API process is down or restarting.
    if ([502, 503, 504].includes(response.status) && !data.error) throw new ApiError(response.status, translate('errors.network'));
    throw new ApiError(response.status, data.error || translate('errors.generic'), data.details);
  }
  return data;
}

function xhrRequest(method, url, headers, body, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => resolve({
      ok: xhr.status >= 200 && xhr.status < 300,
      status: xhr.status,
      json: async () => JSON.parse(xhr.responseText),
    });
    xhr.onerror = () => reject(new Error('network'));
    xhr.ontimeout = () => reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
    xhr.send(body);
  });
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body, options) => request('POST', path, body ?? {}, options),
  put: (path, body) => request('PUT', path, body ?? {}),
  patch: (path, body) => request('PATCH', path, body ?? {}),
  delete: (path) => request('DELETE', path),
};

/** Builds a query string, skipping empty values. */
export function qs(params) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') search.set(k, v);
  });
  const s = search.toString();
  return s ? `?${s}` : '';
}
