// Integration tests against the real database. Run with: npm test (PostgreSQL must be running).
// Each run registers fresh users with unique emails, so it never touches existing data.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';

let server;
let base;
const stamp = Date.now();

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

async function registerUser(name) {
  const { status, data } = await call('POST', '/auth/register', {
    body: {
      firstName: name, lastName: 'Test', email: `${name.toLowerCase()}-${stamp}@example.com`,
      password: 'secret123', confirmPassword: 'secret123', birthDate: '1990-04-12', gender: 'female',
    },
  });
  assert.equal(status, 201);
  return data;
}

before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  await pool.query(`DELETE FROM users WHERE email LIKE $1`, [`%-${stamp}@example.com`]);
  server.close();
  await pool.end();
});

describe('authentication', () => {
  test('register validates input', async () => {
    const { status, data } = await call('POST', '/auth/register', {
      body: { firstName: '', email: 'bad', password: '1', confirmPassword: '2', birthDate: '2999-01-01', gender: 'x' },
    });
    assert.equal(status, 400);
    assert.ok(data.details.email);
    assert.ok(data.details.password);
  });

  test('register, login and /me; password is never returned', async () => {
    const { token, user } = await registerUser('Alice');
    assert.ok(token);
    assert.equal(user.password_hash, undefined);
    const login = await call('POST', '/auth/login', { body: { email: user.email, password: 'secret123' } });
    assert.equal(login.status, 200);
    const wrong = await call('POST', '/auth/login', { body: { email: user.email, password: 'nope1234' } });
    assert.equal(wrong.status, 401);
    const me = await call('GET', '/auth/me', { token: login.data.token });
    assert.equal(me.data.user.email, user.email);
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [user.id]);
    assert.match(rows[0].password_hash, /^\$2[aby]\$/); // bcrypt hash
  });

  test('protected routes require a token', async () => {
    assert.equal((await call('GET', '/trees')).status, 401);
    assert.equal((await call('GET', '/trees', { token: 'garbage' })).status, 401);
  });
});

describe('localisation and error handling', () => {
  test('error messages follow Accept-Language', async () => {
    const body = JSON.stringify({ email: 'nobody@example.com', password: 'wrongpass' });
    const headers = (lang) => ({ 'Content-Type': 'application/json', 'Accept-Language': lang });
    const uk = await (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: headers('uk'), body })).json();
    const en = await (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: headers('en'), body })).json();
    assert.equal(en.error, 'Incorrect email or password.');
    assert.equal(uk.error, 'Неправильна електронна пошта або пароль.');
  });

  test('every user-facing server message has a Ukrainian translation', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { translateMessage } = await import('../src/i18n.js');
    const srcDir = new URL('../src/', import.meta.url);
    const missing = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) { if (entry.name !== 'scripts') walk(full); continue; }
        if (!full.endsWith('.js') || entry.name === 'i18n.js') continue;
        const src = fs.readFileSync(full, 'utf8');
        const pattern = /(?:(?:badRequest|notFound|conflict|forbidden|unauthorized)\(|HttpError\(\d+,|message:|message =|\.min\(\d+,|\.max\(\d+,|\.email\(|\.regex\(\/[^/]+\/,|\.refine\(\w+,|\? |: |^\s+)\s*'([A-Z][^']+\.)'/gm;
        for (const m of src.matchAll(pattern)) {
          if (translateMessage(m[1], 'uk') === m[1]) missing.push(`${entry.name}: ${m[1]}`);
        }
      }
    };
    walk(srcDir.pathname.replace(/^\/([A-Z]:)/, '$1'));
    assert.deepEqual(missing, []);
  });

  test('broken JSON gets a readable 400, not a crash', async () => {
    const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.equal(res.status, 400);
    assert.ok((await res.json()).error);
  });
});

describe('family relationships', () => {
  let token;
  let treeId;
  let me;

  before(async () => {
    ({ token } = await registerUser('Bob'));
    const { data } = await call('POST', '/trees', { token, body: { name: 'Test Family' } });
    treeId = data.tree.id;
    me = data.tree.root_person_id;
  });

  const addRelative = (personId, relation, person, extra = {}) =>
    call('POST', `/persons/${personId}/relatives`, { token, body: { relation, person, ...extra } });

  test('adding a child to a parent with one partner links both parents', async () => {
    const father = (await addRelative(me, 'parent', { firstName: 'Father', gender: 'male', birthDate: '1960-01-01' })).data.person;
    const mother = await addRelative(me, 'parent', { firstName: 'Mother', gender: 'female', birthDate: '1962-01-01' });
    assert.equal(mother.status, 201);
    // Second parent was linked as partner of the first automatically.
    assert.equal(mother.data.relations.length, 2);

    const sibling = await addRelative(father.id, 'child', { firstName: 'Sister', gender: 'female', birthDate: '1993-01-01' });
    assert.equal(sibling.status, 201);
    assert.equal(sibling.data.relations.length, 2, 'child connected to father and mother');

    const profile = await call('GET', `/persons/${me}`, { token });
    assert.equal(profile.data.relatives.parents.length, 2);
    assert.equal(profile.data.relatives.siblings.length, 1, 'sibling inferred from shared parents');
    assert.equal(profile.data.relatives.siblings[0].full_sibling, true);
  });

  test('deceased people can be added and edited (regression: duplicate is_deceased column)', async () => {
    const created = await call('POST', `/trees/${treeId}/persons`, {
      token, body: { firstName: 'Ancestor', isDeceased: true, birthDate: '1930-01-01', deathDate: '2000-01-01' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(created.data.person.is_deceased, true);
    const edited = await call('PATCH', `/persons/${created.data.person.id}`, {
      token, body: { firstName: 'Ancestor', isDeceased: true, deathDate: '2001-02-03', biography: 'Updated' },
    });
    assert.equal(edited.status, 200, JSON.stringify(edited.data));
    assert.equal(edited.data.person.death_date, '2001-02-03');
  });

  test('siblings cannot be added directly', async () => {
    const res = await addRelative(me, 'sibling', { firstName: 'X' });
    assert.equal(res.status, 400);
  });

  test('a third parent is rejected', async () => {
    const res = await addRelative(me, 'parent', { firstName: 'Third' });
    assert.equal(res.status, 400);
  });

  test('cycles and impossible dates are rejected', async () => {
    const child = (await addRelative(me, 'child', { firstName: 'Kid', birthDate: '2020-01-01' }, { otherParentId: null })).data.person;
    // Making my child my parent's parent would create a loop.
    const profile = await call('GET', `/persons/${me}`, { token });
    const father = profile.data.relatives.parents[0];
    const loop = await call('POST', `/persons/${father.id}/relatives`, { token, body: { relation: 'parent', existingPersonId: child.id } });
    assert.equal(loop.status, 400);
    // Parent younger than child
    const young = await addRelative(me, 'child', { firstName: 'Old', birthDate: '1950-01-01' });
    assert.equal(young.status, 400);
    // Duplicate relation
    const dup = await call('POST', `/persons/${me}/relatives`, { token, body: { relation: 'child', existingPersonId: child.id } });
    assert.equal(dup.status, 409);
  });

  test('viewers cannot edit and outsiders cannot read', async () => {
    const outsider = await registerUser('Carol');
    assert.equal((await call('GET', `/trees/${treeId}/graph`, { token: outsider.token })).status, 404);

    const inv = await call('POST', `/trees/${treeId}/invitations`, { token, body: { role: 'viewer' } });
    assert.equal(inv.data.invitation.status, 'active');
    const accept = await call('POST', `/invitations/token/${inv.data.invitation.token}/accept`, { token: outsider.token });
    assert.equal(accept.status, 200);
    assert.equal((await call('GET', `/trees/${treeId}/graph`, { token: outsider.token })).status, 200);
    const edit = await call('PATCH', `/persons/${me}`, { token: outsider.token, body: { firstName: 'Hacked' } });
    assert.equal(edit.status, 403);
  });

  test('stats count generations', async () => {
    const { data } = await call('GET', `/trees/${treeId}/stats`, { token });
    assert.equal(data.stats.generations, 3);
  });
});
