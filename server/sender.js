import { buildRaw, sendRaw, newMessageId } from './mail/smtp.js';
import { appendToSent } from './mail/imap.js';
import { onMessageSent } from './cases.js';
import { addMonthsDeadline, addDaysDeadline, nowIso } from './dates.js';
import { friendlyError } from './jobs.js';

export function deadlineFor(store, msg, dateIso) {
  if (msg.kind === 'reminder' || msg.kind === 'violation') return addDaysDeadline(dateIso, store.settings().reminderDays || 14);
  if (msg.kind === 'claim') return addDaysDeadline(dateIso, store.settings().claimDays || 14);
  return addMonthsDeadline(dateIso, 1);
}

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;

/** Prüft Entwürfe vor dem Versand und liefert eine Liste von Problemen. */
export function validateForSend(store, ids) {
  const problems = [];
  const profile = store.profile();
  if (!profile.name?.trim()) problems.push({ id: null, problem: 'Bitte zuerst deinen Namen im Profil hinterlegen.' });
  for (const id of ids) {
    const m = store.get(
      `SELECT m.*, c.name AS company_name, k.account_id FROM messages m JOIN cases k ON k.id = m.case_id
       JOIN companies c ON c.id = k.company_id WHERE m.id = ?`, id,
    );
    if (!m) { problems.push({ id, problem: 'Nachricht nicht gefunden' }); continue; }
    if (!['draft', 'failed'].includes(m.status)) problems.push({ id, company: m.company_name, problem: 'Bereits versendet' });
    else if (!m.to_addr || !EMAIL_RE.test(m.to_addr)) problems.push({ id, company: m.company_name, problem: 'Keine gültige Empfängeradresse' });
    else if (!m.account_id) problems.push({ id, company: m.company_name, problem: 'Kein Absender-Postfach' });
  }
  return problems;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Versendet freigegebene Entwürfe nacheinander (mit Pause, um Anbieter-Limits zu respektieren). */
export async function sendMessages(store, ids, ctx) {
  const settings = store.settings();
  const profile = store.profile();
  const delay = Math.max(0, Number(settings.sendDelaySec) || 0) * 1000;
  store.tx(() => {
    for (const id of ids) store.run("UPDATE messages SET status = 'queued', error = NULL WHERE id = ? AND status IN ('draft','failed')", id);
  });
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < ids.length; i++) {
    const msg = store.get("SELECT * FROM messages WHERE id = ? AND status = 'queued'", ids[i]);
    if (!msg) continue;
    const caseRow = store.get('SELECT * FROM cases WHERE id = ?', msg.case_id);
    const account = store.get('SELECT * FROM accounts WHERE id = ?', caseRow.account_id);
    const company = store.get('SELECT name FROM companies WHERE id = ?', caseRow.company_id);
    ctx.update(`Sende an ${company.name} (${i + 1}/${ids.length}) …`, i / ids.length);
    try {
      const date = nowIso();
      if (settings.demo) {
        await sleep(400);
        store.run("UPDATE messages SET status = 'sent', date = ?, message_id = ?, from_addr = ? WHERE id = ?",
          date, `<demo-${msg.id}@datawipe.local>`, account.email, msg.id);
      } else {
        const from = profile.name ? { name: profile.name, address: account.email } : account.email;
        const messageId = newMessageId(account.email);
        const raw = await buildRaw({
          from, to: msg.to_addr, subject: msg.subject, text: msg.body, messageId,
          inReplyTo: msg.in_reply_to, references: msg.refs,
        });
        await sendRaw(account, { from: account.email, to: msg.to_addr, raw });
        store.run("UPDATE messages SET status = 'sent', date = ?, message_id = ?, from_addr = ? WHERE id = ?",
          date, messageId, account.email, msg.id);
        try {
          await appendToSent(account, raw);
        } catch (e) {
          ctx.log(`${company.name}: gesendet, Kopie im Gesendet-Ordner fehlgeschlagen (${e.message})`);
        }
      }
      onMessageSent(store, msg, deadlineFor(store, msg, date));
      sent++;
      ctx.log(`${company.name}: gesendet an ${msg.to_addr}`);
    } catch (e) {
      failed++;
      const err = friendlyError(e);
      store.run("UPDATE messages SET status = 'failed', error = ? WHERE id = ?", err, msg.id);
      ctx.log(`${company.name}: FEHLER – ${err}`);
    }
    if (i < ids.length - 1 && delay && !settings.demo) await sleep(delay);
  }
  return { sent, failed };
}
