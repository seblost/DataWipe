import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/db.js';
import { upsertSenders } from '../server/companies.js';
import { createIncident, updateIncident, getIncident, assessClaim, limitationFor, spamTrend, listIncidents } from '../server/incidents.js';
import { createAccessDrafts, createIncidentAccess, createClaim, caseAction, caseDetail, incidentCases } from '../server/cases.js';
import { sendMessages } from '../server/sender.js';
import { subfolderFor } from '../server/filing.js';

function setup() {
  const store = new Store(':memory:');
  store.setSetting('profile', { name: 'Test Person' });
  store.setSetting('settings', { demo: true, sendDelaySec: 0, claimDays: 14 });
  const accountId = Number(store.run(
    `INSERT INTO accounts(label, email, username, password, imap_host, imap_port, smtp_host, smtp_port)
     VALUES('t', 'ich@gmx.de', 'ich@gmx.de', 'pw', 'x', 993, 'x', 587)`,
  ).lastInsertRowid);
  upsertSenders(store, accountId, new Map([['news@shop.de', { address: 'news@shop.de', name: 'Shop', count: 5 }]]), new Set());
  const companyId = store.get("SELECT id FROM companies WHERE key = 'domain:shop.de'").id;
  store.run("UPDATE companies SET contact_email = 'datenschutz@shop.de' WHERE id = ?", companyId);
  const incident = (over = {}) => createIncident(store, {
    accountId, companyId, title: 'Hackerangriff auf Kundendatenbank', notified_at: new Date().toISOString().slice(0, 10),
    data_types: ['email'], description: '', ...over,
  });
  return { store, accountId, companyId, incident };
}

test('Verjährung: 3 Jahre ab Ende des Jahres der Kenntnis', () => {
  const l = limitationFor('2025-03-10T12:00:00Z', new Date('2026-11-30T12:00:00Z'));
  assert.equal(new Date(l.deadline).getFullYear(), 2028);
  assert.equal(new Date(l.deadline).getMonth(), 11);
  assert.ok(!l.expired && !l.soon);
  assert.ok(limitationFor('2022-05-01T12:00:00Z', new Date('2026-01-10T12:00:00Z')).expired);
  assert.ok(limitationFor('2023-05-01T12:00:00Z', new Date('2026-09-01T12:00:00Z')).soon);
});

test('Einschätzung: schwacher und gut begründeter Fall, Orientierungsbetrag', () => {
  const { store, incident } = setup();
  const weak = getIncident(store, incident({ title: 'Hinweis zu Ihrem Konto', data_types: ['email'] }).id);
  const w = assessClaim(store, weak);
  assert.equal(w.level, 'schwach');
  assert.equal(w.suggested.total, 100);
  assert.ok(w.warnings.some((x) => /Dritte/.test(x)));

  const strong = incident({ data_types: ['email', 'bank', 'password'] });
  updateIncident(store, strong.id, { consequences: ['fraud', 'phishing', 'quatsch'], costs: '25,50' });
  const s = assessClaim(store, getIncident(store, strong.id));
  assert.equal(s.level, 'gut');
  // 100 (Kontrollverlust) + 200 (Bank) + 100 (Passwort) + 300 (Betrug) + 100 (Phishing)
  assert.equal(s.suggested.immaterial, 800);
  assert.equal(s.suggested.material, 25.5);
  assert.equal(s.suggested.total, 825.5);
  assert.deepEqual(getIncident(store, strong.id).consequences, ['fraud', 'phishing']);

  const old = getIncident(store, incident({ notified_at: '2021-02-01' }).id);
  assert.equal(assessClaim(store, old).level, 'verjaehrt');
});

test('Spam-Indiz aus dem lokalen Scan', () => {
  const { store, accountId } = setup();
  const around = new Date();
  around.setMonth(around.getMonth() - 3);
  const at = (monthOffset, i) => new Date(around.getFullYear(), around.getMonth() + monthOffset, 5 + i).toISOString();
  let n = 0;
  const add = (monthOffset, count) => {
    for (let i = 0; i < count; i++) {
      store.run('INSERT INTO senders(account_id, address, domain, count, first_seen) VALUES(?, ?, ?, 1, ?)',
        accountId, `x${n++}@spam.example`, 'spam.example', at(monthOffset, i));
    }
  };
  for (let m = -6; m < 0; m++) add(m, 1);
  for (let m = 0; m < 3; m++) add(m, 6);
  store.run("UPDATE accounts SET last_scan_at = '2026-01-01' WHERE id = ?", accountId);
  const t = spamTrend(store, accountId, around.toISOString());
  assert.equal(t.buckets.length, 12);
  assert.equal(t.avgBefore, 1);
  assert.ok(t.avgAfter >= 4);
  assert.ok(t.notable);
});

test('Auskunft zum Vorfall: Schreiben fragt gezielt nach dem Vorfall', () => {
  const { store, incident } = setup();
  const inc = incident();
  const r = createIncidentAccess(store, inc.id);
  assert.equal(r.existing, false);
  const k = caseDetail(store, r.caseId);
  assert.equal(k.kind, 'dsgvo');
  assert.equal(k.linkedIncident.id, inc.id);
  assert.match(k.messages[0].body, /Art\. 15 der Datenschutz-Grundverordnung/);
  assert.match(k.messages[0].body, /Anlass ist der von Ihnen am .* mitgeteilte Datenschutzvorfall/);
  assert.match(k.messages[0].body, /Art\. 33 DSGVO/);
  // läuft schon ein Vorgang → kein zweiter
  assert.deepEqual(createIncidentAccess(store, inc.id), { caseId: r.caseId, existing: true });
  // Vorschläge können noch nicht angefragt werden
  updateIncident(store, inc.id, { status: 'vorschlag' });
  assert.throws(() => createIncidentAccess(store, inc.id), /bestätigen/);
});

test('Forderung: Schreiben, Frist, Zahlung – blockiert keine Auskunft', async () => {
  const { store, companyId, accountId, incident } = setup();
  const inc = incident({ data_types: ['email', 'bank'] });
  updateIncident(store, inc.id, { consequences: ['phishing'], costs: 12, consequence_notes: 'Seit März täglich Phishing-SMS.' });
  assert.throws(() => createClaim(store, inc.id, 0), /Betrag/);
  assert.throws(() => createClaim(store, inc.id, 'abc'), /Betrag/);
  const { caseId } = createClaim(store, inc.id, '450');
  let k = caseDetail(store, caseId);
  assert.equal(k.kind, 'claim');
  assert.equal(k.phase, 'claim_draft');
  assert.equal(k.claim_amount, 450);
  const body = k.messages[0].body;
  assert.match(k.messages[0].subject, /Schadensersatz nach Art\. 82 DSGVO/);
  assert.match(body, /450,00 €/);
  assert.match(body, /E-Mail-Adresse, Bankverbindung/);
  assert.match(body, /Phishing/);
  assert.match(body, /12,00 €/);
  assert.match(body, /Seit März täglich Phishing-SMS\./);
  assert.match(body, /VI ZR 10\/24/);
  assert.match(body, /innerhalb von 14 Tagen/);
  assert.doesNotMatch(body, /IBAN|DE\d{2}/);
  assert.equal(k.messages[0].to_addr, 'datenschutz@shop.de');
  assert.equal(createClaim(store, inc.id, 100).existing, true);

  // Eine offene Forderung blockiert keine normale DSGVO-Anfrage
  assert.equal(createAccessDrafts(store, [companyId], { accountId }).created.length, 1);

  // Versand (Demo) → Frist 14 Tage
  await sendMessages(store, [k.messages[0].id], { update() {}, log() {} });
  k = caseDetail(store, caseId);
  assert.equal(k.phase, 'claim_sent');
  const days = Math.round((new Date(k.due_at) - Date.now()) / 864e5);
  assert.ok(days >= 13 && days <= 15, `Frist ${days} Tage`);
  assert.deepEqual(k.actions, ['claim_paid', 'claim_rejected', 'close']);
  assert.equal(listIncidents(store, accountId)[0].claim_phase, 'claim_sent');

  // Antworten auf die Forderung landen im Ordner „Schadensersatz“
  store.run("INSERT INTO messages(case_id, direction, kind, status, date) VALUES(?, 'in', 'reply', 'received', ?)", caseId, new Date().toISOString());
  const reply = store.get("SELECT * FROM messages WHERE case_id = ? AND direction = 'in'", caseId);
  assert.equal(subfolderFor(store, reply), 'claim');

  caseAction(store, caseId, 'claim_paid', { amount: '300' });
  k = caseDetail(store, caseId);
  assert.equal(k.phase, 'claim_paid');
  assert.equal(k.paid_amount, 300);
  assert.ok(k.closed_at);
  assert.equal(incidentCases(store, inc.id).claim.paid_amount, 300);
});

test('Forderung: Ablehnung und Fristablauf zeigen die nächsten Schritte, Erinnerung mit letzter Frist', () => {
  const { store, incident } = setup();
  const inc = incident();
  const { caseId } = createClaim(store, inc.id, 100);
  const past = new Date(Date.now() - 20 * 864e5).toISOString();
  store.run("UPDATE messages SET status = 'sent', date = ?, message_id = '<c1@x>' WHERE case_id = ?", past, caseId);
  store.run("UPDATE cases SET phase = 'claim_sent', due_at = ? WHERE id = ?", new Date(Date.now() - 864e5).toISOString(), caseId);
  let k = caseDetail(store, caseId);
  assert.ok(k.overdue);
  assert.ok(k.actions.includes('reminder'));
  assert.ok(!k.actions.includes('complaint'));
  assert.ok(!k.nextSteps);
  const { messageId } = caseAction(store, caseId, 'reminder');
  const rem = caseDetail(store, caseId).messages.find((m) => m.id === messageId);
  assert.match(rem.body, /letzte Frist/);
  assert.equal(rem.in_reply_to, '<c1@x>');

  store.run("UPDATE messages SET status = 'sent' WHERE id = ?", messageId);
  store.run('UPDATE cases SET reminder_count = 1 WHERE id = ?', caseId);
  k = caseDetail(store, caseId);
  assert.ok(k.nextSteps);
  assert.ok(!k.actions.includes('reminder'));

  caseAction(store, caseId, 'claim_rejected');
  k = caseDetail(store, caseId);
  assert.equal(k.phase, 'claim_rejected');
  assert.ok(k.nextSteps);
  caseAction(store, caseId, 'reopen');
  assert.equal(caseDetail(store, caseId).phase, 'claim_sent');
});
