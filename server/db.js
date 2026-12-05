const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const dataDirectory = path.join(__dirname, "data");
fs.mkdirSync(dataDirectory, { recursive: true });

const database = new DatabaseSync(process.env.UNIFIND_DB_PATH || path.join(dataDirectory, "unifind.sqlite"));
database.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

database.exec(`
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL CHECK (type IN ('Lost', 'Found')),
    item_name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('Phone', 'ID', 'Keys', 'Wallet', 'Bag', 'Other')),
    description TEXT NOT NULL,
    location TEXT NOT NULL,
    report_date TEXT NOT NULL,
    photo_path TEXT,
    hidden_at TEXT,
    owner_email TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Pending', 'Verified', 'Rejected', 'Returned')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS reports_type_status_date
    ON reports(type, status, created_at DESC);
  CREATE INDEX IF NOT EXISTS reports_owner_date
    ON reports(owner_email, created_at DESC);

  CREATE TABLE IF NOT EXISTS claims (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    claimant_email TEXT NOT NULL,
    brand_answer TEXT NOT NULL,
    contents_answer TEXT NOT NULL,
    identifying_answer TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Verified', 'Rejected')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    reviewed_at TEXT
  );

  CREATE INDEX IF NOT EXISTS claims_report_status_date
    ON claims(report_id, status, created_at DESC);
  CREATE INDEX IF NOT EXISTS claims_claimant_date
    ON claims(claimant_email, created_at DESC);

  CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_id INTEGER NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
    sender_role TEXT NOT NULL CHECK (sender_role IN ('claimant', 'finder')),
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS chat_messages_claim_date
    ON chat_messages(claim_id, created_at, id);

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipient_role TEXT NOT NULL CHECK (recipient_role IN ('claimant', 'finder')),
    kind TEXT NOT NULL CHECK (kind IN ('claim', 'decision', 'message')),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    claim_id INTEGER NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS notifications_role_date
    ON notifications(recipient_role, created_at DESC, id DESC);

  CREATE TABLE IF NOT EXISTS content_flags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    target_type TEXT NOT NULL CHECK (target_type IN ('listing', 'message')),
    report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    message_id INTEGER REFERENCES chat_messages(id) ON DELETE CASCADE,
    reason TEXT NOT NULL CHECK (reason IN ('Personal information', 'Suspicious or scam', 'Inappropriate content', 'Other')),
    details TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Reviewed', 'Dismissed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    reviewed_at TEXT,
    CHECK ((target_type = 'listing' AND message_id IS NULL) OR (target_type = 'message' AND message_id IS NOT NULL))
  );

  CREATE UNIQUE INDEX IF NOT EXISTS content_flags_listing_once
    ON content_flags(report_id) WHERE target_type = 'listing';
  CREATE UNIQUE INDEX IF NOT EXISTS content_flags_message_once
    ON content_flags(message_id) WHERE target_type = 'message';
  CREATE INDEX IF NOT EXISTS content_flags_status_date
    ON content_flags(status, created_at DESC, id DESC);
`);

const reportColumns = database.prepare("PRAGMA table_info(reports)").all();
if (!reportColumns.some((column) => column.name === "photo_path")) {
  database.exec("ALTER TABLE reports ADD COLUMN photo_path TEXT");
}
if (!reportColumns.some((column) => column.name === "hidden_at")) {
  database.exec("ALTER TABLE reports ADD COLUMN hidden_at TEXT");
}

const reportCount = database.prepare("SELECT COUNT(*) AS count FROM reports WHERE type = 'Found'").get().count;
if (reportCount === 0) {
  const insert = database.prepare(`
    INSERT INTO reports (type, item_name, category, description, location, report_date, owner_email)
    VALUES ('Found', ?, ?, ?, ?, ?, 'student@unifind.test')
  `);
  const today = new Date().toISOString().slice(0, 10);
  for (const row of [
    ["Blue water bottle", "Other", "Insulated bottle with a small mountain sticker.", "Central Library, 2nd floor"],
    ["Silver keyring", "Keys", "Three keys on a plain metal ring.", "Student Centre, reception"],
    ["Black card wallet", "Wallet", "Slim black wallet found near the study area.", "Engineering Building, lobby"],
  ]) {
    insert.run(...row, today);
  }
}

module.exports = database;
