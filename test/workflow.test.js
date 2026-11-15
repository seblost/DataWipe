import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SMTPServer } from 'smtp-server';
import { Store } from '../server/db.js';
import { upsertSenders, listCompanies, mergeCompanies } from '../server/companies.js';
import { createAccessDrafts, caseAction, caseDetail } from '../server/cases.js';
import { sendMessages, validateForSend } from '../server/sender.js';

function setup() {
  const store = new Store(':memory:');
  store.setSetting('profile', { name: 'Test Person', country: 'Deutschland', state: 'Bayern' });
  store.setSetting('settings', { sendDelaySec: 0 });
  const r = store.run(
    `INSERT INTO accounts(label, email, username, password, imap_host, imap_port, imap_secure, smtp_host, smtp_port, smtp_secure)
     VALUES('t', 'ich@gmx.de', 'ich@gmx.de', 'pw', '127.0.0.1', 1, 1, '127.0.0.1', 2525, 0)`,
  );
  const accountId = Number(r.lastInsertRowid);
  const agg = new Map([
    ['news@mail.zalando.de', { address: 'news@mail.zalando.de', name: 'Zalando', count: 10, first: '2024-01-01T00:00:00Z', last: '2026-01-01T00:00:00Z', newsletter: true }],
    ['info@zalando-lounge.de', { address: 'info@zalando-lounge.de', name: 'Zalando Lounge', count: 3, first: '2025-01-01T00:00:00Z', last: '2025-06-01T00:00:00Z' }],
    ['hallo@kleinfirma.de', { address: 'hallo@kleinfirma.de', name: '"Kleinfirma | Newsletter"', count: 2, first: '2025-01-01T00:00:00Z', last: '2025-02-01T00:00:00Z' }],
    ['freund@web.de', { address: 'freund@web.de', name: 'Freund', count: 50, first: '2020-01-01T00:00:00Z', last: '2026-01-01T00:00:00Z' }],
    ['ich@gmx.de', { address: 'ich@gmx.de', name: 'Ich', count: 5, first: '2020-01-01T00:00:00Z', last: '2026-01-01T00:00:00Z' }],
  ]);
  upsertSenders(store, accountId, agg, new Set(['ich@gmx.de']));
  return { store, accountId };
}

test('Scan-Ergebnisse werden zu Unternehmen gruppiert, Privatadressen ignoriert', () => {
  const { store } = setup();
  const companies = listCompanies(store);
  assert.equal(companies.length, 2);
  const z = companies.find((c) => c.key === 'known:zalando');
  assert.equal(z.mail_count, 13);
  assert.equal(z.contact_email, 'datenschutz@zalando.de');
  assert.equal(z.contact_source, 'liste');
  const k = companies.find((c) => c.key === 'domain:kleinfirma.de');
  assert.equal(k.name, 'Kleinfirma');
  assert.equal(k.contact_email, null);
});

test('Zusammenführen leitet spätere Scans auf das Ziel um', () => {
  const { store, accountId } = setup();
  const [z, k] = ['known:zalando', 'domain:kleinfirma.de'].map((key) => store.get('SELECT id FROM companies WHERE key = ?', key).id);
  mergeCompanies(store, z, [k]);
  upsertSenders(store, accountId, new Map([['x@kleinfirma.de', { address: 'x@kleinfirma.de', count: 1 }]]), new Set());
  const companies = listCompanies(store);
  assert.equal(companies.length, 1);
  assert.equal(companies[0].mail_count, 16);
});

test('Zweistufiger Ablauf: Löschung erst nach Auskunft', async () => {
  const { store } = setup();
  const zid = store.get("SELECT id FROM companies WHERE key = 'known:zalando'").id;
  const kid = store.get("SELECT id FROM companies WHERE key = 'domain:kleinfirma.de'").id;
  const { created } = createAccessDrafts(store, [zid, kid]);
  assert.equal(created.length, 2);
  // Doppelte Anlage wird verhindert
  assert.equal(createAccessDrafts(store, [zid]).skipped.length, 1);

  const kCase = caseDetail(store, created[1]);
  assert.deepEqual(validateForSend(store, kCase.draftIds).map((p) => p.problem), ['Keine gültige Empfängeradresse']);

  const zCase = caseDetail(store, created[0]);
  assert.equal(zCase.phase, 'access_draft');
  assert.ok(!zCase.actions.includes('start_erasure'));
  assert.throws(() => caseAction(store, zCase.id, 'start_erasure'), /nicht möglich/);

  // Versand über lokalen SMTP-Testserver
  const received = [];
  const server = new SMTPServer({
    authOptional: true, disabledCommands: ['STARTTLS'],
    onAuth(auth, session, cb) { cb(null, { user: auth.username }); },
    onData(stream, session, cb) {
      const chunks = [];
      stream.on('data', (c) => chunks.push(c));
      stream.on('end', () => { received.push({ to: session.envelope.rcptTo.map((r) => r.address), raw: Buffer.concat(chunks).toString() }); cb(); });
    },
  });
  await new Promise((r) => server.listen(2525, '127.0.0.1', r));
  // Lokaler Testserver ohne TLS
  try {
    process.env.DATAWIPE_TEST_NO_TLS = '1';
    const log = [];
    const r = await sendMessages(store, zCase.draftIds, { update() {}, log: (l) => log.push(l) });
    assert.equal(r.sent, 1, log.join('\n'));
  } finally {
    delete process.env.DATAWIPE_TEST_NO_TLS;
    await new Promise((r) => server.close(r));
  }
  assert.equal(received.length, 1);
  assert.deepEqual(received[0].to, ['datenschutz@zalando.de']);
  assert.match(received[0].raw, /Subject: =\?UTF-8\?/);
  assert.match(received[0].raw, /Message-ID: <dw-[0-9a-f-]+@gmx\.de>/);
  assert.match(received[0].raw, /From: Test Person <ich@gmx\.de>/);

  let c = caseDetail(store, zCase.id);
  assert.equal(c.phase, 'access_sent');
  assert.ok(c.due_at > new Date().toISOString());
  assert.ok(c.actions.includes('mark_answered'));

  caseAction(store, c.id, 'mark_answered');
  const { messageId } = caseAction(store, c.id, 'start_erasure');
  c = caseDetail(store, c.id);
  assert.equal(c.phase, 'erasure_draft');
  const draft = c.messages.find((m) => m.id === messageId);
  assert.equal(draft.kind, 'erasure');
  assert.equal(draft.in_reply_to, c.messages.find((m) => m.kind === 'access').message_id);
  assert.match(draft.body, /bezugnehmend auf mein Auskunftsersuchen vom/);
});

test('Überfällige Anfrage: Erinnerung und Beschwerde', () => {
  const { store } = setup();
  const zid = store.get("SELECT id FROM companies WHERE key = 'known:zalando'").id;
  const { created: [id] } = createAccessDrafts(store, [zid]);
  const past = new Date(Date.now() - 40 * 864e5).toISOString();
  store.run("UPDATE messages SET status = 'sent', date = ?, message_id = '<a@b>' WHERE case_id = ?", past, id);
  store.run("UPDATE cases SET phase = 'access_sent', due_at = ? WHERE id = ?", new Date(Date.now() - 9 * 864e5).toISOString(), id);
  let c = caseDetail(store, id);
  assert.ok(c.overdue);
  assert.ok(c.actions.includes('reminder'));
  assert.ok(c.actions.includes('start_erasure')); // Frist abgelaufen -> Löschung auch ohne Antwort möglich
  assert.ok(!c.actions.includes('complaint'));
  caseAction(store, id, 'reminder');
  c = caseDetail(store, id);
  const rem = c.messages.find((m) => m.kind === 'reminder');
  assert.equal(rem.in_reply_to, '<a@b>');
  assert.match(rem.body, /Nachfrist|bis spätestens/);
  // Erinnerung "gesendet", Nachfrist verstrichen
  store.run("UPDATE messages SET status = 'sent', date = ? WHERE id = ?", past, rem.id);
  store.run('UPDATE cases SET reminder_count = 1, due_at = ? WHERE id = ?', new Date(Date.now() - 864e5).toISOString(), id);
  c = caseDetail(store, id);
  assert.ok(c.actions.includes('complaint'));
  const r = caseAction(store, id, 'complaint');
  assert.match(r.complaint.text, /Beschwerde gemäß Art\. 77 DSGVO/);
  assert.equal(r.complaint.authority.state, 'Bayern');
});
