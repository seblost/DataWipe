import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/db.js';
import { upsertSenders, listCompanies, addCompanyManually, searchSenders, mergeCompanies } from '../server/companies.js';
import { createAccessDrafts, caseDetail } from '../server/cases.js';
import { createIncident } from '../server/incidents.js';

function setup() {
  const store = new Store(':memory:');
  store.setSetting('profile', { name: 'Test Person' });
  const add = (email) => Number(store.run(
    `INSERT INTO accounts(label, email, username, password, imap_host, imap_port, smtp_host, smtp_port)
     VALUES(?, ?, ?, 'pw', 'x', 993, 'x', 587)`, email, email, email,
  ).lastInsertRowid);
  const a1 = add('privat@gmx.de');
  const a2 = add('shop@web.de');
  const s = (address, name, count) => [address, { address, name, count, first: '2025-01-01T00:00:00Z', last: '2026-01-01T00:00:00Z' }];
  upsertSenders(store, a1, new Map([
    s('news@laden-beispiel.de', 'Laden', 4),
    s('schreinerei.holz@gmx.de', 'Schreinerei Holz', 3), // kleine Firma mit Freemail-Adresse
  ]), new Set(['privat@gmx.de', 'shop@web.de']));
  return { store, a1, a2 };
}

test('Absendersuche erklärt, warum ein Absender fehlt', () => {
  const { store, a1, a2 } = setup();
  const laden = listCompanies(store, a1).find((c) => c.name === 'Laden');
  assert.equal(searchSenders(store, 'laden-beispiel', a1)[0].reason, 'sichtbar');
  store.run("UPDATE companies SET status = 'ignoriert' WHERE id = ?", laden.id);
  assert.equal(searchSenders(store, 'Laden', a1)[0].reason, 'ignoriert');
  const priv = searchSenders(store, 'schreinerei', a1)[0];
  assert.equal(priv.reason, 'privat');
  assert.equal(priv.company_id, null);
  assert.deepEqual(searchSenders(store, 'laden', a2), []); // anderes Postfach
  assert.deepEqual(searchSenders(store, 'l', a1), []);     // zu kurz
});

test('Hinzufügen per Website: erscheint im Postfach, auch ohne Mails im Scan', () => {
  const { store, a1, a2 } = setup();
  assert.throws(() => addCompanyManually(store, { input: '' }), /E-Mail-Adresse des Absenders/);
  assert.throws(() => addCompanyManually(store, { input: 'kein text' }), /weder/);
  const id = addCompanyManually(store, { input: 'https://www.versand-beispiel.de/impressum', name: 'Versand Beispiel GmbH', accountId: a2 });
  const c = listCompanies(store, a2).find((x) => x.id === id);
  assert.equal(c.name, 'Versand Beispiel GmbH');
  assert.deepEqual(c.domains, ['versand-beispiel.de']);
  assert.ok(c.manual);
  assert.ok(!listCompanies(store, a1).some((x) => x.id === id));
  // nochmal → dasselbe Unternehmen, kein Duplikat
  assert.equal(addCompanyManually(store, { input: 'info@versand-beispiel.de', accountId: a2 }), id);
  // Auskunft aus „Alle Postfächer“ geht an das zugeordnete Postfach
  const r = createAccessDrafts(store, [id]);
  assert.equal(r.created.length, 1);
  assert.equal(caseDetail(store, r.created[0]).account_id, a2);
});

test('Hinzufügen per Freemail-Adresse: eigenes Unternehmen, bisherige Mails werden zugeordnet', () => {
  const { store, a1 } = setup();
  assert.throws(() => addCompanyManually(store, { input: 'gmx.de', accountId: a1 }), /vollständige Absender-Adresse/);
  const id = addCompanyManually(store, { input: 'Schreinerei.Holz@gmx.de', name: 'Schreinerei Holz', accountId: a1 });
  const c = listCompanies(store, a1).find((x) => x.id === id);
  assert.equal(c.name, 'Schreinerei Holz');
  assert.equal(c.mail_count, 3);             // vorhandene Mails übernommen
  assert.equal(c.contact_email, 'schreinerei.holz@gmx.de');
  assert.deepEqual(c.domains, []);
  assert.ok(!listCompanies(store).some((x) => x.name.toLowerCase() === 'gmx')); // kein „GMX“-Unternehmen
  assert.equal(searchSenders(store, 'schreinerei', a1)[0].reason, 'sichtbar');
});

test('Ignorierte Firma wird beim Hinzufügen wieder sichtbar; Zusammenführen behält die Zuordnung', () => {
  const { store, a1, a2 } = setup();
  const laden = listCompanies(store, a1).find((c) => c.name === 'Laden');
  store.run("UPDATE companies SET status = 'ignoriert' WHERE id = ?", laden.id);
  assert.equal(addCompanyManually(store, { input: 'laden-beispiel.de', accountId: a1 }), laden.id);
  assert.equal(listCompanies(store, a1).find((c) => c.id === laden.id).status, 'aktiv');

  const other = addCompanyManually(store, { input: 'laden-shop-beispiel.de', name: 'Laden Shop', accountId: a2 });
  mergeCompanies(store, laden.id, [other]);
  assert.ok(listCompanies(store, a2).some((c) => c.id === laden.id));
});

test('Vorfall für ein Unternehmen mit Freemail-Adresse erfassen', () => {
  const { store, a1 } = setup();
  const inc = createIncident(store, { accountId: a1, domain: 'schreinerei.holz@gmx.de', title: 'Laptop gestohlen', data_types: ['address'] });
  const c = listCompanies(store, a1).find((x) => x.id === inc.company_id);
  assert.equal(c.contact_email, 'schreinerei.holz@gmx.de');
  assert.equal(c.incident_count, 1);
});
