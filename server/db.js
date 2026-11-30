import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id            INTEGER PRIMARY KEY,
  label         TEXT NOT NULL,
  email         TEXT NOT NULL,
  imap_host     TEXT NOT NULL,
  imap_port     INTEGER NOT NULL,
  imap_secure   INTEGER NOT NULL DEFAULT 1,
  smtp_host     TEXT NOT NULL,
  smtp_port     INTEGER NOT NULL,
  smtp_secure   INTEGER NOT NULL DEFAULT 0,
  username      TEXT NOT NULL,
  password      TEXT NOT NULL,
  sent_folder   TEXT,
  scan_folders  TEXT,
  last_scan_at  TEXT,
  last_sync_at  TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS folder_state (
  account_id  INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  folder      TEXT NOT NULL,
  uidvalidity TEXT,
  last_uid    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, folder)
);

CREATE TABLE IF NOT EXISTS companies (
  id             INTEGER PRIMARY KEY,
  key            TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  domains        TEXT NOT NULL DEFAULT '[]',
  contact_email  TEXT,
  contact_source TEXT,
  contact_url    TEXT,
  webform_url    TEXT,
  note           TEXT,
  status         TEXT NOT NULL DEFAULT 'aktiv',
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS senders (
  account_id   INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  address      TEXT NOT NULL,
  company_id   INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  domain       TEXT NOT NULL,
  display_name TEXT,
  count        INTEGER NOT NULL DEFAULT 0,
  first_seen   TEXT,
  last_seen    TEXT,
  newsletter   INTEGER NOT NULL DEFAULT 0,
  last_subject TEXT,
  PRIMARY KEY (account_id, address)
);
CREATE INDEX IF NOT EXISTS idx_senders_company ON senders(company_id);

CREATE TABLE IF NOT EXISTS cases (
  id             INTEGER PRIMARY KEY,
  company_id     INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  account_id     INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  phase          TEXT NOT NULL,
  language       TEXT NOT NULL DEFAULT 'de',
  due_at         TEXT,
  reminder_count INTEGER NOT NULL DEFAULT 0,
  reminded_at    TEXT,
  complained_at  TEXT,
  closed_at      TEXT,
  close_reason   TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_cases_company ON cases(company_id);

CREATE TABLE IF NOT EXISTS messages (
  id          INTEGER PRIMARY KEY,
  case_id     INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  direction   TEXT NOT NULL,           -- 'out' | 'in'
  kind        TEXT NOT NULL,           -- out: access|erasure|reminder ; in: reply|bounce
  from_addr   TEXT,
  to_addr     TEXT,
  subject     TEXT,
  body        TEXT,
  message_id  TEXT,
  in_reply_to TEXT,
  refs        TEXT,
  date        TEXT,
  status      TEXT NOT NULL,           -- draft|queued|sent|failed|bounced|received
  error       TEXT,
  attachments TEXT,
  auto_reply  INTEGER NOT NULL DEFAULT 0,
  reviewed    INTEGER NOT NULL DEFAULT 0,
  manual      INTEGER NOT NULL DEFAULT 0,
  source_key  TEXT UNIQUE,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_messages_case ON messages(case_id);
CREATE INDEX IF NOT EXISTS idx_messages_msgid ON messages(message_id);
`;

// Schema-Erweiterungen; Index + 1 = PRAGMA user_version nach Anwendung
const MIGRATIONS = [
  // v1: Datensammler, Wächter nach Löschung, Kontakt-Vorschläge aus Antworten
  `
  ALTER TABLE companies ADD COLUMN kind TEXT NOT NULL DEFAULT 'sender';
  ALTER TABLE companies ADD COLUMN category TEXT;
  ALTER TABLE companies ADD COLUMN contact_suggestion TEXT;
  ALTER TABLE cases ADD COLUMN erased_at TEXT;
  CREATE TABLE IF NOT EXISTS violations (
    id          INTEGER PRIMARY KEY,
    case_id     INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    company_id  INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    account_id  INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
    from_addr   TEXT,
    subject     TEXT,
    date        TEXT,
    newsletter  INTEGER NOT NULL DEFAULT 0,
    status      TEXT NOT NULL DEFAULT 'neu',   -- neu | gemeldet | ignoriert
    source_key  TEXT UNIQUE,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_violations_case ON violations(case_id);
  `,
  // v2: Postfach aufräumen – Fundort eingehender Mails und Zielordner nach dem Einsortieren
  `
  ALTER TABLE messages ADD COLUMN imap_folder TEXT;
  ALTER TABLE messages ADD COLUMN imap_uid INTEGER;
  ALTER TABLE messages ADD COLUMN filed_folder TEXT;
  `,
  // v3: Datenschutzvorfälle (Art. 34 DSGVO), die Unternehmen gemeldet haben
  `
  CREATE TABLE IF NOT EXISTS incidents (
    id            INTEGER PRIMARY KEY,
    account_id    INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
    company_id    INTEGER REFERENCES companies(id) ON DELETE SET NULL,
    status        TEXT NOT NULL DEFAULT 'bestaetigt',  -- vorschlag | bestaetigt | verworfen
    source        TEXT NOT NULL DEFAULT 'manuell',     -- postfach | manuell
    title         TEXT,
    incident_date TEXT,                                -- wann es passiert ist (falls bekannt)
    notified_at   TEXT,                                -- wann das Unternehmen informiert hat
    data_types    TEXT NOT NULL DEFAULT '[]',
    description   TEXT,
    excerpt       TEXT,
    from_addr     TEXT,
    message_id    TEXT,
    imap_folder   TEXT,
    source_key    TEXT UNIQUE,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_incidents_company ON incidents(company_id);
  ALTER TABLE accounts ADD COLUMN last_incident_scan_at TEXT;
  `,
  // v4: Schadensersatz nach Art. 82 DSGVO – Folgen eines Vorfalls und Forderungs-Vorgänge
  `
  ALTER TABLE incidents ADD COLUMN consequences TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE incidents ADD COLUMN costs REAL;
  ALTER TABLE incidents ADD COLUMN consequence_notes TEXT;
  ALTER TABLE cases ADD COLUMN kind TEXT NOT NULL DEFAULT 'dsgvo';   -- dsgvo | claim
  ALTER TABLE cases ADD COLUMN incident_id INTEGER REFERENCES incidents(id) ON DELETE SET NULL;
  ALTER TABLE cases ADD COLUMN claim_amount REAL;
  ALTER TABLE cases ADD COLUMN paid_amount REAL;
  CREATE INDEX IF NOT EXISTS idx_cases_incident ON cases(incident_id);
  `,
  // v5: Unternehmen von Hand einem Postfach zuordnen (z. B. wenn der Scan es nicht erkannt hat)
  `
  CREATE TABLE IF NOT EXISTS company_links (
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    PRIMARY KEY (company_id, account_id)
  );
  `,
  // v6: Import aus dem Passwortmanager – Herkunft der Zuordnung und Login-Name beim Unternehmen
  `
  ALTER TABLE company_links ADD COLUMN source TEXT NOT NULL DEFAULT 'manuell';  -- manuell | passwortmanager
  ALTER TABLE company_links ADD COLUMN login TEXT;
  `,
];

export const DEFAULT_SETTINGS = {
  webLookup: true,
  sendDelaySec: 15,
  reminderDays: 14,
  watchGraceDays: 7,
  claimDays: 14,             // Zahlungsfrist in Forderungsschreiben
  fileReplies: false,        // Antworten im Postfach automatisch in Unterordner verschieben
  fileRoot: 'DataWipe',      // Hauptordner dafür
  fileMarkAutoSeen: true,    // automatische Antworten beim Einsortieren als gelesen markieren
  demo: false,
};

export const DEFAULT_PROFILE = {
  name: '',
  street: '',
  zip: '',
  city: '',
  country: 'Deutschland',
  state: '',
  birthdate: '',
  previousAddresses: '',
};

export class Store {
  constructor(file) {
    this.file = file;
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.db.exec(SCHEMA);
    this.migrate();
  }

  migrate() {
    let version = this.db.prepare('PRAGMA user_version').get().user_version;
    while (version < MIGRATIONS.length) {
      this.tx(() => {
        this.db.exec(MIGRATIONS[version]);
        this.db.exec(`PRAGMA user_version = ${version + 1}`);
      });
      version++;
    }
  }

  static open(dataDir) {
    return new Store(path.join(dataDir, 'datawipe.db'));
  }

  all(sql, ...params) { return this.db.prepare(sql).all(...params); }
  get(sql, ...params) { return this.db.prepare(sql).get(...params); }
  run(sql, ...params) { return this.db.prepare(sql).run(...params); }

  tx(fn) {
    this.db.exec('BEGIN');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  getSetting(key, fallback) {
    const row = this.get('SELECT value FROM settings WHERE key = ?', key);
    if (!row) return fallback;
    try { return JSON.parse(row.value); } catch { return fallback; }
  }

  setSetting(key, value) {
    this.run(
      'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key, JSON.stringify(value),
    );
  }

  settings() { return { ...DEFAULT_SETTINGS, ...this.getSetting('settings', {}) }; }
  profile() { return { ...DEFAULT_PROFILE, ...this.getSetting('profile', {}) }; }

  /** Entfernt alle Nutzdaten (Konten, Unternehmen, Vorgänge, Einstellungen). */
  wipe() {
    this.tx(() => {
      for (const t of ['company_links', 'incidents', 'violations', 'messages', 'cases', 'senders', 'companies', 'folder_state', 'accounts', 'settings']) {
        this.run(`DELETE FROM ${t}`);
      }
    });
    this.db.exec('VACUUM');
  }

  close() { this.db.close(); }
}
