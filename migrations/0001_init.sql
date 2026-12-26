CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  gender TEXT CHECK (gender IN ('woman','man')),
  dob TEXT,
  id_status TEXT NOT NULL DEFAULT 'none' CHECK (id_status IN ('none','pending','approved','rejected')),
  id_note TEXT NOT NULL DEFAULT '',
  id_card_key TEXT,
  id_selfie_key TEXT,
  banned_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE login_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

-- Simple counters used to slow down abuse.
CREATE TABLE rate_limits (
  bucket TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  resets_at INTEGER NOT NULL
);

CREATE TABLE profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  city TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT '',
  headline TEXT NOT NULL DEFAULT '',
  about TEXT NOT NULL DEFAULT '',
  languages TEXT NOT NULL DEFAULT 'English',
  price INTEGER NOT NULL DEFAULT 1500,
  mode TEXT NOT NULL DEFAULT 'both' CHECK (mode IN ('person','online','both')),
  accepts TEXT NOT NULL DEFAULT 'anyone' CHECK (accepts IN ('anyone','woman','man')),
  days TEXT NOT NULL DEFAULT '0,6',
  voice_key TEXT,
  payout_phone TEXT NOT NULL DEFAULT '',
  recipient_code TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','live','paused','rejected')),
  status_note TEXT NOT NULL DEFAULT '',
  live_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX profiles_live ON profiles(status, kind);

CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  position INTEGER NOT NULL
);
CREATE INDEX photos_user ON photos(user_id, position);

CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id),
  companion_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('person','online')),
  place TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  call_link TEXT NOT NULL DEFAULT '',
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  hours INTEGER NOT NULL,
  price INTEGER NOT NULL,
  total INTEGER NOT NULL,
  fee INTEGER NOT NULL,
  -- unpaid > requested > accepted > done, or one of: expired, declined, cancelled
  status TEXT NOT NULL CHECK (status IN ('unpaid','requested','accepted','done','expired','declined','cancelled')),
  pay_ref TEXT NOT NULL UNIQUE,
  pay_url TEXT,
  paid_at INTEGER,
  refund_status TEXT NOT NULL DEFAULT 'none' CHECK (refund_status IN ('none','needed','sent','done','failed')),
  payout_status TEXT NOT NULL DEFAULT 'none' CHECK (payout_status IN ('none','waiting','on_hold','ready','sending','paid','failed','cancelled')),
  payout_due_at INTEGER,
  payout_ref TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX bookings_customer ON bookings(customer_id, starts_at);
CREATE INDEX bookings_companion ON bookings(companion_id, starts_at);
CREATE INDEX bookings_work ON bookings(status, payout_status);

CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id),
  companion_id TEXT NOT NULL REFERENCES users(id),
  last_at INTEGER NOT NULL,
  customer_seen INTEGER NOT NULL DEFAULT 0,
  companion_seen INTEGER NOT NULL DEFAULT 0,
  UNIQUE (customer_id, companion_id)
);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id TEXT NOT NULL REFERENCES threads(id),
  sender_id TEXT REFERENCES users(id), -- null: a note from the app
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX messages_thread ON messages(thread_id, id);

CREATE TABLE reviews (
  booking_id TEXT PRIMARY KEY REFERENCES bookings(id),
  companion_id TEXT NOT NULL REFERENCES users(id),
  customer_id TEXT NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX reviews_companion ON reviews(companion_id);

CREATE TABLE disputes (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id),
  opened_by TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  details TEXT NOT NULL,
  outcome TEXT CHECK (outcome IN ('refund','payout')),
  outcome_note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);

CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id),
  reported_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  closed_at INTEGER
);

CREATE TABLE blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id),
  blocked_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE saved (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  companion_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, companion_id)
);

-- Who did what in the admin area.
CREATE TABLE admin_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
