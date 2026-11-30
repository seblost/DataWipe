import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/db.js';
import { upsertSenders, listCompanies } from '../server/companies.js';
import {
  detectDataTypes, searchIncidents, createIncident, updateIncident, listIncidents, incidentsCsv, incidentsReport, SEARCH_TERMS,
} from '../server/incidents.js';

function setup() {
  const store = new Store(':memory:');
  store.setSetting('profile', { name: 'Test Person' });
  const add = (email) => Number(store.run(
    `INSERT INTO accounts(label, email, username, password, imap_host, imap_port, smtp_host, smtp_port)
     VALUES(?, ?, ?, 'pw', 'x', 993, 'x', 587)`, email, email, email,
  ).lastInsertRowid);
  const a1 = add('privat@gmx.de');
  const a2 = add('shop@web.de');
  upsertSenders(store, a1, new Map([['news@shop-beispiel.de', { address: 'news@shop-beispiel.de', name: 'Shop', count: 3 }]]), new Set());
  return { store, a1, a2, account: (id) => store.get('SELECT * FROM accounts WHERE id = ?', id) };
}

/** Simulierter Mailserver: SEARCH wertet subject/body-Begriffe wie ein echter Server aus. */
function fakeServer(mails) {
  let current = null;
  const calls = [];
  const raw = (m) => Buffer.from(
    `From: ${m.name ? `"${m.name}" ` : ''}<${m.from}>\r\nTo: privat@gmx.de\r\nSubject: ${m.subject}\r\n` +
    `Message-ID: ${m.messageId}\r\nDate: ${new Date(m.date).toUTCString()}\r\n` +
    `${m.newsletter ? 'List-Unsubscribe: <https://x/unsub>\r\n' : ''}Content-Type: text/plain; charset=utf-8\r\n\r\n${m.body}\r\n`,
  );
  return {
    calls,
    mailbox: { exists: mails.length },
    async getMailboxLock(path) { current = path; return { release() { current = null; } }; },
    async search(q) {
      calls.push(q);
      const terms = (q.or || []).map((x) => ({ field: Object.keys(x)[0], value: Object.values(x)[0].toLowerCase() }));
      return mails.filter((m) => m.folder === current && (!q.since || new Date(m.date) >= q.since)
        && terms.some((t) => (t.field === 'subject' ? m.subject : `${m.subject} ${m.body}`).toLowerCase().includes(t.value)))
        .map((m) => m.uid);
    },
    async* fetch(uids) {
      for (const m of mails.filter((x) => x.folder === current && uids.includes(x.uid))) {
        yield {
          uid: m.uid, size: 1000,
          envelope: { from: [{ address: m.from, name: m.name || '' }], subject: m.subject, messageId: m.messageId, date: new Date(m.date) },
          headers: Buffer.from(m.newsletter ? 'List-Unsubscribe: <https://x/unsub>\r\n' : ''),
        };
      }
    },
    async fetchOne(uid) {
      const m = mails.find((x) => x.folder === current && x.uid === Number(uid));
      return m ? { source: raw(m) } : false;
    },
  };
}

test('Betroffene Datenarten werden im Text erkannt', () => {
  const t = detectDataTypes('Betroffen sind Vor- und Nachname, Ihre E-Mail-Adresse, das verschlüsselte Passwort sowie die IBAN.');
  assert.deepEqual(t.sort(), ['bank', 'email', 'name', 'password']);
  assert.deepEqual(detectDataTypes('Im Namen unseres Teams wünschen wir frohe Feiertage.'), []);
  assert.ok(detectDataTypes('Your credit card number and date of birth').includes('payment'));
  assert.ok(SEARCH_TERMS.includes('Datenschutzvorfall'));
});

test('Postfach-Suche legt Vorschläge an und filtert Fehlalarme', async () => {
  const { store, a1, account } = setup();
  // eigene DSGVO-Antwort, die „Art. 34 DSGVO“ erwähnt
  store.run(`INSERT INTO cases(id, company_id, account_id, phase) VALUES(1, 1, ?, 'access_sent')`, a1);
  store.run(`INSERT INTO messages(case_id, direction, kind, status, message_id) VALUES(1, 'in', 'reply', 'received', '<reply@shop-beispiel.de>')`);
  const day = (n) => new Date(Date.now() - n * 864e5).toISOString();
  const mails = [
    { folder: 'INBOX', uid: 1, from: 'sicherheit@shop-beispiel.de', name: 'Shop Beispiel', subject: 'Wichtige Information zu einem Sicherheitsvorfall',
      body: 'Gemäß Art. 34 DSGVO informieren wir Sie: Unbefugte hatten Zugriff auf Ihre E-Mail-Adresse und Ihr Passwort.', messageId: '<b1@shop-beispiel.de>', date: day(5) },
    { folder: 'INBOX', uid: 2, from: 'news@techblog-beispiel.de', subject: 'Die Woche in der IT', newsletter: true,
      body: 'Großer Datenleck bei einem Hoster – was Sie wissen müssen.', messageId: '<n1@techblog-beispiel.de>', date: day(4) },
    { folder: 'INBOX', uid: 3, from: 'freund@gmx.de', subject: 'Datenleck bei meinem Shop?', body: 'Hast du auch eine Mail bekommen?', messageId: '<p1@gmx.de>', date: day(3) },
    { folder: 'INBOX', uid: 4, from: 'datenschutz@shop-beispiel.de', subject: 'AW: Auskunftsersuchen', body: 'Zu Art. 34 DSGVO liegt kein Vorfall vor.', messageId: '<reply@shop-beispiel.de>', date: day(2) },
    { folder: 'Archiv', uid: 7, from: 'privacy@pizza-beispiel.de', subject: 'Security incident notification',
      body: 'We detected unauthorized access. Affected: delivery address and phone number.', messageId: '<b2@pizza-beispiel.de>', date: day(40) },
  ];
  const client = fakeServer(mails);
  const r = await searchIncidents(client, store, account(a1), ['INBOX', 'Archiv']);
  assert.equal(r.found, 2);
  const list = listIncidents(store, a1);
  assert.deepEqual(list.map((i) => i.from_addr).sort(), ['privacy@pizza-beispiel.de', 'sicherheit@shop-beispiel.de']);
  const shop = list.find((i) => i.from_addr === 'sicherheit@shop-beispiel.de');
  assert.equal(shop.status, 'vorschlag');
  assert.equal(shop.source, 'postfach');
  assert.equal(shop.company_name, 'Shop');
  assert.deepEqual(shop.data_types.sort(), ['email', 'password']);
  assert.match(shop.excerpt, /Art\. 34 DSGVO/);
  // Volltextsuche über Betreff UND Text
  assert.ok(client.calls[0].or.some((x) => 'body' in x));

  // zweiter Lauf: nur seit der letzten Suche, keine Duplikate
  const r2 = await searchIncidents(client, store, account(a1), ['INBOX', 'Archiv']);
  assert.equal(r2.found, 0);
  assert.ok(client.calls.at(-1).since instanceof Date);
});

test('Server ohne Volltextsuche: Rückfall auf Betreff', async () => {
  const { store, a1, account } = setup();
  const client = fakeServer([{ folder: 'INBOX', uid: 1, from: 'it@firma-beispiel.de', subject: 'Datenschutzvorfall bei Firma Beispiel', body: 'Text', messageId: '<x@f>', date: new Date().toISOString() }]);
  const orig = client.search.bind(client);
  client.search = async (q) => { if (q.or.some((x) => 'body' in x)) throw new Error('BADCHARSET'); return orig(q); };
  assert.equal((await searchIncidents(client, store, account(a1), ['INBOX'])).found, 1);
});

test('Manuell erfassen, bestätigen und je Postfach getrennt führen', () => {
  const { store, a1, a2 } = setup();
  assert.throws(() => createIncident(store, { domain: 'x.de' }), /Postfach/);
  assert.throws(() => createIncident(store, { accountId: a1 }), /Unternehmen/);
  const shopId = store.get("SELECT id FROM companies WHERE key = 'domain:shop-beispiel.de'").id;
  const i1 = createIncident(store, {
    accountId: a1, companyId: shopId, title: 'Hackerangriff', incident_date: '2025-03-01', notified_at: '2025-03-10',
    data_types: ['email', 'bank', 'quatsch'], description: 'Per Brief informiert.',
  });
  assert.deepEqual(i1.data_types, ['email', 'bank']);
  assert.equal(i1.source, 'manuell');
  // neue Firma per Domain, im zweiten Postfach
  const i2 = createIncident(store, { accountId: a2, domain: 'https://www.reise-beispiel.de/kontakt', title: 'Datenleck', data_types: ['id_document'] });
  assert.ok(i2.company_id);

  assert.equal(listIncidents(store, a1).length, 1);
  assert.equal(listIncidents(store, a2).length, 1);
  assert.equal(listIncidents(store).length, 2);
  assert.equal(listCompanies(store, a1).find((c) => c.id === shopId).incident_count, 1);
  // Firma nur aus dem Vorfall bekannt → erscheint trotzdem im Postfach 2
  assert.ok(listCompanies(store, a2).some((c) => c.id === i2.company_id && c.incident_count === 1));

  updateIncident(store, i1.id, { status: 'verworfen' });
  assert.equal(listIncidents(store, a1).length, 0);
  updateIncident(store, i1.id, { status: 'bestaetigt', data_types: ['password'] });
  assert.deepEqual(listIncidents(store, a1)[0].data_types, ['password']);
});

test('Export: CSV und druckbare Zeitleiste', () => {
  const { store, a1 } = setup();
  const shopId = store.get("SELECT id FROM companies WHERE key = 'domain:shop-beispiel.de'").id;
  createIncident(store, { accountId: a1, companyId: shopId, title: 'Hackerangriff', notified_at: '2025-03-10', data_types: ['email', 'password'] });
  const csv = incidentsCsv(store, a1);
  assert.match(csv, /Shop;shop-beispiel\.de;privat@gmx\.de;;10\.03\.2025;Hackerangriff;E-Mail-Adresse, Passwort/);
  const html = incidentsReport(store, a1);
  assert.match(html, /Zeitleiste der Datenschutzvorfälle/);
  assert.match(html, /Passwort \(1×\)/);
  assert.doesNotMatch(html, /<script/);
});
