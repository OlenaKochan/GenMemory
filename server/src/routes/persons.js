// People in a tree: create, profile (with relatives, events, media), edit, delete, avatar,
// adding relatives with the family rules, and their life events.
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { fileUrl, removeUpload, uploadImages } from '../middleware/upload.js';
import { validate } from '../middleware/errorHandler.js';
import { assertTreeRole, loadWithAccess } from '../services/access.js';
import { fullName, logActivity } from '../services/activity.js';
import { addChild, addParent, addPartner } from '../services/family.js';
import { badRequest, GENDERS, idParam, optionalDate, optionalText } from '../utils.js';

const router = Router();
router.use(requireAuth);

const personFields = {
  firstName: z.string().trim().min(1, 'First name is required.').max(100),
  lastName: optionalText(100),
  maidenName: optionalText(100),
  gender: z.enum(GENDERS).optional(),
  birthDate: optionalDate,
  birthPlace: optionalText(255),
  deathDate: optionalDate,
  deathPlace: optionalText(255),
  isDeceased: z.boolean().optional(),
  biography: optionalText(10000),
  extraInfo: optionalText(5000),
};

const datesInOrder = (p) => !p.birthDate || !p.deathDate || p.deathDate >= p.birthDate;
const notInFuture = (p) => {
  const today = new Date().toISOString().slice(0, 10);
  return (!p.birthDate || p.birthDate <= today) && (!p.deathDate || p.deathDate <= today);
};
const dateRules = (schema) =>
  schema
    .refine(datesInOrder, { path: ['deathDate'], message: 'Date of death must be after date of birth.' })
    .refine(notInFuture, { path: ['birthDate'], message: 'Dates cannot be in the future.' });

const createSchema = dateRules(z.object(personFields));
const updateSchema = dateRules(z.object(personFields).partial());

const relativeSchema = z.object({
  relation: z.enum(['parent', 'child', 'partner'], {
    message: 'You can add a parent, a child or a partner. Siblings appear automatically from shared parents.',
  }),
  // Either link an existing person…
  existingPersonId: idParam.optional(),
  // …or create a new one.
  person: z.object(personFields).optional(),
  // For children: the second parent (null = single parent, omitted = automatic).
  otherParentId: idParam.nullable().optional(),
  // For partners: also make them a parent of this person's single-parent children.
  shareChildren: z.boolean().optional(),
  partnerType: z.enum(['married', 'partner', 'divorced']).optional(),
}).refine((d) => d.existingPersonId || d.person, { message: 'Choose an existing person or enter a new one.' });

/** Maps validated camelCase input to DB columns. */
function toColumns(input) {
  const map = {
    firstName: 'first_name', lastName: 'last_name', maidenName: 'maiden_name', gender: 'gender',
    birthDate: 'birth_date', birthPlace: 'birth_place', deathDate: 'death_date', deathPlace: 'death_place',
    isDeceased: 'is_deceased', biography: 'biography', extraInfo: 'extra_info',
  };
  // A known date of death always means deceased. Set it here, once: adding a second
  // is_deceased column caused "multiple assignments to same column" when the form also sent isDeceased.
  const values = input.deathDate ? { ...input, isDeceased: true } : input;
  return Object.entries(values)
    .filter(([key, value]) => key in map && value !== undefined)
    .map(([key, value]) => [map[key], value]);
}

async function insertPerson(db, treeId, userId, input) {
  const cols = toColumns(input);
  const names = ['tree_id', 'created_by', ...cols.map(([c]) => c)];
  const values = [treeId, userId, ...cols.map(([, v]) => v)];
  const placeholders = values.map((_, i) => `$${i + 1}`);
  const { rows } = await db.query(
    `INSERT INTO persons (${names.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`,
    values,
  );
  return rows[0];
}

router.post('/trees/:treeId/persons', validate(createSchema), async (req, res) => {
  const treeId = idParam.parse(req.params.treeId);
  await assertTreeRole(req.user.id, treeId, 'editor');
  const person = await insertPerson({ query }, treeId, req.user.id, req.body);
  await logActivity({ treeId, userId: req.user.id, action: 'person_added', entityType: 'person', entityId: person.id, summary: `added ${fullName(person)}`, details: { person: fullName(person) } });
  res.status(201).json({ person });
});

/** Full profile: person, close relatives, events and media. */
router.get('/persons/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { row: person, role } = await loadWithAccess('persons', id, req.user.id, 'viewer', 'This person');

  const relativeColumns = `p.id, p.first_name, p.last_name, p.gender, p.birth_date, p.death_date, p.is_deceased, p.avatar_url`;
  const [parents, children, partners, siblings, events, media] = await Promise.all([
    query(`SELECT ${relativeColumns}, r.subtype FROM relations r JOIN persons p ON p.id = r.person1_id
            WHERE r.type = 'parent_child' AND r.person2_id = $1 ORDER BY p.birth_date NULLS LAST`, [id]),
    query(`SELECT ${relativeColumns}, r.subtype FROM relations r JOIN persons p ON p.id = r.person2_id
            WHERE r.type = 'parent_child' AND r.person1_id = $1 ORDER BY p.birth_date NULLS LAST`, [id]),
    query(`SELECT ${relativeColumns}, r.subtype, r.start_date, r.id AS relation_id FROM relations r
             JOIN persons p ON p.id = CASE WHEN r.person1_id = $1 THEN r.person2_id ELSE r.person1_id END
            WHERE r.type = 'partner' AND (r.person1_id = $1 OR r.person2_id = $1)`, [id]),
    // Siblings are derived: people who share at least one parent.
    query(`SELECT ${relativeColumns},
                  COUNT(*) = (SELECT COUNT(*) FROM relations x WHERE x.type = 'parent_child' AND x.person2_id = $1)
                  AND COUNT(*) = (SELECT COUNT(*) FROM relations y WHERE y.type = 'parent_child' AND y.person2_id = p.id)
                  AS full_sibling
             FROM relations mine
             JOIN relations theirs ON theirs.person1_id = mine.person1_id AND theirs.type = 'parent_child'
             JOIN persons p ON p.id = theirs.person2_id
            WHERE mine.type = 'parent_child' AND mine.person2_id = $1 AND theirs.person2_id <> $1
            GROUP BY p.id ORDER BY p.birth_date NULLS LAST`, [id]),
    query('SELECT * FROM events WHERE person_id = $1 ORDER BY event_date NULLS LAST, id', [id]),
    query(`SELECT DISTINCT m.* FROM media m LEFT JOIN photo_tags t ON t.media_id = m.id
            WHERE m.person_id = $1 OR t.person_id = $1 ORDER BY m.created_at DESC`, [id]),
  ]);

  res.json({
    person,
    role,
    relatives: {
      parents: parents.rows,
      children: children.rows,
      partners: partners.rows,
      siblings: siblings.rows,
    },
    events: events.rows,
    media: media.rows,
  });
});

router.patch('/persons/:id', validate(updateSchema), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { row: before } = await loadWithAccess('persons', id, req.user.id, 'editor', 'This person');
  const cols = toColumns(req.body);
  if (cols.length === 0) return res.json({ person: before });

  const merged = { birthDate: before.birth_date, deathDate: before.death_date, ...req.body };
  if (!datesInOrder(merged)) throw badRequest('Date of death must be after date of birth.');

  const sets = cols.map(([c], i) => `${c} = $${i + 2}`);
  const { rows } = await query(
    `UPDATE persons SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 RETURNING *`,
    [id, ...cols.map(([, v]) => v)],
  );
  await logActivity({ treeId: before.tree_id, userId: req.user.id, action: 'person_updated', entityType: 'person', entityId: id, summary: `updated ${fullName(rows[0])}`, details: { person: fullName(rows[0]) } });
  res.json({ person: rows[0] });
});

router.delete('/persons/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { row } = await loadWithAccess('persons', id, req.user.id, 'editor', 'This person');
  const tree = (await query('SELECT root_person_id FROM trees WHERE id = $1', [row.tree_id])).rows[0];
  if (tree.root_person_id === id) {
    throw badRequest('This person is the centre of the tree. Choose another root person before deleting.');
  }
  await query('DELETE FROM persons WHERE id = $1', [id]);
  removeUpload(row.avatar_url);
  await logActivity({ treeId: row.tree_id, userId: req.user.id, action: 'person_deleted', entityType: 'person', entityId: id, summary: `removed ${fullName(row)}`, details: { person: fullName(row) } });
  res.json({ ok: true });
});

router.post('/persons/:id/avatar', uploadImages.single('avatar'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  if (!req.file) throw badRequest('Choose an image to upload.');
  const { row } = await loadWithAccess('persons', id, req.user.id, 'editor', 'This person');
  const { rows } = await query(
    'UPDATE persons SET avatar_url = $2, updated_at = now() WHERE id = $1 RETURNING *',
    [id, fileUrl(req.file.filename)],
  );
  removeUpload(row.avatar_url);
  res.json({ person: rows[0] });
});

/** Adds a parent, child or partner (new or existing person) with all family rules applied. */
router.post('/persons/:id/relatives', validate(relativeSchema), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { row: anchor } = await loadWithAccess('persons', id, req.user.id, 'editor', 'This person');
  const treeId = anchor.tree_id;
  const b = req.body;

  const result = await withTransaction(async (db) => {
    const relative = b.existingPersonId
      ? (await db.query('SELECT * FROM persons WHERE id = $1 AND tree_id = $2', [b.existingPersonId, treeId])).rows[0]
      : await insertPerson(db, treeId, req.user.id, b.person);
    if (!relative) throw badRequest('The selected person is not in this tree.');

    let relations;
    if (b.relation === 'parent') {
      relations = await addParent(db, { treeId, childId: id, parentId: relative.id });
    } else if (b.relation === 'child') {
      relations = await addChild(db, { treeId, parentId: id, childId: relative.id, otherParentId: b.otherParentId });
    } else {
      relations = await addPartner(db, {
        treeId, personId: id, partnerId: relative.id, shareChildren: b.shareChildren, subtype: b.partnerType,
      });
    }
    return { person: relative, relations };
  });

  const label = { parent: 'a parent', child: 'a child', partner: 'a partner' }[b.relation];
  await logActivity({
    treeId, userId: req.user.id, action: 'person_added', entityType: 'person', entityId: result.person.id,
    summary: `added ${fullName(result.person)} as ${label} of ${fullName(anchor)}`,
    details: { key: 'relative_added', person: fullName(result.person), relation: b.relation, anchor: fullName(anchor) },
  });
  res.status(201).json(result);
});

// ----- life events (always belong to one person; listed by GET /persons/:id) -----

// Fixed list shared with the client (see client/src/lib/eventTypes.js).
const EVENT_TYPES = [
  'birth', 'baptism', 'education', 'immigration', 'occupation', 'death', 'burial', 'twin', 'relationship',
  'elections', 'retirement', 'property', 'reunion', 'award', 'military', 'hospitalization', 'demobilization',
  'name_day', 'achievement', 'emigration', 'graduation', 'will', 'hobby', 'crime', 'name_change', 'comment',
  'cremation', 'idols', 'spoken_language', 'residence', 'nationality', 'description', 'personality',
  'relocation', 'politics', 'settlement', 'naturalization', 'communion', 'religion', 'employer',
  'miscellaneous', 'sports', 'favorite_music', 'favorite_food', 'favorite_movies', 'favorite_books',
  'favorite_restaurants', 'academic_degree', 'illness', 'church', 'incidents', 'membership', 'id_number',
  'marriage', 'divorce', 'engagement',
];

const eventSchema = z.object({
  type: z.enum(EVENT_TYPES, { message: 'Choose an event type.' }),
  eventDate: optionalDate,
  place: optionalText(255),
  description: optionalText(5000),
});

router.post('/persons/:id/events', validate(eventSchema), async (req, res) => {
  const personId = idParam.parse(req.params.id);
  const { row: person } = await loadWithAccess('persons', personId, req.user.id, 'editor', 'This person');
  const b = req.body;
  const { rows } = await query(
    `INSERT INTO events (tree_id, person_id, type, event_date, place, description, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [person.tree_id, personId, b.type, b.eventDate ?? null, b.place ?? null, b.description ?? null, req.user.id],
  );
  await logActivity({
    treeId: person.tree_id, userId: req.user.id, action: 'event_added', entityType: 'event', entityId: rows[0].id,
    summary: `added a ${b.type.replace(/_/g, ' ')} event for ${fullName(person)}`,
    details: { type: b.type, person: fullName(person) },
  });
  res.status(201).json({ event: rows[0] });
});

router.patch('/events/:id', validate(eventSchema.partial()), async (req, res) => {
  const id = idParam.parse(req.params.id);
  await loadWithAccess('events', id, req.user.id, 'editor', 'This event');
  const b = req.body;
  const { rows } = await query(
    `UPDATE events SET
       type        = COALESCE($2, type),
       event_date  = CASE WHEN $3::boolean THEN $4::date ELSE event_date END,
       place       = CASE WHEN $5::boolean THEN $6 ELSE place END,
       description = CASE WHEN $7::boolean THEN $8 ELSE description END,
       updated_at  = now()
     WHERE id = $1 RETURNING *`,
    [id, b.type ?? null, b.eventDate !== undefined, b.eventDate ?? null, b.place !== undefined, b.place ?? null,
      b.description !== undefined, b.description ?? null],
  );
  res.json({ event: rows[0] });
});

router.delete('/events/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  await loadWithAccess('events', id, req.user.id, 'editor', 'This event');
  await query('DELETE FROM events WHERE id = $1', [id]);
  res.json({ ok: true });
});

export default router;
