import { baseDomain } from './domains.js';
import { SUBJECT_HINT, splitIds } from './mailmatch.js';

/*
 * Wächter nach der Löschung:
 * Hat ein Unternehmen die Löschung bestätigt und schreibt danach trotzdem weiter (Newsletter, Werbung),
 * wird jede solche Mail als „Verstoß“ festgehalten – mit Datum und Betreff als Beleg.
 * Eine Karenzzeit (Standard 7 Tage) fängt Mails ab, die schon vor der Löschung verschickt wurden.
 */

/**
 * Lädt alle überwachten Unternehmen (bestätigte Löschung), indiziert nach Postfach + Domain:
 * Eine Löschung gilt für die Identität (das Postfach), für die sie beantragt wurde.
 */
export function loadWatch(store) {
  const grace = Number(store.settings().watchGraceDays ?? 7);
  const rows = store.all(`
    SELECT k.id, k.company_id, k.account_id, k.erased_at, c.domains FROM cases k JOIN companies c ON c.id = k.company_id
    WHERE k.erased_at IS NOT NULL AND c.kind != 'broker' ORDER BY k.id`);
  const byDomain = new Map();
  let earliest = null;
  for (const r of rows) {
    const since = new Date(new Date(r.erased_at).getTime() + grace * 864e5).toISOString();
    if (!earliest || since < earliest) earliest = since;
    for (const d of JSON.parse(r.domains || '[]').map(baseDomain).filter(Boolean)) {
      byDomain.set(`${r.account_id}|${d}`, { caseId: r.id, companyId: r.company_id, since });
    }
  }
  const ourIds = new Set(
    store.all("SELECT message_id FROM messages WHERE direction = 'out' AND message_id IS NOT NULL").map((r) => r.message_id),
  );
  return { byDomain, ourIds, earliest, size: byDomain.size };
}

/**
 * Prüft, ob eine eingehende Mail ein Verstoß ist. Antworten auf eigene Anfragen und
 * erkennbare Korrespondenz zur Anfrage (AW:, DSGVO, Ticket …) zählen nicht.
 */
export function violationTarget(watch, { accountId, from, date, subject, inReplyTo, references, newsletter }) {
  if (!watch.size || !from || !date) return null;
  const t = watch.byDomain.get(`${accountId}|${baseDomain(from)}`);
  if (!t || date < t.since) return null;
  if (splitIds(inReplyTo, references).some((id) => watch.ourIds.has(id))) return null;
  if (!newsletter && SUBJECT_HINT.test(subject || '')) return null;
  return t;
}

/** Speichert einen Verstoß (doppelte Meldungen derselben Mail werden ignoriert). */
export function recordViolation(store, target, { accountId, from, subject, date, newsletter, sourceKey }) {
  const r = store.run(
    `INSERT OR IGNORE INTO violations(case_id, company_id, account_id, from_addr, subject, date, newsletter, source_key)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?)`,
    target.caseId, target.companyId, accountId ?? null, from, subject || '', date, newsletter ? 1 : 0, sourceKey,
  );
  return r.changes > 0;
}

export function sourceKeyFor(accountId, folder, msg) {
  return msg.messageId ? `mid:${msg.messageId}` : `uid:${accountId}:${folder}:${msg.uid}`;
}
