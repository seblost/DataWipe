import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/db.js';
import { upsertSenders, listCompanies } from '../server/companies.js';
import { createAccessDrafts, caseDetail } from '../server/cases.js';
import { previewImport, commitImport, hostOf } from '../server/importer.js';
import { parsePasswordExport, parseCsv } from '../public/pwimport.js';

// Fiktive Exporte (Struktur wie Bitwarden) – Passwörter dürfen nirgends auftauchen
const SECRET = 'GeHeIm-Passwort-123';
const BITWARDEN_JSON = JSON.stringify({
  encrypted: false,
  folders: [],
  items: [
    { type: 1, name: 'Zalando', notes: 'geheime Notiz', login: { username: 'privat@gmx.de', password: SECRET, totp: 'otpauth://x', uris: [{ uri: 'https://www.zalando.de/login' }] } },
    { type: 1, name: 'Kinoportal', login: { username: 'filmfan77', password: SECRET, uris: [{ uri: 'https://konto.kinoportal-beispiel.de' }, { uri: 'androidapp://de.kino.app' }] } },
    { type: 1, name: 'YouTube', login: { username: 'shop@web.de', password: SECRET, uris: [{ uri: 'https://youtube.com' }] } },
    { type: 1, name: 'Google', login: { username: 'shop@web.de', password: SECRET, uris: [{ uri: 'accounts.google.com' }] } },
    { type: 1, name: 'Router', login: { username: 'admin', password: SECRET, uris: [{ uri: 'http://192.168.178.1' }, { uri: 'http://fritz.box' }] } },
    { type: 1, name: 'GMX', login: { username: 'privat@gmx.de', password: SECRET, uris: [{ uri: 'https://www.gmx.net' }] } },
    { type: 2, name: 'Sichere Notiz', notes: SECRET },
  ],
});
const BITWARDEN_CSV = `folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp
,,login,Zalando,"Notiz mit, Komma",,0,"https://www.zalando.de,https://zalando-lounge.de",privat@gmx.de,${SECRET},
,,login,Pizza,,,0,https://pizza-beispiel.de,pizzafan,${SECRET},
,,note,Notiz,${SECRET},,0,,,,
`;

function setup() {
  const store = new Store(':memory:');
  store.setSetting('profile', { name: 'Test Person' });
  const add = (email) => Number(store.run(
    `INSERT INTO accounts(label, email, username, password, imap_host, imap_port, smtp_host, smtp_port)
     VALUES(?, ?, ?, 'pw', 'x', 993, 'x', 587)`, email, email, email,
  ).lastInsertRowid);
  const a1 = add('privat@gmx.de');
  const a2 = add('shop@web.de');
  upsertSenders(store, a1, new Map([['news@zalando.de', { address: 'news@zalando.de', name: 'Zalando', count: 9 }]]), new Set(['privat@gmx.de', 'shop@web.de']));
  return { store, a1, a2 };
}

test('Browser-Parser: Bitwarden JSON/CSV – nur Name, Websites, Benutzername', () => {
  const j = parsePasswordExport(BITWARDEN_JSON, 'bitwarden_export.json');
  assert.equal(j.format, 'Bitwarden (JSON)');
  assert.equal(j.entries.length, 6); // Notiz (type 2) übersprungen
  assert.deepEqual(Object.keys(j.entries[0]).sort(), ['hosts', 'name', 'username']);
  assert.ok(!JSON.stringify(j).includes(SECRET));
  assert.ok(!JSON.stringify(j).includes('geheime Notiz'));

  const c = parsePasswordExport(BITWARDEN_CSV, 'export.csv');
  assert.equal(c.format, 'Bitwarden (CSV)');
  assert.deepEqual(c.entries[0].hosts, ['https://www.zalando.de', 'https://zalando-lounge.de']);
  assert.ok(!JSON.stringify(c).includes(SECRET));

  assert.throws(() => parsePasswordExport(JSON.stringify({ encrypted: true, data: 'x' }), 'a.json'), /verschlüsselter/);
  assert.throws(() => parsePasswordExport('name;user\nX;y', 'a.csv'), /Spalte mit Websites/);
  // Chrome-Format
  const chrome = parsePasswordExport('name,url,username,password,note\nOtto,https://www.otto.de/,ich@x.de,pw,', 'Chrome Passwords.csv');
  assert.deepEqual(chrome.entries[0], { name: 'Otto', hosts: ['https://www.otto.de/'], username: 'ich@x.de' });
  assert.deepEqual(parseCsv('a;b\n"x;1";"y ""z"""\n'), [['a', 'b'], ['x;1', 'y "z"']]);
});

test('Hosts: Apps, IPs und lokale Adressen werden übersprungen', () => {
  assert.equal(hostOf('https://www.zalando.de/login?x=1'), 'zalando.de');
  assert.equal(hostOf('accounts.google.com'), 'accounts.google.com');
  assert.equal(hostOf('androidapp://de.kino.app'), null);
  assert.equal(hostOf('http://192.168.178.1'), null);
  assert.equal(hostOf('http://fritz.box'), null);
  assert.equal(hostOf('localhost:8080'), null);
});

test('Vorschau: gruppiert, ordnet Postfach über den Login zu, wählt sinnvoll vor', () => {
  const { store, a1, a2 } = setup();
  const { entries } = parsePasswordExport(BITWARDEN_JSON, 'x.json');
  const p = previewImport(store, entries, a1);
  assert.equal(p.skipped, 1); // Router
  const by = Object.fromEntries(p.items.map((i) => [i.name, i]));
  // YouTube + Google → ein Unternehmen (bekannte Gruppe)
  assert.ok(by.Google);
  assert.ok(!by.YouTube);
  assert.equal(by.Google.entries, 2);
  assert.equal(by.Google.accountId, a2);       // Login shop@web.de → Postfach 2
  assert.ok(by.Google.accountMatched);
  assert.equal(by.Zalando.accountId, a1);
  assert.ok(by.Zalando.alreadyThere);           // schreibt schon an Postfach 1
  assert.equal(by.Zalando.selected, false);
  assert.equal(by.Kinoportal.accountId, a1);    // kein passender Login → gewähltes Postfach
  assert.equal(by.Kinoportal.selected, true);
  assert.deepEqual(by.Kinoportal.logins, ['filmfan77']);
  const gmx = p.items.find((i) => i.domains.includes('gmx.net'));
  assert.ok(gmx.provider);
  assert.equal(gmx.selected, false);            // E-Mail-Anbieter nicht vorauswählen
});

test('Import: Unternehmen erscheinen im Postfach, Benutzername steht im Schreiben', () => {
  const { store, a1, a2 } = setup();
  const { entries } = parsePasswordExport(BITWARDEN_JSON, 'x.json');
  const p = previewImport(store, entries, a1);
  const chosen = p.items.filter((i) => i.selected).map((i) => ({ domain: i.domains[0], name: i.name, accountId: i.accountId, logins: i.logins }));
  const r = commitImport(store, chosen);
  assert.equal(r.linked, 2); // Kinoportal (a1), Google (a2)
  const kino = listCompanies(store, a1).find((c) => c.name === 'Kinoportal');
  assert.ok(kino);
  assert.ok(kino.has_login);
  assert.equal(kino.mail_count, 0);
  assert.ok(listCompanies(store, a2).some((c) => c.name === 'Google' && c.has_login));
  assert.ok(!listCompanies(store, a1).some((c) => c.name === 'Google'));

  const { created: [id] } = createAccessDrafts(store, [kino.id], { accountId: a1 });
  const body = caseDetail(store, id).messages[0].body;
  assert.match(body, /Benutzername \(Kundenkonto\): filmfan77/);
  assert.match(body, /E-Mail-Adresse: privat@gmx\.de/);

  // Login = eigene Postfach-Adresse wird nicht doppelt genannt, fremde Postfach-Adresse nie
  commitImport(store, [{ domain: 'pizza-beispiel.de', name: 'Pizza', accountId: a1, logins: ['privat@gmx.de', 'shop@web.de', 'pizzafan'] }]);
  const pizza = listCompanies(store, a1).find((c) => c.name === 'Pizza');
  const { created: [pid] } = createAccessDrafts(store, [pizza.id], { accountId: a1 });
  const pbody = caseDetail(store, pid).messages[0].body;
  assert.match(pbody, /Benutzername \(Kundenkonto\): pizzafan\n/);
  assert.doesNotMatch(pbody, /shop@web\.de/);

  // erneuter Import: keine Duplikate
  commitImport(store, chosen);
  assert.equal(listCompanies(store, a1).filter((c) => c.name === 'Kinoportal').length, 1);
});
