import { withImap, listFolders, scanFolder, findSentFolder } from './mail/imap.js';
import { upsertSenders } from './companies.js';
import { loadWatch, violationTarget, recordViolation, sourceKeyFor } from './watch.js';
import { isFilingFolder } from './filing.js';
import { searchIncidents } from './incidents.js';

/** Gewählte Scan-Ordner; DataWipe-Ordner (einsortierte Antworten) nie als Quelle zählen. */
function foldersToScan(store, account, folders) {
  const chosen = account.scan_folders ? JSON.parse(account.scan_folders) : folders.filter((f) => f.defaultScan).map((f) => f.path);
  return folders.filter((f) => chosen.includes(f.path) && !isFilingFolder(f.path, store.settings().fileRoot, f.delimiter));
}

/** Sucht nur nach Meldungen über Datenschutzvorfälle (ohne Absender-Scan). */
export async function scanIncidentsOnly(store, account, ctx) {
  return withImap(account, async (client) => {
    ctx.update(`Durchsuche ${account.email} nach Vorfallsmeldungen …`);
    const folders = foldersToScan(store, account, await listFolders(client));
    return searchIncidents(client, store, account, folders.map((f) => f.path), ctx);
  });
}

/** Scannt die Kopfzeilen eines Postfachs und gruppiert Absender nach Unternehmen. */
export async function scanAccount(store, account, ctx) {
  const ownAddresses = new Set(store.all('SELECT email FROM accounts').map((a) => a.email.toLowerCase()));
  return withImap(account, async (client) => {
    ctx.update('Ordner werden gelesen …', 0.02);
    const folders = await listFolders(client);
    if (!account.sent_folder) {
      const sent = findSentFolder(folders);
      if (sent) store.run('UPDATE accounts SET sent_folder = ? WHERE id = ?', sent, account.id);
    }
    const toScan = foldersToScan(store, account, folders);
    const aggregates = new Map();
    const watch = loadWatch(store);
    const suspicious = [];
    let total = 0;
    for (let i = 0; i < toScan.length; i++) {
      const f = toScan[i];
      ctx.update(`Scanne „${f.path}“ (${i + 1}/${toScan.length}) …`, 0.05 + 0.9 * (i / Math.max(1, toScan.length)));
      const state = store.get('SELECT * FROM folder_state WHERE account_id = ? AND folder = ?', account.id, f.path);
      try {
        const r = await scanFolder(client, f.path, state, (m) => {
          const a = aggregates.get(m.address) || { address: m.address, name: '', count: 0, first: m.date, last: m.date, newsletter: false, subject: '' };
          a.count++;
          if (m.name) a.name = m.name;
          if (m.date && (!a.first || m.date < a.first)) a.first = m.date;
          if (m.date && (!a.last || m.date >= a.last)) { a.last = m.date; a.subject = m.subject; }
          a.newsletter ||= m.newsletter;
          aggregates.set(m.address, a);
          const v = violationTarget(watch, {
            accountId: account.id, from: m.address, date: m.date, subject: m.subject, inReplyTo: m.inReplyTo, newsletter: m.newsletter,
          });
          if (v) suspicious.push({ v, m, sourceKey: sourceKeyFor(account.id, f.path, m) });
        });
        total += r.count;
        store.run(
          `INSERT INTO folder_state(account_id, folder, uidvalidity, last_uid) VALUES(?, ?, ?, ?)
           ON CONFLICT(account_id, folder) DO UPDATE SET uidvalidity = excluded.uidvalidity, last_uid = excluded.last_uid`,
          account.id, f.path, r.uidValidity, r.lastUid,
        );
        ctx.log(`${f.path}: ${r.count} neue Nachrichten`);
      } catch (e) {
        ctx.log(`${f.path}: übersprungen (${e.message})`);
      }
    }
    ctx.update('Unternehmen werden zugeordnet …', 0.97);
    const newSenders = upsertSenders(store, account.id, aggregates, ownAddresses);
    let violations = 0;
    for (const { v, m, sourceKey } of suspicious) {
      if (recordViolation(store, v, {
        accountId: account.id, from: m.address, subject: m.subject, date: m.date, newsletter: m.newsletter, sourceKey,
      })) violations++;
    }
    if (violations) ctx.log(`${violations} Mail(s) von Unternehmen trotz bestätigter Löschung`);

    // Datenschutzvorfälle: Suche läuft auf dem Mailserver, nur Treffer werden gelesen
    ctx.update('Suche nach Meldungen über Datenschutzvorfälle …', 0.98);
    let incidents = 0;
    try {
      const fresh = store.get('SELECT * FROM accounts WHERE id = ?', account.id);
      incidents = (await searchIncidents(client, store, fresh, toScan.map((f) => f.path), ctx)).found;
    } catch (e) {
      ctx.log(`Vorfallsuche fehlgeschlagen: ${e.message}`);
    }

    store.run("UPDATE accounts SET last_scan_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", account.id);
    const companies = store.get("SELECT COUNT(*) AS n FROM companies WHERE status != 'alias'").n;
    return { messages: total, newSenders, companies, folders: toScan.length, violations, incidents };
  });
}
