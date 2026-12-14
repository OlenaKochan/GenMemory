// Multi-tree access: one user, many tree memberships. Runs against the real database.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';

let server;
let base;
const stamp = `${Date.now()}mt`;

async function call(method, path, token, body) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

async function register(name) {
  const email = `${name.toLowerCase()}-${stamp}@example.com`;
  const { data } = await call('POST', '/auth/register', null, {
    firstName: name, lastName: 'Test', email, password: 'secret123', confirmPassword: 'secret123', birthDate: '1990-01-01', gender: 'other',
  });
  return { token: data.token, email, id: data.user.id };
}

const createTree = async (user, name) => (await call('POST', '/trees', user.token, { name })).data.tree;
const invite = async (owner, treeId, email, role) => (await call('POST', `/trees/${treeId}/invitations`, owner.token, { email, role })).data.invitation;
const myTrees = async (user) => (await call('GET', '/trees', user.token)).data.trees;

let olena; let ivan; let maria; let petro;
let ownTree; let petrenko; let kovalenko; let bondar;

before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
  [olena, ivan, maria, petro] = await Promise.all(['Olena', 'Ivan', 'Maria', 'Petro'].map(register));
  // 1. Olena creates her own tree and adds a person to it.
  ownTree = await createTree(olena, 'My Family');
  await call('POST', `/trees/${ownTree.id}/persons`, olena.token, { firstName: 'Grandma' });
  petrenko = await createTree(ivan, 'Petrenko Family');
  kovalenko = await createTree(maria, 'Kovalenko Family');
  bondar = await createTree(petro, 'Bondar Family');
});

after(async () => {
  await pool.query('DELETE FROM users WHERE email LIKE $1', [`%-${stamp}@example.com`]);
  server.close();
  await pool.end();
});

test('2–5. incoming invitation is listed; accepting keeps the own tree', async () => {
  await invite(ivan, petrenko.id, olena.email, 'editor');
  const incoming = (await call('GET', '/invitations/incoming', olena.token)).data.invitations;
  assert.equal(incoming.length, 1);
  assert.equal(incoming[0].tree_name, 'Petrenko Family');
  assert.equal(incoming[0].inviter_first_name, 'Ivan');
  assert.equal(incoming[0].role, 'editor');

  const accepted = await call('POST', `/invitations/${incoming[0].id}/accept`, olena.token);
  assert.equal(accepted.status, 200);

  const trees = await myTrees(olena);
  assert.deepEqual(trees.map((t) => [t.name, t.role]), [['My Family', 'owner'], ['Petrenko Family', 'editor']]);
  assert.equal(trees.find((t) => t.name === 'Petrenko Family').owner_first_name, 'Ivan');
  assert.equal((await call('GET', '/invitations/incoming', olena.token)).data.invitations.length, 0);
});

test('6–7. in the invited tree Olena works as an editor, but cannot manage the tree', async () => {
  const added = await call('POST', `/trees/${petrenko.id}/persons`, olena.token, { firstName: 'Added by editor' });
  assert.equal(added.status, 201);
  assert.equal((await call('PATCH', `/trees/${petrenko.id}`, olena.token, { name: 'Renamed' })).status, 403);
  assert.equal((await call('DELETE', `/trees/${petrenko.id}`, olena.token)).status, 403);
  assert.equal((await call('POST', `/trees/${petrenko.id}/invitations`, olena.token, { role: 'editor' })).status, 400);
});

test('8–9. her own tree and its data are unchanged', async () => {
  const graph = (await call('GET', `/trees/${ownTree.id}/graph`, olena.token)).data;
  assert.deepEqual(graph.persons.map((p) => p.first_name).sort(), ['Grandma', 'Olena']);
  const own = (await myTrees(olena)).find((t) => t.id === ownTree.id);
  assert.equal(own.role, 'owner');
});

test('10. a second and third invitation add trees instead of replacing them', async () => {
  const viaEmail = await invite(maria, kovalenko.id, olena.email, 'viewer');
  await call('POST', `/invitations/${viaEmail.id}/accept`, olena.token);
  const link = await invite(petro, bondar.id, '', 'viewer'); // open link, accepted by token
  assert.equal((await call('POST', `/invitations/token/${link.token}/accept`, olena.token)).status, 200);
  const trees = await myTrees(olena);
  assert.deepEqual(trees.map((t) => t.name), ['My Family', 'Bondar Family', 'Kovalenko Family', 'Petrenko Family']);
});

test('11. declining gives no access, and a declined invitation cannot be accepted later', async () => {
  const other = await createTree(maria, 'Second Kovalenko Tree');
  const inv = await invite(maria, other.id, olena.email, 'editor');
  assert.equal((await call('POST', `/invitations/${inv.id}/decline`, olena.token)).status, 200);
  assert.equal((await call('GET', `/trees/${other.id}/graph`, olena.token)).status, 404);
  assert.ok(!(await myTrees(olena)).some((t) => t.id === other.id));
  assert.equal((await call('POST', `/invitations/${inv.id}/accept`, olena.token)).status, 400);
});

test('12. a viewer cannot perform editor or owner actions', async () => {
  const graph = (await call('GET', `/trees/${kovalenko.id}/graph`, olena.token)).data;
  assert.ok(graph.persons.length >= 1);
  const someone = graph.persons[0].id;
  assert.equal((await call('POST', `/trees/${kovalenko.id}/persons`, olena.token, { firstName: 'X' })).status, 403);
  assert.equal((await call('PATCH', `/persons/${someone}`, olena.token, { firstName: 'X' })).status, 403);
  assert.equal((await call('POST', `/persons/${someone}/events`, olena.token, { type: 'hobby' })).status, 403);
  assert.equal((await call('DELETE', `/persons/${someone}`, olena.token)).status, 403);
});

test('invitations addressed to someone else cannot be seen or used by id', async () => {
  const inv = await invite(ivan, petrenko.id, maria.email, 'viewer');
  assert.ok(!(await call('GET', '/invitations/incoming', petro.token)).data.invitations.some((i) => i.id === inv.id));
  assert.equal((await call('POST', `/invitations/${inv.id}/accept`, petro.token)).status, 404);
  assert.equal((await call('POST', `/invitations/${inv.id}/decline`, petro.token)).status, 404);
  const link = await invite(ivan, petrenko.id, '', 'viewer');
  assert.equal((await call('POST', `/invitations/${link.id}/accept`, petro.token)).status, 404, 'open links need the token');
});
