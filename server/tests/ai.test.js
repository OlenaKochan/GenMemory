// Tests of the AI module routes (/api/restoration). The parts that need the Python AI service
// are skipped when it is not running (start it with: cd ai-service && .venv\Scripts\python main.py).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import zlib from 'node:zlib';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { pool } from '../src/db.js';
import { getServiceStatus } from '../src/services/localRestoration.js';

let server;
let base;
let token;
let treeId;
let status;
const stamp = Date.now();

async function call(method, urlPath, { body, form } = {}) {
  const res = await fetch(`${base}/api${urlPath}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  return { status: res.status, data: await res.json() };
}

/** A small grey PNG (64x64) built in code, so the test needs no image file. */
function greyPng(size = 64) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 0; // 8-bit greyscale
  const rows = Buffer.concat(Array.from({ length: size }, (_, y) => Buffer.concat([Buffer.from([0]), Buffer.alloc(size, 60 + y * 2)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const photoForm = (fields = {}) => {
  const form = new FormData();
  form.append('photo', new Blob([greyPng()], { type: 'image/png' }), 'old.png');
  for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
  return form;
};

async function waitForJob(id) {
  for (let i = 0; i < 240; i++) {
    const { data } = await call('GET', `/restoration/${id}`);
    if (data.restoration.status !== 'processing') return data.restoration;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('AI job did not finish in 4 minutes');
}

before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
  const reg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      firstName: 'Ai', lastName: 'Test', email: `ai-${stamp}@example.com`,
      password: 'secret123', confirmPassword: 'secret123', birthDate: '1990-04-12', gender: 'female',
    }),
  });
  token = (await reg.json()).token;
  treeId = (await call('POST', '/trees', { body: { name: 'AI Family' } })).data.tree.id;
  status = await getServiceStatus();
});

after(async () => {
  const { rows } = await pool.query(
    `SELECT r.original_path, r.result_path FROM restorations r JOIN users u ON u.id = r.user_id WHERE u.email = $1`,
    [`ai-${stamp}@example.com`],
  );
  const media = (await pool.query('SELECT file_path AS result_path FROM media WHERE tree_id = $1', [treeId])).rows;
  for (const r of [...rows, ...media]) for (const p of [r.original_path, r.result_path]) if (p) fs.rmSync(path.join(config.uploadsDir, path.basename(p)), { force: true });
  await pool.query('DELETE FROM trees WHERE id = $1', [treeId]);
  await pool.query(`DELETE FROM users WHERE email = $1`, [`ai-${stamp}@example.com`]);
  server.close();
  await pool.end();
});

describe('AI module', () => {
  test('status lists the operations of the AI service', async () => {
    const { status: code, data } = await call('GET', '/restoration/status');
    assert.equal(code, 200);
    assert.equal(typeof data.configured, 'boolean');
    assert.equal(typeof data.operations, 'object');
  });

  test('unknown operations are rejected', async () => {
    const { status: code } = await call('POST', '/restoration', { form: photoForm({ operation: 'teleport' }) });
    assert.ok([400, 503].includes(code));
  });

  test('analyze returns PhotoAnalyzer results and stores nothing', async (t) => {
    if (!status) return t.skip('AI service not running');
    const { status: code, data } = await call('POST', '/restoration/analyze', { form: photoForm() });
    assert.equal(code, 200);
    assert.equal(data.analysis.colorMode, 'grayscale');
    assert.equal(data.analysis.faces, 0);
    assert.ok(data.analysis.recommended.includes('colorize'));
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM restorations r JOIN users u ON u.id = r.user_id WHERE u.email = $1', [`ai-${stamp}@example.com`]);
    assert.equal(rows[0].n, 0);
  });

  test('restore: result is kept in the AI history and never added to Photos', async (t) => {
    if (!status?.operations?.restore) return t.skip('restoration model not available');
    const started = await call('POST', '/restoration', { form: photoForm({ operation: 'restore', treeId }) });
    assert.equal(started.status, 202);
    const job = await waitForJob(started.data.restoration.id);
    assert.equal(job.status, 'succeeded', job.error_message);
    assert.equal(job.operation, 'restore');
    assert.ok(Array.isArray(job.steps) && job.steps.length > 0);
    assert.ok(fs.existsSync(path.join(config.uploadsDir, path.basename(job.result_path))));
    assert.ok(fs.existsSync(path.join(config.uploadsDir, path.basename(job.original_path))), 'original is kept');

    assert.equal((await call('GET', `/trees/${treeId}/media?kind=photo`)).data.total, 0, 'nothing is added to Photos');

    // A second operation on the same photo reuses the stored original.
    const again = await call('POST', '/restoration', { form: (() => { const f = new FormData(); f.append('fromId', job.id); f.append('operation', 'restore'); return f; })() });
    assert.equal(again.status, 202);
    assert.notEqual(again.data.restoration.original_path, job.original_path, 'each job has its own copy');
    await waitForJob(again.data.restoration.id);

    assert.equal((await call('DELETE', `/restoration/${job.id}`)).status, 200);
  });

  test('sequential processing: the next operation uses the previous result, never changing it', async (t) => {
    if (!status?.operations?.restore || !status?.operations?.colorize) return t.skip('models not available');
    const form = (fields) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, String(v)); return f; };
    const restored = await waitForJob((await call('POST', '/restoration', { form: photoForm({ operation: 'restore', treeId }) })).data.restoration.id);
    assert.equal(restored.status, 'succeeded', restored.error_message);
    const resultFile = path.join(config.uploadsDir, path.basename(restored.result_path));
    const resultBytes = fs.readFileSync(resultFile);

    const started = await call('POST', '/restoration', { form: form({ fromResultId: restored.id, operation: 'colorize', treeId }) });
    assert.equal(started.status, 202);
    const colorized = await waitForJob(started.data.restoration.id);
    assert.equal(colorized.status, 'succeeded', colorized.error_message);
    assert.deepEqual(colorized.options.chain, ['restore']);
    // The input of the colorization is a copy of the restored photo, which stays unchanged.
    assert.notEqual(colorized.original_path, restored.result_path);
    assert.ok(fs.readFileSync(path.join(config.uploadsDir, path.basename(colorized.original_path))).equals(resultBytes));
    assert.ok(fs.readFileSync(resultFile).equals(resultBytes));

    // A third step continues the chain.
    const third = (await call('POST', '/restoration', { form: form({ fromResultId: colorized.id, operation: 'restore', treeId }) })).data.restoration;
    assert.deepEqual(third.options.chain, ['restore', 'colorize']);
    await waitForJob(third.id);
  });

  test('a video cannot be processed further', async () => {
    const { rows } = await pool.query(
      `INSERT INTO restorations (user_id, original_path, result_path, status, operation)
       SELECT id, '/uploads/none.png', '/uploads/none.mp4', 'succeeded', 'animate' FROM users WHERE email = $1 RETURNING id`,
      [`ai-${stamp}@example.com`],
    );
    const f = new FormData(); f.append('fromResultId', rows[0].id); f.append('operation', 'colorize');
    const { status: code } = await call('POST', '/restoration', { form: f });
    assert.ok([400, 503].includes(code));
  });
});
