// Demo-Modus mit erfundenen Beispieldaten in ./demo-data – es wird nichts versendet und kein Postfach kontaktiert.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { start } from './index.js';
import { upsertSenders } from './companies.js';
import { createAccessDrafts } from './cases.js';
import { addMonthsDeadline } from './dates.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'demo-data');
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
  upsertSenders(store, accountId, agg, new Set(['erika.demo@gmx.de']));
  store.run("UPDATE companies SET contact_email = 'datenschutz@fitness-studio-beispiel.de', contact_source = 'web' WHERE key = 'domain:fitness-studio-beispiel.de'");
  store.run("UPDATE companies SET contact_email = 'datenschutz@moebelhaus-beispiel.de', contact_source = 'web' WHERE key = 'domain:moebelhaus-beispiel.de'");

  // Beispielvorgänge in verschiedenen Phasen
  const cid = (key) => store.get('SELECT id FROM companies WHERE key = ?', key).id;
  const { created } = createAccessDrafts(store, [cid('domain:fitness-studio-beispiel.de'), cid('known:spotify'), cid('domain:moebelhaus-beispiel.de')]);
  const markSent = (caseId, daysAgo, phase) => {
    const date = days(daysAgo);
    store.run("UPDATE messages SET status = 'sent', date = ?, from_addr = 'erika.demo@gmx.de', message_id = ? WHERE case_id = ?",
      date, `<demo-seed-${caseId}@datawipe.local>`, caseId);
    store.run('UPDATE cases SET phase = ?, due_at = ? WHERE id = ?', phase, addMonthsDeadline(date, 1), caseId);
  };
  markSent(created[0], 40, 'access_sent'); // überfällig
  markSent(created[1], 12, 'access_sent'); // läuft
  markSent(created[2], 20, 'access_sent');
  store.run(
    `INSERT INTO messages(case_id, direction, kind, from_addr, subject, body, date, status, attachments, source_key)
     VALUES(?, 'in', 'reply', 'datenschutz@moebelhaus-beispiel.de', 'AW: Auskunftsersuchen nach Art. 15 DSGVO', ?, ?, 'received', '["Datenauskunft.pdf"]', 'demo-seed-reply')`,
    created[2], 'Sehr geehrte Frau Mustermann,\n\nanbei erhalten Sie die gewünschte Auskunft. Wir speichern Ihren Namen, Ihre E-Mail-Adresse, Ihre Anschrift sowie Ihre Bestellungen der letzten 3 Jahre.\n\nMit freundlichen Grüßen\nDatenschutzteam Möbelhaus Beispiel', days(5),
  );
}

start({ dataDir, onStore: seed, open: !process.argv.includes('--no-open'), port: Number(process.env.DATAWIPE_PORT || 4748) });
