import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/db.js';
import { upsertSenders } from '../server/companies.js';
import { createAccessDrafts } from '../server/cases.js';
import { fileMessages, subfolderFor, isFilingFolder, cleanRoot, fileDemo } from '../server/filing.js';

/** Minimaler IMAP-Client im Speicher: Ordner → Liste von { uid, messageId, flags } */
function fakeImap(delimiter = '/') {
  const boxes = new Map([['INBOX', []], ['Spam', []]]);
  let nextUid = 100;
  const calls = [];
  let current = null;
  const client = {
    boxes, calls,
    add(folder, messageId) { const uid = nextUid++; boxes.get(folder).push({ uid, messageId, flags: new Set() }); return uid; },
    async list() { return [...boxes.keys()].map((path) => ({ path, delimiter })); },
    async mailboxCreate(path) {
      const p = Array.isArray(path) ? path.join(delimiter) : path;
      const created = !boxes.has(p);
      if (created) boxes.set(p, []);
      calls.push(['create', p]);
      return { path: p, created };
    },
    async getMailboxLock(path) { current = path; return { release() { current = null; } }; },
    async search(q) {
      const id = q.header['message-id'];
      return boxes.get(current).filter((m) => m.messageId === id).map((m) => m.uid);
    },
    async messageFlagsAdd(uid, flags) { boxes.get(current).find((m) => m.uid === Number(uid)).flags.add(...flags); return true; },
    async messageMove(uid, dest) {
      const src = boxes.get(current);
      const i = src.findIndex((m) => m.uid === Number(uid));
      const [msg] = src.splice(i, 1);
      const newUid = nextUid++;
      boxes.get(dest).push({ ...msg, uid: newUid });
      calls.push(['move', current, dest]);
      return { path: current, destination: dest, uidMap: new Map([[Number(uid), newUid]]) };
    },
  };
  return client;
}

function setup() {
  const store = new Store(':memory:');
  store.setSetting('profile', { name: 'T' });
  store.setSetting('settings', { fileReplies: true, fileRoot: 'DataWipe', fileMarkAutoSeen: true });
  const accountId = Number(store.run(
    `INSERT INTO accounts(label, email, username, password, imap_host, imap_port, smtp_host, smtp_port)
     VALUES('t', 'ich@gmx.de', 'ich@gmx.de', 'pw', 'x', 993, 'x', 587)`,
  ).lastInsertRowid);
  upsertSenders(store, accountId, new Map([['a@shop.de', { address: 'a@shop.de', count: 1 }]]), new Set());
  const companyId = store.get("SELECT id FROM companies WHERE key = 'domain:shop.de'").id;
  const { created: [caseId] } = createAccessDrafts(store, [companyId]);
  store.run("UPDATE messages SET status = 'sent', date = '2026-10-01T10:00:00Z', message_id = '<out1@gmx.de>' WHERE case_id = ?", caseId);
  const incoming = (kind, opts = {}) => Number(store.run(
    `INSERT INTO messages(case_id, direction, kind, from_addr, subject, body, date, status, message_id, auto_reply, imap_folder, imap_uid)
     VALUES(?, 'in', ?, 'privacy@shop.de', ?, '', ?, 'received', ?, ?, ?, ?)`,
    caseId, kind, opts.subject || 'AW', opts.date || '2026-10-05T10:00:00Z', opts.messageId ?? null, opts.auto ? 1 : 0,
    opts.folder ?? null, opts.uid ?? null,
  ).lastInsertRowid);
  return { store, accountId, caseId, incoming, account: store.get('SELECT * FROM accounts WHERE id = ?', accountId) };
}

test('Ordnername wird bereinigt, DataWipe-Ordner werden erkannt', () => {
  assert.equal(cleanRoot('  Data/Wipe.. '), 'DataWipe');
  assert.equal(cleanRoot(''), 'DataWipe');
  assert.equal(cleanRoot('Datenschutz Post'), 'Datenschutz Post');
  assert.ok(isFilingFolder('DataWipe', 'DataWipe'));
  assert.ok(isFilingFolder('DataWipe.Auskünfte', 'DataWipe', '.'));
  assert.ok(!isFilingFolder('DataWipeAlt', 'DataWipe'));
  assert.ok(!isFilingFolder('INBOX', 'DataWipe'));
});

test('Unterordner nach Art der Mail', () => {
  const { store, caseId, incoming } = setup();
  const get = (id) => store.get('SELECT * FROM messages WHERE id = ?', id);
  assert.equal(subfolderFor(store, get(incoming('reply'))), 'access');
  assert.equal(subfolderFor(store, get(incoming('reply', { auto: true }))), 'auto');
  assert.equal(subfolderFor(store, get(incoming('bounce'))), 'bounce');
  // Nach dem Löschantrag gehört eine Antwort zu „Löschungen“, auch nach einer Erinnerung
  store.run(`INSERT INTO messages(case_id, direction, kind, status, date) VALUES(?, 'out', 'erasure', 'sent', '2026-11-01T10:00:00Z')`, caseId);
  store.run(`INSERT INTO messages(case_id, direction, kind, status, date) VALUES(?, 'out', 'reminder', 'sent', '2026-11-20T10:00:00Z')`, caseId);
  assert.equal(subfolderFor(store, get(incoming('reply', { date: '2026-11-25T10:00:00Z' }))), 'erasure');
});

test('Antworten werden verschoben, Ordner angelegt, Auto-Antworten als gelesen markiert', async () => {
  const { store, account, incoming } = setup();
  const imap = fakeImap('.');
  imap.add('INBOX', '<r1@shop.de>');
  imap.add('INBOX', '<auto1@shop.de>');
  const spamUid = imap.add('Spam', null); // Bounce ohne Message-ID, über UID gefunden
  const r1 = incoming('reply', { messageId: '<r1@shop.de>', folder: 'INBOX' });
  const a1 = incoming('reply', { messageId: '<auto1@shop.de>', auto: true });     // ohne Ordner → INBOX
  const b1 = incoming('bounce', { folder: 'Spam', uid: spamUid });
  const gone = incoming('reply', { messageId: '<weg@shop.de>', folder: 'INBOX' }); // vom Nutzer gelöscht

  const res = await fileMessages(imap, store, account);
  assert.deepEqual(res, { filed: 3, missing: 1 });
  assert.deepEqual(imap.boxes.get('INBOX'), []);
  assert.equal(imap.boxes.get('DataWipe.Auskünfte').length, 1);
  assert.equal(imap.boxes.get('DataWipe.Unzustellbar').length, 1);
  const auto = imap.boxes.get('DataWipe.Automatische Antworten')[0];
  assert.ok(auto.flags.has('\\Seen'));

  const row = (id) => store.get('SELECT filed_folder, imap_folder, imap_uid FROM messages WHERE id = ?', id);
  assert.equal(row(r1).filed_folder, 'DataWipe/Auskünfte');
  assert.equal(row(r1).imap_folder, 'DataWipe.Auskünfte');
  assert.equal(row(r1).imap_uid, imap.boxes.get('DataWipe.Auskünfte')[0].uid);
  assert.equal(row(a1).filed_folder, 'DataWipe/Automatische Antworten');
  assert.equal(row(b1).filed_folder, 'DataWipe/Unzustellbar');
  assert.equal(row(gone).filed_folder, ''); // nicht erneut versuchen

  // zweiter Lauf: nichts mehr zu tun
  assert.deepEqual(await fileMessages(imap, store, account), { filed: 0, missing: 0 });
});

test('Auto-Antworten bleiben ungelesen, wenn so eingestellt', async () => {
  const { store, account, incoming } = setup();
  store.setSetting('settings', { ...store.settings(), fileMarkAutoSeen: false });
  const imap = fakeImap();
  imap.add('INBOX', '<auto2@shop.de>');
  incoming('reply', { messageId: '<auto2@shop.de>', auto: true, folder: 'INBOX' });
  await fileMessages(imap, store, account);
  assert.equal(imap.boxes.get('DataWipe/Automatische Antworten')[0].flags.size, 0);
});

test('Demo-Modus sortiert nur in der Datenbank ein', () => {
  const { store, incoming } = setup();
  const id = incoming('reply', { auto: true });
  assert.equal(fileDemo(store).filed, 1);
  assert.equal(store.get('SELECT filed_folder FROM messages WHERE id = ?', id).filed_folder, 'DataWipe/Automatische Antworten');
});
