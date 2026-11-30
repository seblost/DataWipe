// Demo-Modus mit erfundenen Beispieldaten in ./demo-data – es wird nichts versendet und kein Postfach kontaktiert.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { start } from './index.js';
import { upsertSenders } from './companies.js';
import { createAccessDrafts } from './cases.js';
import { addMonthsDeadline } from './dates.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
// Optional: --dir=<Ordner> und --port=<Port>, um mehrere Demo-Instanzen parallel zu betreiben
const dataDir = arg('dir') ? path.resolve(arg('dir')) : path.join(root, 'demo-data');
if (process.argv.includes('--reset')) fs.rmSync(dataDir, { recursive: true, force: true });
fs.mkdirSync(dataDir, { recursive: true });

function seed(store) {
  store.setSetting('settings', { ...store.settings(), demo: true, sendDelaySec: 0 });
  if (store.get('SELECT COUNT(*) n FROM accounts').n) return;
  store.setSetting('profile', { name: 'Erika Mustermann', street: 'Musterstraße 1', zip: '12345', city: 'Musterstadt', country: 'Deutschland', state: 'Berlin' });
  const acc = store.run(
    `INSERT INTO accounts(label, email, username, password, imap_host, imap_port, imap_secure, smtp_host, smtp_port, smtp_secure, sent_folder)
     VALUES('Demo GMX', 'erika.demo@gmx.de', 'erika.demo@gmx.de', 'demo', 'imap.gmx.net', 993, 1, 'mail.gmx.net', 587, 0, 'Gesendet')`,
  );
  const accountId = Number(acc.lastInsertRowid);
  const days = (n) => new Date(Date.now() - n * 864e5).toISOString();
  const senders = [
    ['newsletter@zalando.de', 'Zalando', 214, 2400, 3, true, 'Neue Styles für dich'],
    ['info@news.otto.de', 'OTTO', 96, 1900, 10, true, 'Nur heute: 20 % Rabatt'],
    ['no-reply@spotify.com', 'Spotify', 41, 2100, 20, true, 'Dein Jahresrückblick'],
    ['info@mailing.fitness-studio-beispiel.de', 'FitBeispiel Studio', 33, 1500, 400, true, 'Wir vermissen dich!'],
    ['service@reisebuero-sonnenschein.de', 'Reisebüro Sonnenschein', 12, 1300, 700, false, 'Ihre Buchungsbestätigung'],
    ['newsletter@moebelhaus-beispiel.de', 'Möbelhaus Beispiel', 58, 1100, 30, true, 'Herbst-Sale'],
    ['hello@app-beispiel.io', 'Beispiel App', 9, 800, 300, true, 'Welcome to Beispiel App'],
    ['noreply@booking.com', 'Booking.com', 27, 1700, 60, true, 'Ihre nächste Reise'],
    ['kundenservice@telekom.de', 'Telekom', 15, 2000, 90, false, 'Ihre Rechnung'],
    ['max.freund@gmx.de', 'Max Freund', 120, 3000, 2, false, 'Grillen am Samstag?'],
  ];
  const agg = new Map(senders.map(([address, name, count, first, last, newsletter, subject]) => [address, {
    address, name, count, first: days(first), last: days(last), newsletter, subject,
  }]));
  upsertSenders(store, accountId, agg, new Set(['erika.demo@gmx.de', 'erika.shop@web.de']));

  // Zweites Postfach (eigene Identität) – Zalando und Spotify schreiben an beide Adressen
  const acc2 = Number(store.run(
    `INSERT INTO accounts(label, email, username, password, imap_host, imap_port, imap_secure, smtp_host, smtp_port, smtp_secure, sent_folder)
     VALUES('Shopping WEB.DE', 'erika.shop@web.de', 'erika.shop@web.de', 'demo', 'imap.web.de', 993, 1, 'smtp.web.de', 587, 0, 'Gesendet')`,
  ).lastInsertRowid);
  const senders2 = [
    ['info@zalando.de', 'Zalando', 48, 900, 5, true, 'Dein Warenkorb wartet'],
    ['no-reply@spotify.com', 'Spotify', 12, 600, 40, true, 'Neue Releases'],
    ['news@kino-beispiel.de', 'Kino Beispiel', 22, 500, 8, true, 'Diese Woche im Kino'],
    ['service@pizza-beispiel.de', 'Pizza Beispiel', 17, 400, 12, true, 'Dein Gutschein'],
  ];
  upsertSenders(store, acc2, new Map(senders2.map(([address, name, count, first, last, newsletter, subject]) => [address, {
    address, name, count, first: days(first), last: days(last), newsletter, subject,
  }])), new Set(['erika.demo@gmx.de', 'erika.shop@web.de']));
  store.run("UPDATE companies SET contact_email = 'datenschutz@fitness-studio-beispiel.de', contact_source = 'web' WHERE key = 'domain:fitness-studio-beispiel.de'");
  store.run("UPDATE companies SET contact_email = 'datenschutz@moebelhaus-beispiel.de', contact_source = 'web' WHERE key = 'domain:moebelhaus-beispiel.de'");

  // Beispielvorgänge in verschiedenen Phasen
  const cid = (key) => store.get('SELECT id FROM companies WHERE key = ?', key).id;
  const { created } = createAccessDrafts(store,
    [cid('domain:fitness-studio-beispiel.de'), cid('known:spotify'), cid('domain:moebelhaus-beispiel.de')], { accountId });
  const markSent = (caseId, daysAgo, phase, from = 'erika.demo@gmx.de') => {
    const date = days(daysAgo);
    store.run("UPDATE messages SET status = 'sent', date = ?, from_addr = ?, message_id = ? WHERE case_id = ?",
      date, from, `<demo-seed-${caseId}@datawipe.local>`, caseId);
    store.run('UPDATE cases SET phase = ?, due_at = ? WHERE id = ?', phase, addMonthsDeadline(date, 1), caseId);
  };
  markSent(created[0], 40, 'access_sent'); // überfällig
  markSent(created[1], 12, 'access_sent'); // läuft
  markSent(created[2], 20, 'access_sent');
  // Im zweiten Postfach: eigener Vorgang, getrennt vom ersten
  store.run("UPDATE companies SET contact_email = 'datenschutz@kino-beispiel.de', contact_source = 'web' WHERE key = 'domain:kino-beispiel.de'");
  const { created: [kinoCase] } = createAccessDrafts(store, [cid('domain:kino-beispiel.de')], { accountId: acc2 });
  markSent(kinoCase, 3, 'access_sent', 'erika.shop@web.de');
  store.run(
    `INSERT INTO messages(case_id, direction, kind, from_addr, subject, body, date, status, attachments, source_key)
     VALUES(?, 'in', 'reply', 'datenschutz@moebelhaus-beispiel.de', 'AW: Auskunftsersuchen nach Art. 15 DSGVO', ?, ?, 'received', '["Datenauskunft.pdf"]', 'demo-seed-reply')`,
    created[2], 'Sehr geehrte Frau Mustermann,\n\nanbei erhalten Sie die gewünschte Auskunft. Wir speichern Ihren Namen, Ihre E-Mail-Adresse, Ihre Anschrift sowie Ihre Bestellungen der letzten 3 Jahre.\n\nMit freundlichen Grüßen\nDatenschutzteam Möbelhaus Beispiel', days(5),
  );

  // Abgeschlossene Löschung, nach der das Unternehmen trotzdem weiter Newsletter schickt (Wächter)
  const fitId = cid('domain:app-beispiel.io');
  store.run("UPDATE companies SET contact_email = 'privacy@app-beispiel.io', contact_source = 'antwort' WHERE id = ?", fitId);
  const { created: [doneCase] } = createAccessDrafts(store, [fitId], { accountId });
  store.run("UPDATE messages SET status = 'sent', date = ?, from_addr = 'erika.demo@gmx.de', message_id = '<demo-seed-a@datawipe.local>' WHERE case_id = ?", days(90), doneCase);
  store.run(
    `INSERT INTO messages(case_id, direction, kind, from_addr, to_addr, subject, body, date, status, message_id)
     VALUES(?, 'out', 'erasure', 'erika.demo@gmx.de', 'privacy@app-beispiel.io', 'Antrag auf Löschung nach Art. 17 DSGVO – Erika Mustermann', '(Löschantrag)', ?, 'sent', '<demo-seed-e@datawipe.local>')`,
    doneCase, days(60),
  );
  store.run(
    `INSERT INTO messages(case_id, direction, kind, from_addr, subject, body, date, status, reviewed, source_key)
     VALUES(?, 'in', 'reply', 'privacy@app-beispiel.io', 'Re: Request for erasure', 'Hi Erika, we have deleted your account and all associated data. Best, Privacy Team', ?, 'received', 1, 'demo-seed-r2')`,
    doneCase, days(45),
  );
  store.run("UPDATE cases SET phase = 'erasure_confirmed', closed_at = ?, close_reason = 'Löschung bestätigt', erased_at = ?, language = 'en' WHERE id = ?",
    days(44), days(44), doneCase);
  for (const [n, subject] of [[20, 'Your weekly summary'], [6, 'We miss you! 30% off Premium']]) {
    store.run(
      `INSERT INTO violations(case_id, company_id, account_id, from_addr, subject, date, newsletter, source_key)
       VALUES(?, ?, ?, 'hello@app-beispiel.io', ?, ?, 1, ?)`,
      doneCase, fitId, accountId, subject, days(n), `demo-violation-${n}`,
    );
  }

  // Kontakt-Vorschlag aus einer Antwort (manuell gepflegter Kontakt wird nicht überschrieben)
  store.run("UPDATE companies SET contact_email = 'service@reisebuero-sonnenschein.de', contact_source = 'manuell', contact_suggestion = 'datenschutz@reisebuero-sonnenschein.de' WHERE key = 'domain:reisebuero-sonnenschein.de'");

  store.run("UPDATE accounts SET last_scan_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')");

  // Datenschutzvorfälle (frei erfunden): bestätigt, als Vorschlag aus dem Postfach und im zweiten Postfach
  const incident = (acct, key, status, source, title, incidentDays, notifiedDays, types, text, from) => store.run(
    `INSERT INTO incidents(account_id, company_id, status, source, title, incident_date, notified_at, data_types, description, excerpt, from_addr, source_key)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    acct, cid(key), status, source, title, incidentDays == null ? null : days(incidentDays), days(notifiedDays),
    JSON.stringify(types), status === 'bestaetigt' ? text : '', status === 'vorschlag' ? text : '', from, `demo-incident-${key}-${acct}`,
  );
  incident(accountId, 'domain:fitness-studio-beispiel.de', 'bestaetigt', 'postfach', 'Wichtige Information zu einem Sicherheitsvorfall',
    420, 410, ['email', 'name', 'address', 'bank'],
    'Unbekannte haben sich Zugriff auf unser Mitgliederverwaltungssystem verschafft. Betroffen sind Name, Anschrift, E-Mail-Adresse und IBAN. Passwörter sind nicht betroffen.',
    'datenschutz@fitness-studio-beispiel.de');
  incident(accountId, 'domain:reisebuero-sonnenschein.de', 'bestaetigt', 'manuell', 'Datenleck beim Buchungsdienstleister',
    null, 150, ['name', 'email', 'phone', 'birthdate', 'id_document'],
    'Per Brief informiert: Ein Dienstleister des Reisebüros wurde gehackt; Reisepassdaten der Buchung 2023 könnten betroffen sein.', null);
  incident(accountId, 'domain:moebelhaus-beispiel.de', 'vorschlag', 'postfach', 'Information gemäß Art. 34 DSGVO',
    null, 9, ['email', 'password'],
    'Sehr geehrte Kundin, sehr geehrter Kunde,\n\nwir informieren Sie gemäß Art. 34 DSGVO über einen Datenschutzvorfall. Durch eine Sicherheitslücke in unserem Kundenkonto-System konnten Unbefugte E-Mail-Adressen und verschlüsselte Passwörter einsehen. Bitte ändern Sie vorsorglich Ihr Passwort.',
    'sicherheit@moebelhaus-beispiel.de');
  incident(acc2, 'domain:pizza-beispiel.de', 'bestaetigt', 'postfach', 'Security incident notification',
    60, 55, ['email', 'address', 'phone', 'payment'],
    'We detected unauthorized access to our ordering platform. Affected: email, delivery address, phone number and the last four digits of payment cards.',
    'privacy@pizza-beispiel.de');
}

start({ dataDir, onStore: seed, open: !process.argv.includes('--no-open'), port: Number(arg('port') || process.env.DATAWIPE_PORT || 4748) });
