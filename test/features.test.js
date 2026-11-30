import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/db.js';
import { upsertSenders, learnContactFromReply, companyDetail, listCompanies } from '../server/companies.js';
import { createAccessDrafts, caseAction, caseDetail } from '../server/cases.js';
import { loadWatch, violationTarget, recordViolation } from '../server/watch.js';
import { ensureBrokers, listBrokers } from '../server/brokers.js';
import { accessRequest } from '../server/templates.js';

function setup() {
  const store = new Store(':memory:');
  store.setSetting('profile', {
    name: 'Test Person', street: 'Weg 1', zip: '12345', city: 'Stadt', country: 'Deutschland', state: 'Berlin',
    birthdate: '1990-04-02', previousAddresses: 'Altweg 2, 54321 Altstadt',
  });
  store.setSetting('settings', { sendDelaySec: 0, watchGraceDays: 7 });
  const accountId = Number(store.run(
    `INSERT INTO accounts(label, email, username, password, imap_host, imap_port, smtp_host, smtp_port)
     VALUES('t', 'ich@gmx.de', 'ich@gmx.de', 'pw', 'x', 993, 'x', 587)`,
  ).lastInsertRowid);
  upsertSenders(store, accountId, new Map([
    ['news@shop-beispiel.de', { address: 'news@shop-beispiel.de', name: 'Shop', count: 5, first: '2025-01-01T00:00:00Z', last: '2026-01-01T00:00:00Z', newsletter: true }],
  ]), new Set(['ich@gmx.de']));
  const companyId = store.get("SELECT id FROM companies WHERE key = 'domain:shop-beispiel.de'").id;
  return { store, accountId, companyId };
}

// ---------------------------------------------------------------- 7: Kontakte aus Antworten lernen
test('Kontakt lernen: leerer Kontakt wird aus Antwort übernommen', () => {
  const { store, companyId } = setup();
  assert.equal(learnContactFromReply(store, companyId, 'Service@Shop-Beispiel.de'), 'set');
  const c = companyDetail(store, companyId);
  assert.equal(c.contact_email, 'service@shop-beispiel.de');
  assert.equal(c.contact_source, 'antwort');
});

test('Kontakt lernen: Datenschutz-Adresse ersetzt geratene, manuelle bleibt und wird nur vorgeschlagen', () => {
  const { store, companyId } = setup();
  store.run("UPDATE companies SET contact_email = 'datenschutz@shop-beispiel.de', contact_source = 'heuristik' WHERE id = ?", companyId);
  const { created: [caseId] } = createAccessDrafts(store, [companyId]);
  assert.equal(learnContactFromReply(store, companyId, 'privacy-team@shop-beispiel.de'), 'set');
  // Offene Entwürfe bekommen die neue Adresse
  assert.equal(caseDetail(store, caseId).messages[0].to_addr, 'privacy-team@shop-beispiel.de');

  store.run("UPDATE companies SET contact_source = 'manuell' WHERE id = ?", companyId);
  assert.equal(learnContactFromReply(store, companyId, 'dpo@shop-beispiel.de'), 'suggested');
  const c = companyDetail(store, companyId);
  assert.equal(c.contact_email, 'privacy-team@shop-beispiel.de');
  assert.equal(c.contact_suggestion, 'dpo@shop-beispiel.de');
});

test('Kontakt lernen: noreply und fremde Domains ohne Bezug werden ignoriert', () => {
  const { store, companyId } = setup();
  assert.equal(learnContactFromReply(store, companyId, 'noreply@shop-beispiel.de'), null);
  assert.equal(learnContactFromReply(store, companyId, 'no-reply.support@shop-beispiel.de'), null);
  assert.equal(learnContactFromReply(store, companyId, 'agent@ticketsystem.example'), null);
  // …außer die Mail ist eine echte Antwort (In-Reply-To) auf unsere Anfrage
  assert.equal(learnContactFromReply(store, companyId, 'agent@ticketsystem.example', { strong: true }), 'set');
});

// ---------------------------------------------------------------- 2: Wächter nach der Löschung
function confirmedCase(store, companyId, erasedDaysAgo) {
  const { created: [id] } = createAccessDrafts(store, [companyId]);
  const erased = new Date(Date.now() - erasedDaysAgo * 864e5).toISOString();
  store.run("UPDATE messages SET status = 'sent', date = ?, message_id = '<access@x>' WHERE case_id = ?", erased, id);
  store.run(
    `INSERT INTO messages(case_id, direction, kind, to_addr, subject, body, status, date, message_id)
     VALUES(?, 'out', 'erasure', 'privacy@shop-beispiel.de', 'Löschung', 'Text', 'sent', ?, '<erasure@x>')`, id, erased,
  );
  store.run("UPDATE cases SET phase = 'erasure_sent' WHERE id = ?", id);
  caseAction(store, id, 'confirm_erasure');
  store.run('UPDATE cases SET erased_at = ? WHERE id = ?', erased, id);
  return id;
}

test('Wächter: erkennt Newsletter nach Löschung, ignoriert Karenzzeit und Antworten', () => {
  const { store, companyId, accountId } = setup();
  const caseId = confirmedCase(store, companyId, 30);
  const watch = loadWatch(store);
  const day = (n) => new Date(Date.now() - n * 864e5).toISOString();

  // innerhalb der Karenzzeit (7 Tage nach Löschung = vor 23 Tagen)
  assert.equal(violationTarget(watch, { accountId, from: 'news@mail.shop-beispiel.de', date: day(26), subject: 'Sale', newsletter: true }), null);
  // Antwort auf unsere Anfrage zählt nicht
  assert.equal(violationTarget(watch, { accountId, from: 'privacy@shop-beispiel.de', date: day(2), subject: 'Ihre Daten', inReplyTo: '<erasure@x>' }), null);
  // Korrespondenz zur Anfrage ohne Newsletter-Header zählt nicht
  assert.equal(violationTarget(watch, { accountId, from: 'privacy@shop-beispiel.de', date: day(2), subject: 'AW: Löschung' }), null);
  // andere Firma zählt nicht
  assert.equal(violationTarget(watch, { accountId, from: 'news@andere.de', date: day(2), subject: 'Sale', newsletter: true }), null);
  // Newsletter nach Karenzzeit = Verstoß
  const t = violationTarget(watch, { accountId, from: 'news@mail.shop-beispiel.de', date: day(2), subject: 'Neue Angebote', newsletter: true });
  assert.equal(t.caseId, caseId);
  assert.ok(recordViolation(store, t, { accountId, from: 'news@mail.shop-beispiel.de', subject: 'Neue Angebote', date: day(2), newsletter: true, sourceKey: 'mid:<n1@x>' }));
  // doppelte Erkennung (Scan + Abgleich) wird nur einmal gezählt
  assert.ok(!recordViolation(store, t, { accountId, from: 'news@mail.shop-beispiel.de', subject: 'Neue Angebote', date: day(2), newsletter: true, sourceKey: 'mid:<n1@x>' }));

  const k = caseDetail(store, caseId);
  assert.equal(k.violations, 1);
  assert.ok(k.watched);
  assert.deepEqual(k.actions.filter((a) => a !== 'reopen'), ['violation_notice', 'complaint', 'dismiss_violations']);
  assert.equal(listCompanies(store).find((c) => c.id === companyId).violations, 1);
});

test('Wächter: Widerspruch öffnet Vorgang mit Nachfrist, Beschwerde enthält Belege', async () => {
  const { store, companyId, accountId } = setup();
  const caseId = confirmedCase(store, companyId, 30);
  const t = violationTarget(loadWatch(store), { accountId, from: 'news@shop-beispiel.de', date: new Date().toISOString(), subject: 'Wir vermissen dich', newsletter: true });
  recordViolation(store, t, { accountId, from: 'news@shop-beispiel.de', subject: 'Wir vermissen dich', date: new Date().toISOString(), newsletter: true, sourceKey: 'k1' });

  const c = caseAction(store, caseId, 'complaint');
  assert.match(c.complaint.text, /trotz meines Widerspruchs/);
  assert.match(c.complaint.text, /Wir vermissen dich/);
  assert.doesNotMatch(c.complaint.text, /Frist von einem Monat/); // keine Fristverletzung behaupten

  const { messageId } = caseAction(store, caseId, 'violation_notice');
  let k = caseDetail(store, caseId);
  const draft = k.messages.find((m) => m.id === messageId);
  assert.equal(draft.kind, 'violation');
  assert.equal(draft.in_reply_to, '<erasure@x>');
  assert.match(draft.body, /Wir vermissen dich/);
  assert.ok(!k.actions.includes('violation_notice')); // kein zweiter Entwurf

  // Versand simulieren
  store.setSetting('settings', { ...store.settings(), demo: true });
  const { sendMessages } = await import('../server/sender.js');
  await sendMessages(store, [messageId], { update() {}, log() {} });
  k = caseDetail(store, caseId);
  assert.equal(k.phase, 'erasure_sent');
  assert.equal(k.closed_at, null);
  assert.equal(k.violations, 0); // jetzt „gemeldet“
  assert.equal(k.reminder_count, 1);
  assert.ok(k.due_at > new Date().toISOString());
  assert.ok(k.actions.includes('confirm_erasure'));
});

// ---------------------------------------------------------------- 1: Datensammler
test('Datensammler: werden angelegt, mit erweiterter Identifikation angeschrieben', () => {
  const { store, accountId } = setup();
  const before = listBrokers(store);
  // Ohne gewähltes Postfach keine Anfrage an Datensammler (sie haben dir nie geschrieben)
  assert.match(createAccessDrafts(store, ensureBrokers(store, ['crif'])).skipped[0].reason, /Postfach/);
  assert.ok(before.length >= 6);
  assert.ok(before.every((b) => b.companyId === null));
  const ids = ensureBrokers(store, ['schufa', 'azdirect', 'gibtsnicht']);
  assert.equal(ids.length, 2);
  assert.deepEqual(ensureBrokers(store, ['schufa']), [ids[0]]); // idempotent

  const { created } = createAccessDrafts(store, ids, { accountId });
  const schufa = caseDetail(store, created[0]);
  assert.equal(schufa.company.kind, 'broker');
  assert.equal(schufa.language, 'de');
  const body = schufa.messages[0].body;
  assert.match(body, /Geburtsdatum: 02\.04\.1990/);
  assert.match(body, /Frühere Anschriften: Altweg 2/);
  assert.match(body, /Scores/);
  assert.match(caseDetail(store, created[1]).messages[0].body, /von wem Sie meine Daten erhalten/);
  assert.equal(listBrokers(store).find((b) => b.key === 'schufa').phase, 'access_draft');
});

test('Normale Unternehmen bekommen kein Geburtsdatum', () => {
  const profile = { name: 'A', birthdate: '1990-04-02', previousAddresses: 'X', street: '', city: '' };
  const r = accessRequest({ lang: 'de', profile, emails: ['a@b.de'], company: { name: 'Shop', kind: 'sender' } });
  assert.doesNotMatch(r.body, /Geburtsdatum|Frühere/);
});

test('Migration: bestehende Datenbank ohne neue Spalten wird aktualisiert', () => {
  const store = new Store(':memory:');
  assert.equal(store.get('PRAGMA user_version').user_version, 6);
  assert.ok(store.all('PRAGMA table_info(company_links)').some((c) => c.name === 'login'));
  assert.ok(store.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'company_links'"));
  assert.ok(store.all('PRAGMA table_info(cases)').some((c) => c.name === 'claim_amount'));
  assert.ok(store.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'incidents'"));
  const cols = store.all('PRAGMA table_info(companies)').map((c) => c.name);
  for (const col of ['kind', 'category', 'contact_suggestion']) assert.ok(cols.includes(col));
  const msgCols = store.all('PRAGMA table_info(messages)').map((c) => c.name);
  for (const col of ['imap_folder', 'imap_uid', 'filed_folder']) assert.ok(msgCols.includes(col));
});
