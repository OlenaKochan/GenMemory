-- GenMemory database schema (PostgreSQL 14+)
-- Run with: psql -d genmemory -f schema.sql   (or `npm run db:init` in /server)

BEGIN;

CREATE TABLE IF NOT EXISTS users (
    id             SERIAL PRIMARY KEY,
    email          VARCHAR(255) NOT NULL,
    password_hash  VARCHAR(255) NOT NULL,
    first_name     VARCHAR(100) NOT NULL,
    last_name      VARCHAR(100) NOT NULL,
    birth_date     DATE NOT NULL,
    gender         VARCHAR(20)  NOT NULL CHECK (gender IN ('male', 'female', 'other', 'unspecified')),
    biography      TEXT,
    avatar_url     VARCHAR(500),
    preferences    JSONB NOT NULL DEFAULT '{}'::jsonb,
    -- Incremented on "log out everywhere"; tokens carry the version they were issued with.
    token_version  INTEGER NOT NULL DEFAULT 0,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS trees (
    id              SERIAL PRIMARY KEY,
    name            VARCHAR(150) NOT NULL,
    description     TEXT,
    owner_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    root_person_id  INTEGER,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS persons (
    id            SERIAL PRIMARY KEY,
    tree_id       INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
    first_name    VARCHAR(100) NOT NULL,
    last_name     VARCHAR(100),
    maiden_name   VARCHAR(100),
    gender        VARCHAR(20) NOT NULL DEFAULT 'unspecified'
                  CHECK (gender IN ('male', 'female', 'other', 'unspecified')),
    birth_date    DATE,
    birth_place   VARCHAR(255),
    death_date    DATE,
    death_place   VARCHAR(255),
    is_deceased   BOOLEAN NOT NULL DEFAULT false,
    biography     TEXT,
    avatar_url    VARCHAR(500),
    extra_info    TEXT,
    created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (death_date IS NULL OR birth_date IS NULL OR death_date >= birth_date)
);
CREATE INDEX IF NOT EXISTS persons_tree_idx ON persons (tree_id);

ALTER TABLE trees DROP CONSTRAINT IF EXISTS trees_root_person_fk;
ALTER TABLE trees ADD CONSTRAINT trees_root_person_fk
    FOREIGN KEY (root_person_id) REFERENCES persons(id) ON DELETE SET NULL;

-- Which users can access a tree, with which role, and their personal view settings.
CREATE TABLE IF NOT EXISTS tree_members (
    tree_id        INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role           VARCHAR(20) NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
    person_id      INTEGER REFERENCES persons(id) ON DELETE SET NULL, -- "this is me" in the tree
    tree_settings  JSONB NOT NULL DEFAULT '{}'::jsonb,
    joined_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tree_id, user_id)
);
CREATE INDEX IF NOT EXISTS tree_members_user_idx ON tree_members (user_id);

-- Only two kinds of stored relationships. Siblings, grandparents, cousins etc. are derived.
--   parent_child: person1 = parent, person2 = child
--   partner:      person1 < person2 (normalised order, so a pair is stored once)
CREATE TABLE IF NOT EXISTS relations (
    id          SERIAL PRIMARY KEY,
    tree_id     INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
    person1_id  INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    person2_id  INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    type        VARCHAR(20) NOT NULL CHECK (type IN ('parent_child', 'partner')),
    subtype     VARCHAR(30), -- parent_child: biological/adopted/step; partner: married/partner/divorced
    start_date  DATE,
    end_date    DATE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (person1_id <> person2_id),
    CHECK (type <> 'partner' OR person1_id < person2_id),
    UNIQUE (person1_id, person2_id, type)
);
CREATE INDEX IF NOT EXISTS relations_tree_idx ON relations (tree_id);
CREATE INDEX IF NOT EXISTS relations_p2_idx ON relations (person2_id);

CREATE TABLE IF NOT EXISTS events (
    id           SERIAL PRIMARY KEY,
    tree_id      INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
    person_id    INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    type         VARCHAR(50) NOT NULL,
    event_date   DATE,
    place        VARCHAR(255),
    description  TEXT,
    created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_person_idx ON events (person_id);
CREATE INDEX IF NOT EXISTS events_tree_idx ON events (tree_id);

-- Photos and documents. person_id is the profile a file is attached to (optional);
-- people *appearing* in a photo are stored in photo_tags.
CREATE TABLE IF NOT EXISTS media (
    id               SERIAL PRIMARY KEY,
    tree_id          INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
    person_id        INTEGER REFERENCES persons(id) ON DELETE SET NULL,
    uploaded_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    kind             VARCHAR(30) NOT NULL DEFAULT 'photo'
                     CHECK (kind IN ('photo', 'document', 'family_record', 'certificate', 'other')),
    file_path        VARCHAR(500) NOT NULL,
    original_name    VARCHAR(255),
    mime_type        VARCHAR(100),
    size_bytes       INTEGER,
    title            VARCHAR(255),
    taken_date       DATE,
    location         VARCHAR(255),
    description      TEXT,
    is_restored      BOOLEAN NOT NULL DEFAULT false,
    source_media_id  INTEGER REFERENCES media(id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_tree_idx ON media (tree_id);
CREATE INDEX IF NOT EXISTS media_person_idx ON media (person_id);

CREATE TABLE IF NOT EXISTS photo_tags (
    media_id    INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
    person_id   INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (media_id, person_id)
);
CREATE INDEX IF NOT EXISTS photo_tags_person_idx ON photo_tags (person_id);

-- status: pending (sent to a specific email, shown to that user as an incoming invitation),
--         active (open share link), accepted, declined, expired. Expiry is also checked against expires_at.
-- Accepting only ever INSERTs a tree_members row: a user keeps all trees they already had.
CREATE TABLE IF NOT EXISTS invitations (
    id           SERIAL PRIMARY KEY,
    tree_id      INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
    token        VARCHAR(64) NOT NULL UNIQUE,
    email        VARCHAR(255),
    role         VARCHAR(20) NOT NULL CHECK (role IN ('editor', 'viewer')),
    status       VARCHAR(20) NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'active', 'accepted', 'expired')),
    invited_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    accepted_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    expires_at   TIMESTAMPTZ NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    accepted_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS invitations_tree_idx ON invitations (tree_id);
-- 'declined': the invited person said no in the app (no access is created).
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS declined_at TIMESTAMPTZ;
ALTER TABLE invitations DROP CONSTRAINT IF EXISTS invitations_status_check;
ALTER TABLE invitations ADD CONSTRAINT invitations_status_check
    CHECK (status IN ('pending', 'active', 'accepted', 'declined', 'expired'));
CREATE INDEX IF NOT EXISTS invitations_email_idx ON invitations (LOWER(email)) WHERE status = 'pending';

-- AI jobs: restore / colorize / restore + colorize / animate (processed by the local ai-service).
-- error_message holds a failure code (unavailable, timeout, bad_image, no_face, model_missing, interrupted, failed) that the client translates.
CREATE TABLE IF NOT EXISTS restorations (
    id              SERIAL PRIMARY KEY,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tree_id         INTEGER REFERENCES trees(id) ON DELETE CASCADE,
    original_path   VARCHAR(500) NOT NULL,
    result_path     VARCHAR(500),
    status          VARCHAR(20) NOT NULL DEFAULT 'processing'
                    CHECK (status IN ('processing', 'succeeded', 'failed')),
    error_message   TEXT,
    saved_media_id  INTEGER REFERENCES media(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at    TIMESTAMPTZ
);
-- Left over from the earlier Replicate integration.
ALTER TABLE restorations DROP COLUMN IF EXISTS prediction_id;
-- AI module: which operation ran, its options, the PhotoAnalyzer result and the pipeline steps.
ALTER TABLE restorations ADD COLUMN IF NOT EXISTS operation VARCHAR(30) NOT NULL DEFAULT 'restore'
    CHECK (operation IN ('restore', 'colorize', 'restore_colorize', 'animate'));
ALTER TABLE restorations ADD COLUMN IF NOT EXISTS options JSONB;            -- e.g. {"mode": "blink"}
ALTER TABLE restorations ADD COLUMN IF NOT EXISTS analysis JSONB;           -- PhotoAnalyzer output
ALTER TABLE restorations ADD COLUMN IF NOT EXISTS steps JSONB;              -- pipeline steps that ran
ALTER TABLE restorations ADD COLUMN IF NOT EXISTS duration_seconds REAL;
ALTER TABLE restorations ADD COLUMN IF NOT EXISTS source_media_id INTEGER REFERENCES media(id) ON DELETE SET NULL;

-- Feed for the dashboard "Recent activity".
CREATE TABLE IF NOT EXISTS activity (
    id           SERIAL PRIMARY KEY,
    tree_id      INTEGER REFERENCES trees(id) ON DELETE CASCADE,
    user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action       VARCHAR(40) NOT NULL, -- person_added, event_added, photo_uploaded, photo_restored, member_invited, ...
    entity_type  VARCHAR(30),
    entity_id    INTEGER,
    summary      VARCHAR(500) NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_tree_idx ON activity (tree_id, created_at DESC);
-- Names/types used to render the activity text in the reader's language (summary = English fallback).
ALTER TABLE activity ADD COLUMN IF NOT EXISTS details JSONB;

COMMIT;
