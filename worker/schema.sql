-- survey-worker schema. Run once in the Neon SQL editor of the `survey` project.
-- Safe to re-run: everything is "if not exists"; nothing is dropped.

-- One row per survey. `doc` is the app's job object as-is (boxes, openings,
-- lineups, overrides...). `version` goes up by one on every save; a save that
-- names an older version is refused (409) so two devices can't overwrite
-- each other. `status` here is authoritative; doc.status is ignored.
create table if not exists surveys (
  id            text primary key,              -- the app's job id (uuid)
  doc           jsonb not null,
  version       integer not null default 1,
  status        text not null default 'draft'
                check (status in ('draft', 'submitted', 'changes', 'approved')),
  sro           text not null default '',      -- copied from doc for the list
  customer      text not null default '',
  store_no      text not null default '',
  city          text not null default '',
  deadline_date date,
  created_by    text not null,
  created_at    timestamptz not null default now(),
  updated_by    text,
  updated_at    timestamptz not null default now(),
  submitted_at  timestamptz,
  approved_at   timestamptz,                   -- photo retention counts from here
  photos_purged_at timestamptz
);
create index if not exists surveys_purge_idx on surveys (approved_at)
  where photos_purged_at is null;

-- Photo metadata. The JPEG itself is in R2 at r2_key.
create table if not exists photos (
  id          text primary key,                -- the app's photo id (uuid)
  survey_id   text not null references surveys(id) on delete cascade,
  box_id      text not null,
  shot        text not null,
  seq         integer not null default 0,
  caption     text not null default '',
  note        text not null default '',
  w           integer,
  h           integer,
  bytes       integer not null,
  taken_at    timestamptz,
  r2_key      text not null,
  uploaded_by text not null,
  uploaded_at timestamptz not null default now()
);
create index if not exists photos_survey_idx on photos (survey_id);

-- Installer links. Only hashes are stored: sha256(token) and
-- hmac(PIN_PEPPER, link id + pin). 5 wrong PINs in a row lock the link.
create table if not exists links (
  id           text primary key,
  survey_id    text not null references surveys(id) on delete cascade,
  token_hash   text not null unique,
  pin_hash     text not null,
  label        text not null default '',       -- e.g. installer's name
  created_by   text not null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  failed_pins  integer not null default 0,
  locked_at    timestamptz,
  last_used_at timestamptz
);
create index if not exists links_survey_idx on links (survey_id);

-- Audit trail: who did what, when. Never holds tokens or PINs.
create table if not exists events (
  id        bigserial primary key,
  survey_id text,
  at        timestamptz not null default now(),
  actor     text not null,
  action    text not null,
  detail    jsonb
);
create index if not exists events_survey_idx on events (survey_id, at);
