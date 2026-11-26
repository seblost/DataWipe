import { withImap, listFolders, fetchSince, fetchParsed } from './mail/imap.js';
import { baseDomain } from './domains.js';
import { nowIso } from './dates.js';
import { SUBJECT_HINT, AUTO_SUBJECT, BOUNCE_SUBJECT, splitIds } from './mailmatch.js';
import { learnContactFromReply } from './companies.js';
import { loadWatch, violationTarget, recordViolation, sourceKeyFor } from './watch.js';
import { fileMessages, isFilingFolder, unfiled } from './filing.js';

/**
 * Gleicht das Postfach ab:
 *  - ordnet Antworten und Unzustellbar-Meldungen offenen Vorgängen zu,
 *  - lernt dabei die Datenschutz-Adresse des Unternehmens,
 *  - erkennt Mails von Unternehmen, die die Löschung bereits bestätigt haben (Wächter).
 */
export async function syncReplies(store, account, ctx) {
  const cases = store.all(
    `SELECT k.*, c.domains, c.contact_email FROM cases k JOIN companies c ON c.id = k.company_id
     WHERE k.account_id = ? AND k.closed_at IS NULL`, account.id,
  );
  const outgoing = store.all(
    `SELECT m.* FROM messages m JOIN cases k ON k.id = m.case_id
     WHERE k.account_id = ? AND k.closed_at IS NULL AND m.direction = 'out' AND m.status IN ('sent','bounced') AND m.manual = 0`,
    account.id,
  );
  const manualSent = store.all(
    `SELECT m.case_id, m.date FROM messages m JOIN cases k ON k.id = m.case_id
     WHERE k.account_id = ? AND k.closed_at IS NULL AND m.direction = 'out' AND m.status = 'sent' AND m.manual = 1`, account.id,
  );
  const allSent = [...outgoing, ...manualSent];
  const watch = loadWatch(store);
  const settings = store.settings();
  const wantsFiling = settings.fileReplies && unfiled(store, account.id).length > 0;
  if (!allSent.length && !watch.size && !wantsFiling) {
    return { matched: 0, bounces: 0, violations: 0, learned: 0, filed: 0, note: 'Keine versendeten Anfragen für dieses Postfach' };
  }

  const byMsgId = new Map(outgoing.filter((m) => m.message_id).map((m) => [m.message_id, m]));
  const firstSent = new Map();
  for (const m of allSent) {
    if (!firstSent.has(m.case_id) || m.date < firstSent.get(m.case_id)) firstSent.set(m.case_id, m.date);
  }
  const byDomain = new Map();
  for (const k of cases) {
    if (!firstSent.has(k.id)) continue;
    const doms = new Set(JSON.parse(k.domains || '[]').map(baseDomain));
    if (k.contact_email) doms.add(baseDomain(k.contact_email));
    for (const d of doms) {
      if (!d) continue;
      const list = byDomain.get(d) || [];
      list.push(k);
      byDomain.set(d, list);
    }
  }
  const contactEmails = new Map(cases.filter((k) => k.contact_email).map((k) => [k.contact_email.toLowerCase(), k]));
  const own = new Set(store.all('SELECT email FROM accounts').map((a) => a.email.toLowerCase()));
  const earliest = [...firstSent.values(), watch.earliest].filter(Boolean).sort()[0];
  const since = earliest ? new Date(new Date(earliest).getTime() - 24 * 3600 * 1000) : null;
  let filed = 0;

  let matched = 0;
  let bounces = 0;
  let violations = 0;
  let learned = 0;
  await withImap(account, async (client) => {
    const folders = (await listFolders(client))
      .filter((f) => !['\\Trash', '\\Drafts', '\\Sent', '\\All'].includes(f.specialUse))
      .filter((f) => !isFilingFolder(f.path, settings.fileRoot, f.delimiter)); // bereits einsortierte Mails
    for (let i = 0; since && i < folders.length; i++) {
      const folder = folders[i].path;
      ctx.update(`Prüfe „${folder}“ auf Antworten (${i + 1}/${folders.length}) …`, i / folders.length);
      let items;
      try { items = await fetchSince(client, folder, since); } catch (e) { ctx.log(`${folder}: übersprungen (${e.message})`); continue; }
      for (const it of items) {
        if (own.has(it.from)) continue;
        const sourceKey = sourceKeyFor(account.id, folder, it);
        if (store.get('SELECT 1 FROM messages WHERE source_key = ?', sourceKey)) continue;

        const isBounce = /^(mailer-daemon|postmaster)@/i.test(it.from) || /multipart\/report/i.test(it.contentType)
          || BOUNCE_SUBJECT.test(it.subject);
        let target = null;
        let bouncedMsg = null;
        let parsed = null;
        let contactHit = null;

        const refs = splitIds(it.inReplyTo, it.references);
        const refHit = refs.map((r) => byMsgId.get(r)).find(Boolean);
        if (refHit) target = refHit.case_id;

        if (isBounce) {
          parsed = await fetchParsed(client, folder, it.uid, it.size).catch(() => null);
          const raw = parsed?.raw || '';
          bouncedMsg = refHit || outgoing.find((m) => m.message_id && raw.includes(m.message_id.replace(/[<>]/g, '')));
          if (!bouncedMsg) continue;
          target = bouncedMsg.case_id;
        } else if (!target) {
          const dom = baseDomain(it.from);
          const candidates = (byDomain.get(dom) || []).filter((k) => it.date && it.date >= firstSent.get(k.id));
          contactHit = contactEmails.get(it.from) || null;
          const plausible = contactHit || (!it.listUnsubscribe && (SUBJECT_HINT.test(it.subject) || it.autoSubmitted));
          if (contactHit && it.date >= (firstSent.get(contactHit.id) || '')) target = contactHit.id;
          else if (candidates.length && plausible) target = candidates.sort((a, b) => (b.updated_at > a.updated_at ? 1 : -1))[0].id;
        }
        if (!target) {
          // Wächter: schreibt ein Unternehmen nach bestätigter Löschung weiter?
          const v = !isBounce && violationTarget(watch, {
            accountId: account.id, from: it.from, date: it.date, subject: it.subject, inReplyTo: it.inReplyTo,
            references: it.references, newsletter: Boolean(it.listUnsubscribe),
          });
          if (v && recordViolation(store, v, {
            accountId: account.id, from: it.from, subject: it.subject, date: it.date,
            newsletter: Boolean(it.listUnsubscribe), sourceKey,
          })) {
            violations++;
            ctx.log(`Trotz Löschung: „${it.subject}“ von ${it.from}`);
          }
          continue;
        }

        if (!parsed) parsed = await fetchParsed(client, folder, it.uid, it.size).catch(() => ({ text: '', attachments: [] }));
        const autoReply = Boolean(it.autoSubmitted && !/^no$/i.test(it.autoSubmitted)) || AUTO_SUBJECT.test(it.subject);
        store.tx(() => {
          store.run(
            `INSERT INTO messages(case_id, direction, kind, from_addr, to_addr, subject, body, message_id, in_reply_to,
               date, status, attachments, auto_reply, reviewed, source_key, imap_folder, imap_uid)
             VALUES(?, 'in', ?, ?, ?, ?, ?, ?, ?, ?, 'received', ?, ?, 0, ?, ?, ?)`,
            target, isBounce ? 'bounce' : 'reply', it.from, account.email, it.subject, parsed.text || '',
            it.messageId, it.inReplyTo, it.date || nowIso(), JSON.stringify(parsed.attachments || []),
            autoReply ? 1 : 0, sourceKey, folder, it.uid,
          );
          if (isBounce && bouncedMsg) store.run("UPDATE messages SET status = 'bounced' WHERE id = ?", bouncedMsg.id);
          store.run("UPDATE cases SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", target);
        });
        if (isBounce) bounces++; else matched++;
        ctx.log(`${isBounce ? 'Unzustellbar' : 'Antwort'}: „${it.subject}“ von ${it.from}`);

        // Kontakt lernen: von welcher Adresse antwortet das Unternehmen?
        if (!isBounce && (!autoReply || refHit || contactHit)) {
          const companyId = store.get('SELECT company_id FROM cases WHERE id = ?', target).company_id;
          const res = learnContactFromReply(store, companyId, it.from, { strong: Boolean(refHit || contactHit) });
          if (res === 'set') { learned++; ctx.log(`Kontakt gelernt: ${it.from}`); }
          if (res === 'suggested') ctx.log(`Kontakt-Vorschlag: ${it.from}`);
        }
      }
    }
    // Postfach aufräumen: zugeordnete Antworten in DataWipe-Ordner verschieben
    if (settings.fileReplies) {
      ctx.update('Sortiere Antworten in Ordner ein …', 0.98);
      try {
        filed = (await fileMessages(client, store, account, ctx)).filed;
      } catch (e) {
        ctx.log(`Einsortieren fehlgeschlagen: ${e.message}`);
      }
    }
  });
  store.run("UPDATE accounts SET last_sync_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", account.id);
  return { matched, bounces, violations, learned, filed };
}

/** Demo-Modus: simuliert eine Antwort auf die älteste unbeantwortete Anfrage. */
export function syncDemo(store) {
  const k = store.get(
    `SELECT k.*, c.name, c.contact_email FROM cases k JOIN companies c ON c.id = k.company_id
     WHERE k.phase IN ('access_sent','erasure_sent') AND k.closed_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.case_id = k.id AND m.direction = 'in')
     ORDER BY k.updated_at LIMIT 1`,
  );
  if (!k) return { matched: 0, bounces: 0, note: 'Demo: keine offene Anfrage ohne Antwort' };
  const erasure = k.phase === 'erasure_sent';
  store.run(
    `INSERT INTO messages(case_id, direction, kind, from_addr, subject, body, date, status, attachments, source_key)
     VALUES(?, 'in', 'reply', ?, ?, ?, ?, 'received', ?, ?)`,
    k.id, k.contact_email || 'privacy@example.com',
    erasure ? 'AW: Antrag auf Löschung nach Art. 17 DSGVO' : 'AW: Auskunftsersuchen nach Art. 15 DSGVO',
    erasure
      ? `Sehr geehrte/r Kund/in,\n\nwir bestätigen die Löschung Ihrer personenbezogenen Daten. Rechnungsdaten bewahren wir aufgrund gesetzlicher Pflichten (§ 147 AO) bis zum Ablauf der Frist gesperrt auf.\n\nIhr Datenschutzteam von ${k.name}`
      : `Sehr geehrte/r Kund/in,\n\nanbei erhalten Sie die Auskunft nach Art. 15 DSGVO. Wir speichern: Name, E-Mail-Adresse, Bestellhistorie, Newsletter-Einwilligung.\n\nIhr Datenschutzteam von ${k.name}`,
    nowIso(), JSON.stringify(erasure ? [] : ['Auskunft_Art15.pdf']), `demo:${k.id}:${Date.now()}`,
  );
  return { matched: 1, bounces: 0 };
}
