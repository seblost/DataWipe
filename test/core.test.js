import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonthsDeadline, addDaysDeadline } from '../server/dates.js';
import { baseDomain, companyKeyFor, languageFor, isFreemail } from '../server/domains.js';
import { extractEmails, heuristicCandidates } from '../server/contacts.js';
import { accessRequest, erasureRequest } from '../server/templates.js';

const local = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test('Monatsfrist nach Art. 12 Abs. 3 DSGVO', () => {
  assert.equal(local(addMonthsDeadline(new Date(2026, 0, 15, 10).toISOString())), '2026-02-15');
  // 31. Januar -> letzter Februartag
  assert.equal(local(addMonthsDeadline(new Date(2026, 0, 31, 10).toISOString())), '2026-02-28');
  assert.equal(local(addMonthsDeadline(new Date(2028, 0, 31, 10).toISOString())), '2028-02-29');
  // Jahreswechsel
  assert.equal(local(addMonthsDeadline(new Date(2026, 11, 20, 10).toISOString())), '2027-01-20');
  // Fristende ist Tagesende
  assert.equal(new Date(addMonthsDeadline(new Date(2026, 4, 3, 8).toISOString())).getHours(), 23);
  assert.equal(local(addDaysDeadline(new Date(2026, 10, 15, 10).toISOString(), 14)), '2026-11-29');
});

test('Domains werden gruppiert', () => {
  assert.equal(baseDomain('newsletter@news.mail.zalando.de'), 'zalando.de');
  assert.equal(baseDomain('x@shop.example.co.uk'), 'example.co.uk');
  assert.equal(companyKeyFor('zalando-lounge.de'), 'known:zalando');
  assert.equal(companyKeyFor('mail.zalando.de'), 'known:zalando');
  assert.equal(companyKeyFor('irgendwas.de'), 'domain:irgendwas.de');
  assert.ok(isFreemail('gmx.de'));
  assert.ok(!isFreemail('zalando.de'));
});

test('Sprache nach Domain', () => {
  assert.equal(languageFor(['zalando.de']), 'de');
  assert.equal(languageFor(['spotify.com']), 'en');
  assert.equal(languageFor(['example.com'], 'datenschutz@example.at'), 'de');
});

test('E-Mail-Adressen inkl. Verschleierung erkennen', () => {
  const html = `
    <p>Datenschutzbeauftragter: <a href="mailto:datenschutz@firma.de?subject=x">schreiben</a></p>
    <p>privacy [at] firma [dot] de</p>
    <p>info(at)firma.de</p>
    <p>kontakt&#64;firma.de</p>
    <a href="mailto:dpo@firma.de),">x</a> (dpo@firma.de).
    <img src="logo@2x.png">`;
  const found = extractEmails(html);
  for (const e of ['datenschutz@firma.de', 'privacy@firma.de', 'info@firma.de', 'kontakt@firma.de']) {
    assert.ok(found.includes(e), `${e} fehlt in ${found}`);
  }
  assert.ok(!found.some((e) => e.endsWith('.png')));
  assert.equal(found.filter((e) => e.startsWith('dpo@')).length, 1, `Duplikate: ${found}`);
  assert.ok(found.includes('dpo@firma.de'));
  assert.deepEqual(heuristicCandidates('shop.firma.de', 'de').map((c) => c.email), ['datenschutz@firma.de', 'privacy@firma.de']);
});

test('Schreiben enthalten Pflichtangaben', () => {
  const profile = { name: 'Erika Mustermann', street: '', zip: '', city: '', country: 'Deutschland' };
  const a = accessRequest({ lang: 'de', profile, emails: ['e@x.de', 'e2@y.de'], company: { name: 'ACME' } });
  assert.match(a.subject, /Art\. 15 DSGVO/);
  assert.match(a.body, /Art\. 15 Abs\. 3/);
  assert.match(a.body, /innerhalb eines Monats/);
  assert.match(a.body, /E-Mail-Adressen: e@x\.de, e2@y\.de/);
  assert.doesNotMatch(a.body, /Anschrift/); // keine leere Anschrift
  const e = erasureRequest({ lang: 'en', profile, emails: ['e@x.de'], company: { name: 'ACME' }, accessSentAt: '2026-10-01T10:00:00Z' });
  assert.match(e.subject, /Art\. 17 GDPR/);
  assert.match(e.body, /Art\. 19 GDPR/);
  assert.match(e.body, /1 October 2026/);
});
