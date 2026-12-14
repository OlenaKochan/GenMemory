// Creates a demo account with a four-generation fictional family, for presentations and testing.
// Usage: npm run db:seed          (safe to re-run: the old demo account is replaced)
// Login: demo.family@genmemory.test / demo12345
import bcrypt from 'bcrypt';
import { pool, withTransaction } from '../db.js';
import { addChild, addParent, linkPartners } from '../services/family.js';

const EMAIL = 'demo.family@genmemory.test';
const PASSWORD = 'demo12345';

// key: [firstName, lastName, gender, birth, death, birthPlace]
const PEOPLE = {
  me: ['Sofia', 'Melnyk', 'female', '2004-03-14', null, 'Lviv'],
  dad: ['Andriy', 'Melnyk', 'male', '1975-06-02', null, 'Lviv'],
  mom: ['Iryna', 'Melnyk', 'female', '1977-09-21', null, 'Ternopil'],
  brother: ['Taras', 'Melnyk', 'male', '2008-11-30', null, 'Lviv'],
  grandpaM: ['Mykola', 'Melnyk', 'male', '1948-01-17', '2019-04-03', 'Zhovkva'],
  grandmaM: ['Halyna', 'Melnyk', 'female', '1951-05-08', null, 'Zhovkva'],
  grandpaK: ['Petro', 'Kovalenko', 'male', '1949-12-12', '2015-08-20', 'Ternopil'],
  grandmaK: ['Olha', 'Kovalenko', 'female', '1952-02-25', '2021-10-11', 'Berezhany'],
  aunt: ['Natalia', 'Bondar', 'female', '1979-07-07', null, 'Lviv'],
  auntHusband: ['Oleh', 'Bondar', 'male', '1977-03-19', null, 'Kyiv'],
  cousin1: ['Maksym', 'Bondar', 'male', '2003-01-22', null, 'Kyiv'],
  cousin2: ['Daryna', 'Bondar', 'female', '2007-08-15', null, 'Kyiv'],
  uncle: ['Vasyl', 'Kovalenko', 'male', '1980-10-04', null, 'Ternopil'],
  uncleWife: ['Kateryna', 'Kovalenko', 'female', '1982-04-28', null, 'Lutsk'],
  cousin3: ['Roman', 'Kovalenko', 'male', '2010-06-09', null, 'Ternopil'],
  ggpa: ['Ivan', 'Melnyk', 'male', '1921-03-03', '1994-11-14', 'Zhovkva'],
  ggma: ['Mariia', 'Melnyk', 'female', '1925-09-09', '2003-02-01', 'Rava-Ruska'],
};

const { rows: existing } = await pool.query('SELECT id FROM users WHERE LOWER(email) = $1', [EMAIL]);
if (existing.length) {
  await pool.query('DELETE FROM trees WHERE owner_id = $1', [existing[0].id]);
  await pool.query('DELETE FROM users WHERE id = $1', [existing[0].id]);
}

await withTransaction(async (db) => {
  const hash = await bcrypt.hash(PASSWORD, 12);
  const user = (await db.query(
    `INSERT INTO users (email, password_hash, first_name, last_name, birth_date, gender)
     VALUES ($1, $2, 'Sofia', 'Melnyk', '2004-03-14', 'female') RETURNING id`, [EMAIL, hash],
  )).rows[0];
  const tree = (await db.query(
    `INSERT INTO trees (name, description, owner_id) VALUES ('Melnyk Family Tree', 'Demo family with four generations', $1) RETURNING id`,
    [user.id],
  )).rows[0];

  const id = {};
  for (const [key, [first, last, gender, birth, death, place]] of Object.entries(PEOPLE)) {
    id[key] = (await db.query(
      `INSERT INTO persons (tree_id, first_name, last_name, gender, birth_date, death_date, is_deceased, birth_place, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [tree.id, first, last, gender, birth, death, Boolean(death), place, user.id],
    )).rows[0].id;
  }
  await db.query('UPDATE trees SET root_person_id = $2 WHERE id = $1', [tree.id, id.me]);
  await db.query(`INSERT INTO tree_members (tree_id, user_id, role, person_id) VALUES ($1, $2, 'owner', $3)`, [tree.id, user.id, id.me]);

  const t = tree.id;
  const partners = (a, b, startDate) => linkPartners(db, { treeId: t, personId: id[a], partnerId: id[b], startDate });
  await partners('ggpa', 'ggma', '1946-06-15');
  await addChild(db, { treeId: t, parentId: id.ggpa, childId: id.grandpaM });
  await partners('grandpaM', 'grandmaM', '1972-05-20');
  await partners('grandpaK', 'grandmaK', '1974-09-01');
  await addChild(db, { treeId: t, parentId: id.grandpaM, childId: id.dad });
  await addChild(db, { treeId: t, parentId: id.grandpaM, childId: id.aunt });
  await addChild(db, { treeId: t, parentId: id.grandpaK, childId: id.mom });
  await addChild(db, { treeId: t, parentId: id.grandpaK, childId: id.uncle });
  await partners('dad', 'mom', '2001-08-25');
  await partners('aunt', 'auntHusband', '2001-06-30');
  await partners('uncle', 'uncleWife', '2008-07-12');
  await addChild(db, { treeId: t, parentId: id.dad, childId: id.me });
  await addParent(db, { treeId: t, childId: id.brother, parentId: id.mom });
  await addParent(db, { treeId: t, childId: id.brother, parentId: id.dad });
  await addChild(db, { treeId: t, parentId: id.aunt, childId: id.cousin1 });
  await addChild(db, { treeId: t, parentId: id.aunt, childId: id.cousin2 });
  await addChild(db, { treeId: t, parentId: id.uncle, childId: id.cousin3 });

  const events = [
    ['grandpaM', 'military', '1967-05-01', 'Kyiv', 'Served two years in the army.'],
    ['grandpaM', 'occupation', '1970-09-01', 'Lviv', 'Engineer at the bus factory.'],
    ['grandmaM', 'education', '1968-09-01', 'Lviv', 'Studied at the Pedagogical Institute.'],
    ['ggpa', 'relocation', '1946-04-10', 'Zhovkva', 'Moved the family to Zhovkva after the war.'],
    ['dad', 'graduation', '1997-06-25', 'Lviv Polytechnic', 'Degree in computer engineering.'],
    ['me', 'education', '2021-09-01', 'Lviv', 'Started university.'],
    ['me', 'hobby', null, null, 'Photography and family history.'],
  ];
  for (const [key, type, date, place, description] of events) {
    await db.query(
      `INSERT INTO events (tree_id, person_id, type, event_date, place, description, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [t, id[key], type, date, place, description, user.id],
    );
  }
  await db.query(
    `INSERT INTO activity (tree_id, user_id, action, entity_type, entity_id, summary, details)
     VALUES ($1, $2, 'tree_created', 'tree', $1, 'created the demo tree “Melnyk Family Tree”', '{"tree": "Melnyk Family Tree"}')`,
    [t, user.id],
  );
});

console.log(`Demo data created. Log in with ${EMAIL} / ${PASSWORD}`);
await pool.end();
