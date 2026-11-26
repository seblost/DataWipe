import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/db.js';
import { upsertSenders, listCompanies } from '../server/companies.js';
import { createAccessDrafts, caseAction, caseDetail, listCases } from '../server/cases.js';
import { loadWatch, violationTarget } from '../server/watch.js';
import { listBrokers, ensureBrokers } from '../server/brokers.js';
import { exportCsv } from '../server/export.js';

/** Zwei Postfächer: Zalando schreibt an beide, Kino nur an das zweite. */
function setup() {
  const store = new Store(':memory:');
  store.setSetting('profile', { name: 'Test Person' });
  const addAccount = (email) => Number(store.run(
    `INSERT INTO accounts(label, email, username, password, imap_host, imap_port, smtp_host, smtp_port)
     VALUES(?, ?, ?, 'pw', 'x', 993, 'x', 587)`, email, email, email,
  ).lastInsertRowid);
  const a1 = addAccount('privat@gmx.de');
  const a2 = addAccount('shop@web.de');
  const own = new Set(['privat@gmx.de', 'shop@web.de']);
  const s = (address, count) => [address, { address, count, first: '2025-01-01T00:00:00Z', last: '2026-01-01T00:00:00Z' }];
  upsertSenders(store, a1, new Map([s('news@zalando.de', 10), s('info@otto.de', 4)]), own);
  upsertSenders(store, a2, new Map([s('info@zalando.de', 3), s('news@kino-beispiel.de', 7)]), own);
  const cid = (key) => store.get('SELECT id FROM companies WHERE key = ?', key).id;
  return { store, a1, a2, zalando: cid('known:zalando'), otto: cid('known:otto'), kino: cid('domain:kino-beispiel.de') };
}

test('Unternehmensliste je Postfach – Zahlen nur aus diesem Postfach', () => {
  const { store, a1, a2 } = setup();
  const names = (list) => list.map((c) => c.name).sort();
  assert.deepEqual(names(listCompanies(store, a1)), ['OTTO', 'Zalando']);
  assert.deepEqual(names(listCompanies(store, a2)), ['Kino-beispiel', 'Zalando']);
  assert.equal(listCompanies(store, a1).find((c) => c.name === 'Zalando').mail_count, 10);
  assert.equal(listCompanies(store, a2).find((c) => c.name === 'Zalando').mail_count, 3);
  // Alle Postfächer: Summe + Kennzeichnung der Postfächer
  const all = listCompanies(store).find((c) => c.name === 'Zalando');
  assert.equal(all.mail_count, 13);
  assert.deepEqual(all.account_ids.sort(), [a1, a2]);
});

test('Je Postfach ein eigener Vorgang, der nur die eigene Adresse nennt', () => {
  const { store, a1, a2, zalando } = setup();
  const r1 = createAccessDrafts(store, [zalando], { accountId: a1 });
  assert.equal(r1.created.length, 1);
  const k1 = caseDetail(store, r1.created[0]);
  assert.equal(k1.account_id, a1);
  assert.match(k1.messages[0].body, /privat@gmx\.de/);
  assert.doesNotMatch(k1.messages[0].body, /shop@web\.de/);

  // Gleiches Postfach erneut → übersprungen; anderes Postfach → eigener Vorgang
  assert.equal(createAccessDrafts(store, [zalando], { accountId: a1 }).skipped.length, 1);
  const r2 = createAccessDrafts(store, [zalando], { accountId: a2 });
  assert.equal(r2.created.length, 1);
  assert.match(caseDetail(store, r2.created[0]).messages[0].body, /shop@web\.de/);
  assert.doesNotMatch(caseDetail(store, r2.created[0]).messages[0].body, /privat@gmx\.de/);

  assert.deepEqual(listCases(store, a1).map((k) => k.id), [r1.created[0]]);
  assert.deepEqual(listCases(store, a2).map((k) => k.id), [r2.created[0]]);
  assert.equal(listCases(store).length, 2);
  assert.equal(listCompanies(store).find((c) => c.id === zalando).open_cases, 2);
  assert.equal(listCompanies(store, a1).find((c) => c.id === zalando).open_cases, 1);
});

test('„Alle Postfächer“: je Postfach mit Mails eine Anfrage, bestehende werden übersprungen', () => {
  const { store, a1, a2, zalando, kino } = setup();
  createAccessDrafts(store, [zalando], { accountId: a1 });
  const r = createAccessDrafts(store, [zalando, kino]);
  // Zalando a1 läuft schon → nur a2; Kino nur in a2
  assert.equal(r.created.length, 2);
  assert.equal(r.skipped.length, 1);
  assert.match(r.skipped[0].reason, /privat@gmx\.de/);
  assert.deepEqual(r.created.map((id) => caseDetail(store, id).account_id), [a2, a2]);
});

test('Wächter gilt nur für das Postfach, in dem gelöscht wurde', () => {
  const { store, a1, a2, zalando } = setup();
  const { created: [id] } = createAccessDrafts(store, [zalando], { accountId: a1 });
  store.run("UPDATE cases SET phase = 'erasure_sent' WHERE id = ?", id);
  caseAction(store, id, 'confirm_erasure');
  store.run('UPDATE cases SET erased_at = ? WHERE id = ?', new Date(Date.now() - 30 * 864e5).toISOString(), id);
  const watch = loadWatch(store);
  const mail = { from: 'news@zalando.de', date: new Date().toISOString(), subject: 'Sale', newsletter: true };
  assert.equal(violationTarget(watch, { ...mail, accountId: a1 }).caseId, id);
  // In Postfach 2 wurde (noch) nicht gelöscht → kein Verstoß
  assert.equal(violationTarget(watch, { ...mail, accountId: a2 }), null);
});

test('Datensammler-Status und Export je Postfach', () => {
  const { store, a1, a2 } = setup();
  const [schufa] = ensureBrokers(store, ['schufa']);
  createAccessDrafts(store, [schufa], { accountId: a2 });
  assert.equal(listBrokers(store, a1).find((b) => b.key === 'schufa').phase, null);
  assert.equal(listBrokers(store, a2).find((b) => b.key === 'schufa').phase, 'access_draft');
  assert.match(exportCsv(store, a2), /SCHUFA.*shop@web\.de/);
  assert.doesNotMatch(exportCsv(store, a1), /SCHUFA/);
});
