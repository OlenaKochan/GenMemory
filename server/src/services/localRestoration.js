// Client for the local Python AI service (FastAPI, see /ai-service).
// Free and offline: no external API, no keys. The browser never talks to the service directly.
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';

/** Operations of the AI module: id -> Python endpoint and result type. */
export const OPERATIONS = {
  restore: { endpoint: '/restore', extension: '.png', mimeType: 'image/png' },
  colorize: { endpoint: '/colorize', extension: '.png', mimeType: 'image/png' },
  restore_colorize: { endpoint: '/restore-colorize', extension: '.png', mimeType: 'image/png' },
  animate: { endpoint: '/animate', extension: '.mp4', mimeType: 'video/mp4' },
};

// CPU processing can take minutes (animation renders every frame).
const TIMEOUT_MS = { restore: 5 * 60_000, colorize: 5 * 60_000, restore_colorize: 8 * 60_000, animate: 15 * 60_000 };

/** Health of the Python service: null when it is not running. */
export async function getServiceStatus() {
  try {
    const response = await fetch(`${config.restorationServiceUrl}/health`, { signal: AbortSignal.timeout(2000) });
    if (!response.ok) return null;
    return await response.json(); // { ok, device, operations: {restore: true, ...}, animationModes: [...] }
  } catch {
    return null;
  }
}

function imageForm(data, mimeType, fileName, fields = {}) {
  const form = new FormData();
  form.append('image', new Blob([data], { type: mimeType }), fileName);
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return form;
}

function serviceError(status, body) {
  const err = new Error(`AI service ${status}: ${body.detail || body.error || 'error'}`);
  err.code = { 400: 'BAD_IMAGE', 422: 'NO_FACE', 503: 'MODEL_MISSING' }[status] || 'FAILED';
  return err;
}

async function post(endpoint, form, timeoutMs) {
  let response;
  try {
    response = await fetch(`${config.restorationServiceUrl}${endpoint}`, {
      method: 'POST', body: form, signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const err = new Error(`AI service unreachable: ${error.message}`);
    err.code = error.name === 'TimeoutError' ? 'TIMEOUT' : 'UNAVAILABLE';
    throw err;
  }
  if (!response.ok) throw serviceError(response.status, await response.json().catch(() => ({})));
  return response;
}

/** PhotoAnalyzer: colour/B&W, faces, resolution and quality of an image buffer. */
export async function analyzeImage(data, mimeType, fileName) {
  const response = await post('/analyze', imageForm(data, mimeType, fileName), 60_000);
  return response.json();
}

const parseHeader = (value, fallback) => {
  try { return value ? JSON.parse(value) : fallback; } catch { return fallback; }
};

/**
 * Runs one operation on a local image file.
 * Returns { buffer, extension, mimeType, steps, analysis, seconds }.
 */
export async function processImage(operation, localPath, mimeType, { mode } = {}) {
  const op = OPERATIONS[operation];
  const data = await fs.readFile(localPath);
  const fields = operation === 'animate' ? { mode } : {};
  const response = await post(op.endpoint, imageForm(data, mimeType, path.basename(localPath), fields), TIMEOUT_MS[operation]);
  return {
    buffer: Buffer.from(await response.arrayBuffer()),
    extension: op.extension,
    mimeType: op.mimeType,
    steps: parseHeader(response.headers.get('x-genmemory-steps'), []),
    analysis: parseHeader(response.headers.get('x-genmemory-analysis'), null),
    seconds: Number(response.headers.get('x-genmemory-seconds')) || null,
  };
}
