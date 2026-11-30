import { PHASES } from './cases.js';
import { formatDate } from './dates.js';

function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const KIND = { access: 'Auskunft (Art. 15)', erasure: 'Löschung (Art. 17)', reminder: 'Erinnerung', violation: 'Widerspruch nach Löschung', claim: 'Schadensersatz (Art. 82)', reply: 'Antwort', bounce: 'Unzustellbar' };
const STATUS = { draft: 'Entwurf', queued: 'In Warteschlange', sent: 'Gesendet', failed: 'Fehlgeschlagen', bounced: 'Unzustellbar', received: 'Empfangen' };

/** CSV (Semikolon, UTF-8 mit BOM – öffnet direkt in Excel) aller Vorgänge mit Nachrichten. */
export function exportCsv(store, accountId = null) {
  const rows = store.all(`
    SELECT c.name AS company, c.domains, k.id AS case_id, k.phase, k.due_at, k.closed_at, k.close_reason, a.email AS account_email,
      m.direction, m.kind, m.status, m.date, m.from_addr, m.to_addr, m.subject, m.manual
    FROM cases k JOIN companies c ON c.id = k.company_id
    LEFT JOIN accounts a ON a.id = k.account_id
    LEFT JOIN messages m ON m.case_id = k.id
    ${accountId ? 'WHERE k.account_id = ?' : ''}
    ORDER BY c.name COLLATE NOCASE, k.id, COALESCE(m.date, m.created_at)`, ...(accountId ? [accountId] : []));
  const header = ['Unternehmen', 'Domains', 'Postfach', 'Vorgang', 'Status', 'Frist', 'Abgeschlossen', 'Richtung', 'Art', 'Nachrichtenstatus', 'Datum', 'Von', 'An', 'Betreff', 'Manuell'];
  const lines = [header.join(';')];
  for (const r of rows) {
    lines.push([
      r.company, JSON.parse(r.domains || '[]').join(', '), r.account_email || '', r.case_id, PHASES[r.phase] || r.phase,
      formatDate(r.due_at), r.closed_at ? `${formatDate(r.closed_at)} (${r.close_reason || ''})` : '',
      r.direction === 'in' ? 'Eingang' : r.direction === 'out' ? 'Ausgang' : '', KIND[r.kind] || r.kind || '',
      STATUS[r.status] || r.status || '', r.date ? new Date(r.date).toLocaleString('de-DE') : '',
      r.from_addr, r.to_addr, r.subject, r.manual ? 'ja' : '',
    ].map(csvCell).join(';'));
  }
  return '﻿' + lines.join('\r\n');
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Druckbarer Nachweis (im Browser „Als PDF drucken“). */
export function exportReport(store, caseIds = null, accountId = null) {
  const where = [];
  const params = [];
  if (caseIds) { where.push(`k.id IN (${caseIds.map(() => '?').join(',')})`); params.push(...caseIds); }
  if (accountId) { where.push('k.account_id = ?'); params.push(accountId); }
  const cases = store.all(`
    SELECT k.*, c.name AS company_name, c.domains, c.contact_email, a.email AS account_email
    FROM cases k JOIN companies c ON c.id = k.company_id LEFT JOIN accounts a ON a.id = k.account_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY c.name COLLATE NOCASE`, ...params);
  const profile = store.profile();
  const sections = cases.map((k) => {
    const msgs = store.all("SELECT * FROM messages WHERE case_id = ? AND status != 'draft' ORDER BY COALESCE(date, created_at)", k.id);
    return `<section>
      <h2>${esc(k.company_name)}</h2>
      <p class="meta">Domains: ${esc(JSON.parse(k.domains || '[]').join(', '))} · Kontakt: ${esc(k.contact_email || '–')} · Postfach: ${esc(k.account_email || '–')}<br>
      Status: <b>${esc(PHASES[k.phase])}</b>${k.due_at ? ` · Frist: ${esc(formatDate(k.due_at))}` : ''}${k.closed_at ? ` · Abgeschlossen: ${esc(formatDate(k.closed_at))}` : ''}</p>
      ${msgs.map((m) => `<article>
        <h3>${esc(m.direction === 'in' ? 'Eingang' : 'Ausgang')} · ${esc(KIND[m.kind] || m.kind)} · ${esc(m.date ? new Date(m.date).toLocaleString('de-DE') : '')}${m.manual ? ' · manuell (Webformular/Post)' : ''}</h3>
        <p class="meta">Von: ${esc(m.from_addr || '')} · An: ${esc(m.to_addr || '')} · Status: ${esc(STATUS[m.status] || m.status)}${m.message_id ? ` · Message-ID: ${esc(m.message_id)}` : ''}</p>
        <p class="meta"><b>${esc(m.subject)}</b></p>
        <pre>${esc(m.body)}</pre>
      </article>`).join('')}
    </section>`;
  }).join('');
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>DataWipe – Nachweis</title>
<style>
body{font:13px/1.5 system-ui,Segoe UI,sans-serif;color:#111;max-width:860px;margin:24px auto;padding:0 16px}
h1{font-size:20px}h2{font-size:16px;border-bottom:1px solid #ccc;padding-bottom:4px;margin-top:32px}
h3{font-size:13px;margin:16px 0 2px}.meta{color:#555;margin:2px 0}
pre{white-space:pre-wrap;font:12px/1.45 ui-monospace,Consolas,monospace;background:#f6f6f6;padding:10px;border-radius:4px}
section{page-break-inside:auto}article{page-break-inside:avoid}
@media print{.noprint{display:none}}
</style></head><body>
<p class="noprint" style="background:#fff7d6;padding:8px 12px;border-radius:4px">Tipp: Mit <b>Strg+P</b> → „Als PDF speichern“ erhältst du ein PDF für deine Unterlagen.</p>
<h1>Nachweis über DSGVO-Anfragen</h1>
<p class="meta">Betroffene Person: ${esc(profile.name)} · Erstellt am ${esc(new Date().toLocaleString('de-DE'))} mit DataWipe (lokal)</p>
${sections || '<p>Keine Vorgänge vorhanden.</p>'}
</body></html>`;
}
