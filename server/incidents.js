import { baseDomain, isFreemail } from './domains.js';
import { ensureCompany, addCompanyManually } from './companies.js';
import { fetchParsed } from './mail/imap.js';
import { sourceKeyFor } from './watch.js';
import { formatDate, nowIso } from './dates.js';

/*
 * Datenschutzvorfälle: Meldet ein Unternehmen eine Datenpanne (Art. 34 DSGVO), sammelt DataWipe sie –
 * automatisch als Vorschlag aus dem Postfach oder von Hand erfasst – als Zeitleiste je Postfach.
 * Die Suche läuft auf dem Mailserver (IMAP SEARCH); nur Treffer werden lokal gelesen.
 */

/** Betroffene Datenarten: Schlüssel, Bezeichnung, Erkennungsmuster im Text */
export const DATA_TYPES = [
  { key: 'email', label: 'E-Mail-Adresse', re: /e-?mail-?adresse|email address|e-mail address/i },
  { key: 'password', label: 'Passwort', re: /passw(o|ö)rt|kennwort|password|zugangsdaten|login credentials/i },
  { key: 'name', label: 'Name', re: /vor- und nachnamen?|vorname|nachname|ihr(en)? (vollständiger )?name\b|full name|first name|last name|your name\b/i },
  { key: 'address', label: 'Anschrift', re: /anschrift|postanschrift|wohnadresse|postal address|home address|lieferadresse/i },
  { key: 'phone', label: 'Telefonnummer', re: /telefon|handynummer|mobilnummer|phone number/i },
  { key: 'birthdate', label: 'Geburtsdatum', re: /geburtsdatum|date of birth|birth ?date/i },
  { key: 'payment', label: 'Zahlungsdaten', re: /kreditkart|credit card|zahlungsdaten|zahlungsinformation|payment (data|information|details)|card number/i },
  { key: 'bank', label: 'Bankverbindung', re: /\biban\b|bankverbindung|kontonummer|bank account|bank details/i },
  { key: 'id_document', label: 'Ausweisdaten', re: /personalausweis|ausweisnummer|reisepass|passport|id card|identity document/i },
  { key: 'health', label: 'Gesundheitsdaten', re: /gesundheitsdaten|medizinisch|health (data|information)|medical/i },
  { key: 'other', label: 'Sonstiges', re: null },
];
const TYPE_KEYS = new Set(DATA_TYPES.map((t) => t.key));

/** Begriffe für die Server-Suche (Betreff und Text) */
export const SEARCH_TERMS = [
  'Datenschutzvorfall', 'Sicherheitsvorfall', 'Datenpanne', 'Datenleck', 'Cyberangriff', 'Hackerangriff',
  'unbefugten Zugriff', 'Art. 34 DSGVO', 'Artikel 34 DSGVO',
  'data breach', 'security incident', 'unauthorized access', 'Art. 34 GDPR', 'Article 34 GDPR',
];

/** Betreffzeilen, die typisch für Vorfallsmeldungen sind */
export const INCIDENT_SUBJECT = /(datenschutzvorfall|sicherheitsvorfall|datenpanne|datenleck|cyber-?angriff|hacker-?angriff|unbefugte[nr]? zugriff|data breach|security incident|cyber ?attack|unauthori[sz]ed access|incident notification|wichtige (information|sicherheitsinformation)|important (security )?(notice|information)|art(ikel|icle|\.)? ?34)/i;

export function detectDataTypes(text) {
  const found = DATA_TYPES.filter((t) => t.re && t.re.test(text || '')).map((t) => t.key);
  return found;
}

export function cleanTypes(list) {
  return [...new Set((Array.isArray(list) ? list : []).map(String).filter((k) => TYPE_KEYS.has(k)))];
}

/** Folgen eines Vorfalls, die einen Schaden begründen können (Art. 82 DSGVO) */
export const CONSEQUENCES = [
  { key: 'phishing', label: 'Mehr Spam / Phishing seit dem Vorfall' },
  { key: 'fraud', label: 'Betrugsversuche mit meinen Daten (z. B. Anrufe, gefälschte Rechnungen)' },
  { key: 'identity', label: 'Identitätsmissbrauch (z. B. Bestellungen oder Konten in meinem Namen)' },
  { key: 'costs', label: 'Kosten entstanden (z. B. Kartensperrung, Porto, Auskunfteien)' },
  { key: 'time', label: 'Zeitaufwand (Passwörter ändern, Konten prüfen, Behördenkontakt)' },
  { key: 'worry', label: 'Sorge vor Missbrauch belastet mich' },
];
const CONSEQUENCE_KEYS = new Set(CONSEQUENCES.map((c) => c.key));
export function cleanConsequences(list) {
  return [...new Set((Array.isArray(list) ? list : []).map(String).filter((k) => CONSEQUENCE_KEYS.has(k)))];
}

function parseRow(r) {
  return r ? { ...r, data_types: JSON.parse(r.data_types || '[]'), consequences: JSON.parse(r.consequences || '[]') } : null;
}

/** Zeitpunkt für die Sortierung: Vorfallsdatum, sonst Meldedatum */
const whenSql = 'COALESCE(i.incident_date, i.notified_at, i.created_at)';

export function listIncidents(store, accountId = null) {
  const rows = store.all(`
    SELECT i.*, c.name AS company_name, c.domains AS company_domains, a.email AS account_email,
      (SELECT id FROM cases k WHERE k.incident_id = i.id AND k.kind = 'claim' ORDER BY k.id DESC LIMIT 1) AS claim_case_id,
      (SELECT phase FROM cases k WHERE k.incident_id = i.id AND k.kind = 'claim' ORDER BY k.id DESC LIMIT 1) AS claim_phase
    FROM incidents i LEFT JOIN companies c ON c.id = i.company_id LEFT JOIN accounts a ON a.id = i.account_id
    WHERE i.status != 'verworfen' ${accountId ? 'AND i.account_id = ?' : ''}
    ORDER BY ${whenSql} DESC, i.id DESC`, ...(accountId ? [accountId] : []));
  return rows.map((r) => ({ ...parseRow(r), company_domains: JSON.parse(r.company_domains || '[]') }));
}

export function getIncident(store, id) {
  return parseRow(store.get('SELECT * FROM incidents WHERE id = ?', id));
}

function resolveCompany(store, { companyId, domain }, accountId = null) {
  if (companyId) {
    const c = store.get("SELECT id FROM companies WHERE id = ? AND status != 'alias'", companyId);
    if (!c) throw new Error('Unternehmen nicht gefunden');
    return c.id;
  }
  if (!String(domain || '').trim()) throw new Error('Bitte ein Unternehmen wählen oder eine Website bzw. Absender-Adresse angeben (z. B. firma.de)');
  // Website oder Absender-Adresse (auch Freemail wie firma@gmx.de) – wie „Unternehmen hinzufügen“
  return addCompanyManually(store, { input: domain, accountId });
}

const isoDate = (v) => {
  if (!v) return null;
  const d = new Date(String(v).length === 10 ? `${v}T12:00:00` : v);
  if (Number.isNaN(d.getTime())) throw new Error('Ungültiges Datum');
  return d.toISOString();
};

/** Vorfall von Hand erfassen */
export function createIncident(store, input) {
  if (!input.accountId) throw new Error('Bitte links oben ein Postfach wählen – der Vorfall gehört zu dieser Identität.');
  const companyId = resolveCompany(store, input, input.accountId);
  const r = store.run(
    `INSERT INTO incidents(account_id, company_id, status, source, title, incident_date, notified_at, data_types, description)
     VALUES(?, ?, 'bestaetigt', 'manuell', ?, ?, ?, ?, ?)`,
    input.accountId, companyId, String(input.title || '').trim().slice(0, 300) || 'Datenschutzvorfall',
    isoDate(input.incident_date), isoDate(input.notified_at) || nowIso(),
    JSON.stringify(cleanTypes(input.data_types)), String(input.description || '').slice(0, 5000),
  );
  return getIncident(store, Number(r.lastInsertRowid));
}

/** Vorfall bearbeiten bzw. Vorschlag bestätigen / verwerfen */
export function updateIncident(store, id, input) {
  const cur = getIncident(store, id);
  if (!cur) throw new Error('Vorfall nicht gefunden');
  const sets = [];
  const vals = [];
  const set = (col, v) => { sets.push(`${col} = ?`); vals.push(v); };
  if ('status' in input) {
    if (!['bestaetigt', 'verworfen', 'vorschlag'].includes(input.status)) throw new Error('Ungültiger Status');
    set('status', input.status);
  }
  if ('title' in input) set('title', String(input.title || '').trim().slice(0, 300) || 'Datenschutzvorfall');
  if ('incident_date' in input) set('incident_date', isoDate(input.incident_date));
  if ('notified_at' in input) set('notified_at', isoDate(input.notified_at));
  if ('data_types' in input) set('data_types', JSON.stringify(cleanTypes(input.data_types)));
  if ('description' in input) set('description', String(input.description || '').slice(0, 5000));
  if (input.companyId || input.domain) set('company_id', resolveCompany(store, input, cur.account_id));
  if ('consequences' in input) set('consequences', JSON.stringify(cleanConsequences(input.consequences)));
  if ('costs' in input) {
    const c = input.costs === '' || input.costs == null ? null : Number(String(input.costs).replace(',', '.'));
    if (c != null && (!Number.isFinite(c) || c < 0)) throw new Error('Ungültiger Betrag für Kosten');
    set('costs', c);
  }
  if ('consequence_notes' in input) set('consequence_notes', String(input.consequence_notes || '').slice(0, 3000));
  if (sets.length) store.run(`UPDATE incidents SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
  return getIncident(store, id);
}

export function deleteIncident(store, id) {
  store.run('DELETE FROM incidents WHERE id = ?', id);
}

/**
 * Durchsucht die Ordner eines Postfachs auf dem Server nach Vorfallsmeldungen und legt Vorschläge an.
 * Inkrementell: nach dem ersten Lauf nur Mails seit der letzten Suche.
 */
export async function searchIncidents(client, store, account, folders, ctx = { log() {}, update() {} }) {
  const since = account.last_incident_scan_at ? new Date(new Date(account.last_incident_scan_at).getTime() - 2 * 864e5) : null;
  const own = new Set(store.all('SELECT email FROM accounts').map((a) => a.email.toLowerCase()));
  const textQuery = { or: SEARCH_TERMS.flatMap((t) => [{ subject: t }, { body: t }]) };
  const subjectQuery = { or: SEARCH_TERMS.map((t) => ({ subject: t })) };
  const hits = [];

  for (const folder of folders) {
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      if (!client.mailbox.exists) continue;
      let uids;
      try {
        uids = await client.search({ ...textQuery, ...(since ? { since } : {}) }, { uid: true });
      } catch {
        // manche Server können keine Volltextsuche – dann nur den Betreff
        uids = await client.search({ ...subjectQuery, ...(since ? { since } : {}) }, { uid: true });
      }
      if (!uids || !uids.length) continue;
      for await (const msg of client.fetch(uids, { uid: true, envelope: true, size: true, headers: ['list-unsubscribe'] }, { uid: true })) {
        const from = msg.envelope?.from?.[0];
        const address = from?.address?.toLowerCase();
        if (!address || own.has(address)) continue;
        const domain = baseDomain(address);
        if (!domain || isFreemail(domain) || /^(mailer-daemon|postmaster)@/.test(address)) continue;
        const subject = msg.envelope?.subject || '';
        const newsletter = /list-unsubscribe:\s*\S/i.test(msg.headers?.toString() || '');
        // Newsletter, die nur über Datenlecks berichten, ohne dass der Betreff danach aussieht, überspringen
        if (newsletter && !INCIDENT_SUBJECT.test(subject)) continue;
        hits.push({
          folder, uid: msg.uid, size: msg.size, address, name: from.name || '', subject,
          messageId: msg.envelope?.messageId || null,
          date: msg.envelope?.date ? new Date(msg.envelope.date).toISOString() : null,
        });
      }
    } catch (e) {
      ctx.log(`${folder}: Vorfallsuche übersprungen (${e.message})`);
    } finally {
      lock.release();
    }
  }

  let found = 0;
  for (const hit of hits) {
    const sourceKey = sourceKeyFor(account.id, hit.folder, hit);
    if (store.get('SELECT 1 FROM incidents WHERE source_key = ?', sourceKey)) continue;
    // Antworten auf eigene DSGVO-Anfragen sind keine Vorfallsmeldungen
    if (hit.messageId && store.get('SELECT 1 FROM messages WHERE message_id = ?', hit.messageId)) continue;
    const parsed = await fetchParsed(client, hit.folder, hit.uid, hit.size).catch(() => ({ text: '' }));
    const text = String(parsed.text || '');
    const companyId = ensureCompany(store, baseDomain(hit.address), hit.name);
    store.run(
      `INSERT OR IGNORE INTO incidents(account_id, company_id, status, source, title, notified_at, data_types, excerpt,
         from_addr, message_id, imap_folder, source_key)
       VALUES(?, ?, 'vorschlag', 'postfach', ?, ?, ?, ?, ?, ?, ?, ?)`,
      account.id, companyId, hit.subject.slice(0, 300) || 'Mögliche Vorfallsmeldung', hit.date || nowIso(),
      JSON.stringify(detectDataTypes(`${hit.subject}\n${text}`)), text.replace(/\s+\n/g, '\n').trim().slice(0, 2000),
      hit.address, hit.messageId, hit.folder, sourceKey,
    );
    found++;
    ctx.log(`Möglicher Datenschutzvorfall: „${hit.subject}“ von ${hit.address}`);
  }
  store.run('UPDATE accounts SET last_incident_scan_at = ? WHERE id = ?', nowIso(), account.id);
  return { found };
}

// ---------------------------------------------------------------- Export
function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const typeLabel = (k) => DATA_TYPES.find((t) => t.key === k)?.label || k;

export function incidentsCsv(store, accountId = null) {
  const rows = listIncidents(store, accountId).filter((r) => r.status === 'bestaetigt');
  const header = ['Unternehmen', 'Domains', 'Postfach', 'Vorfall am', 'Gemeldet am', 'Titel', 'Betroffene Daten', 'Beschreibung', 'Quelle', 'Absender'];
  const lines = [header.join(';')];
  for (const r of rows) {
    lines.push([
      r.company_name, r.company_domains.join(', '), r.account_email, formatDate(r.incident_date), formatDate(r.notified_at),
      r.title, r.data_types.map(typeLabel).join(', '), r.description, r.source === 'postfach' ? 'Postfach' : 'Manuell', r.from_addr,
    ].map(csvCell).join(';'));
  }
  return '﻿' + lines.join('\r\n');
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Druckbare Zeitleiste (Strg+P → PDF), z. B. als Beleg für Ansprüche nach Art. 82 DSGVO */
export function incidentsReport(store, accountId = null) {
  const rows = listIncidents(store, accountId).filter((r) => r.status === 'bestaetigt');
  const profile = store.profile();
  const account = accountId ? store.get('SELECT email FROM accounts WHERE id = ?', accountId)?.email : null;
  const byType = {};
  for (const r of rows) for (const t of r.data_types) byType[t] = (byType[t] || 0) + 1;
  const items = rows.map((r) => `<article>
    <h3>${esc(formatDate(r.incident_date || r.notified_at))} · ${esc(r.company_name || 'Unbekanntes Unternehmen')}</h3>
    <p class="meta">${r.incident_date ? `Vorfall am ${esc(formatDate(r.incident_date))} · ` : ''}Gemeldet am ${esc(formatDate(r.notified_at))}
      · Postfach: ${esc(r.account_email || '–')} · Quelle: ${r.source === 'postfach' ? `Mail von ${esc(r.from_addr || '')}` : 'manuell erfasst'}</p>
    <p><b>${esc(r.title)}</b></p>
    ${r.data_types.length ? `<p>Betroffene Daten: ${r.data_types.map((t) => `<span class="chip">${esc(typeLabel(t))}</span>`).join(' ')}</p>` : ''}
    ${r.description ? `<pre>${esc(r.description)}</pre>` : ''}
    ${r.excerpt && !r.description ? `<pre>${esc(r.excerpt)}</pre>` : ''}
  </article>`).join('');
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>DataWipe – Datenschutzvorfälle</title>
<style>
body{font:13px/1.5 system-ui,Segoe UI,sans-serif;color:#111;max-width:860px;margin:24px auto;padding:0 16px}
h1{font-size:20px}h3{font-size:14px;margin:0 0 2px}.meta{color:#555;margin:2px 0}
article{border-left:3px solid #b42318;padding:4px 0 4px 14px;margin:18px 0;page-break-inside:avoid}
pre{white-space:pre-wrap;font:12px/1.45 ui-monospace,Consolas,monospace;background:#f6f6f6;padding:10px;border-radius:4px}
.chip{display:inline-block;background:#fde8e6;color:#b42318;border-radius:999px;padding:0 8px;font-size:12px;margin:0 2px 2px 0}
.tip{background:#fff7d6;padding:8px 12px;border-radius:4px}@media print{.tip{display:none}}
</style></head><body>
<p class="tip">Tipp: Mit <b>Strg+P</b> → „Als PDF speichern“ erhältst du ein PDF für deine Unterlagen.</p>
<h1>Zeitleiste der Datenschutzvorfälle</h1>
<p class="meta">Betroffene Person: ${esc(profile.name)}${account ? ` · Postfach: ${esc(account)}` : ' · alle Postfächer'} · Erstellt am ${esc(new Date().toLocaleString('de-DE'))} mit DataWipe (lokal)</p>
<p>${rows.length} gemeldete Vorfälle${Object.keys(byType).length ? ` · betroffen: ${Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${esc(typeLabel(t))} (${n}×)`).join(', ')}` : ''}</p>
${items || '<p>Keine Vorfälle erfasst.</p>'}
</body></html>`;
}

// ---------------------------------------------------------------- Schadensersatz (Art. 82 DSGVO)
/*
 * Keine Rechtsberatung: Die Einschätzung ordnet nur ein, was die Rechtsprechung bisher hat genügen lassen
 * (EuGH C-300/21, C-340/21, C-687/21; BGH VI ZR 10/24), und schlägt einen Orientierungsbetrag vor.
 */

const SENSITIVE_WEIGHT = { password: 100, payment: 200, bank: 200, id_document: 300, health: 300 };
const CONSEQUENCE_WEIGHT = { phishing: 100, fraud: 300, identity: 700, time: 50, worry: 100, costs: 0 };
// Hinweise im Text, dass Dritte die Daten tatsächlich erlangt oder eingesehen haben (EuGH C-687/21)
const THIRD_PARTY = /(abgeflossen|entwendet|gestohlen|veröffentlicht|darknet|dark web|kopiert|exfiltr|zugriff|zugegriffen|eingesehen|hacker|angriff|unbefugt|unauthori[sz]ed|stolen|accessed|leaked|exposed|attack)/i;

/** Verjährung nach §§ 195, 199 BGB: 3 Jahre ab Ende des Jahres, in dem man vom Vorfall erfahren hat */
export function limitationFor(knownAt, now = new Date()) {
  if (!knownAt) return null;
  const year = new Date(knownAt).getFullYear() + 3;
  const deadline = new Date(year, 11, 31, 23, 59, 59);
  const daysLeft = Math.ceil((deadline.getTime() - now.getTime()) / 864e5);
  return { deadline: deadline.toISOString(), daysLeft, expired: daysLeft < 0, soon: daysLeft >= 0 && daysLeft <= 180 };
}

/**
 * Indiz für Folgen: Wie viele neue Absender tauchten in den 6 Monaten vor bzw. nach dem Vorfall auf?
 * Grundlage ist der lokale Scan (first_seen je Absender) – kein Beweis, aber ein greifbarer Hinweis.
 */
export function spamTrend(store, accountId, aroundIso, months = 6) {
  if (!accountId || !aroundIso) return null;
  const around = new Date(aroundIso);
  const monthStart = (d, offset) => new Date(d.getFullYear(), d.getMonth() + offset, 1);
  const buckets = [];
  for (let m = -months; m < months; m++) {
    const from = monthStart(around, m);
    const to = monthStart(around, m + 1);
    const n = store.get(
      'SELECT COUNT(*) AS n FROM senders WHERE account_id = ? AND first_seen >= ? AND first_seen < ?',
      accountId, from.toISOString(), to.toISOString(),
    ).n;
    // Monat aus lokaler Zeit bilden (toISOString würde z. B. den 1. August 00:00 MESZ zum 31. Juli machen)
    const month = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}`;
    buckets.push({ month, count: n, after: m >= 0, start: from.getTime() });
  }
  const now = Date.now();
  const before = buckets.filter((b) => !b.after);
  const after = buckets.filter((b) => b.after && b.start <= now);
  for (const b of buckets) delete b.start;
  const avg = (list) => (list.length ? list.reduce((s, b) => s + b.count, 0) / list.length : 0);
  const avgBefore = avg(before);
  const avgAfter = avg(after);
  const scanned = store.get('SELECT last_scan_at FROM accounts WHERE id = ?', accountId)?.last_scan_at;
  return {
    buckets, avgBefore: Math.round(avgBefore * 10) / 10, avgAfter: Math.round(avgAfter * 10) / 10,
    factor: avgBefore > 0 ? Math.round((avgAfter / avgBefore) * 10) / 10 : null,
    notable: after.length > 0 && avgAfter >= 3 && avgAfter >= avgBefore * 1.5,
    scanned: Boolean(scanned),
  };
}

const roundTo = (n, step) => Math.round(n / step) * step;

/** Einschätzung eines möglichen Schadensersatzanspruchs zu einem Vorfall */
export function assessClaim(store, incident) {
  const reasons = [];
  const warnings = [];
  let points = 0;
  const types = incident.data_types || [];
  const cons = incident.consequences || [];
  const sensitive = types.filter((t) => SENSITIVE_WEIGHT[t]);

  if (types.length) { points += 1; reasons.push(`Betroffen: ${types.map((t) => DATA_TYPES.find((d) => d.key === t)?.label || t).join(', ')} – damit hast du die Kontrolle über diese Daten verloren.`); }
  else warnings.push('Unklar, welche Daten betroffen sind. Fordere zuerst Auskunft zum Vorfall an – ohne diese Angabe ist ein Anspruch schwer zu begründen.');
  if (sensitive.length) { points += Math.min(4, sensitive.length * 2); reasons.push('Besonders schutzwürdige Daten betroffen (z. B. Passwort, Bank- oder Ausweisdaten) – das wiegt schwerer.'); }

  const text = `${incident.title || ''} ${incident.description || ''} ${incident.excerpt || ''}`;
  if (THIRD_PARTY.test(text)) { points += 1; reasons.push('Laut Meldung hatten Unbefugte Zugriff auf die Daten – ein bloß hypothetisches Risiko reicht nach dem EuGH nicht, ein tatsächlicher Zugriff schon.'); }
  else warnings.push('Aus der Meldung geht nicht klar hervor, dass Dritte die Daten tatsächlich erlangt haben. Das solltest du per Auskunft klären.');

  const consPoints = { phishing: 1, fraud: 3, identity: 3, costs: 2, time: 1, worry: 1 };
  for (const c of cons) points += consPoints[c] || 0;
  if (cons.length) reasons.push(`Konkrete Folgen angegeben: ${cons.map((c) => CONSEQUENCES.find((x) => x.key === c)?.label).filter(Boolean).join('; ')}.`);
  else warnings.push('Keine konkreten Folgen angegeben. Der bloße Kontrollverlust kann genügen, führt aber meist nur zu geringen Beträgen.');
  if (cons.includes('worry') && cons.length === 1) warnings.push('Sorge allein muss nachvollziehbar sein (EuGH C-340/21) – beschreibe kurz, warum.');

  const limitation = limitationFor(incident.notified_at || incident.incident_date);
  if (limitation?.expired) warnings.unshift(`Der Anspruch ist wahrscheinlich verjährt (Frist endete am ${formatDate(limitation.deadline)}).`);
  else if (limitation?.soon) warnings.unshift(`Achtung: Verjährung am ${formatDate(limitation.deadline)} – in ${limitation.daysLeft} Tagen.`);

  // Orientierungsbetrag: ~100 € für bloßen Kontrollverlust (BGH VI ZR 10/24), mehr bei heiklen Daten/Folgen
  let amount = types.length ? 100 : 50;
  for (const t of sensitive) amount += SENSITIVE_WEIGHT[t];
  for (const c of cons) amount += CONSEQUENCE_WEIGHT[c] || 0;
  amount = roundTo(amount, 50);
  const material = Number(incident.costs) > 0 ? Number(incident.costs) : 0;

  const level = limitation?.expired ? 'verjaehrt' : points >= 6 ? 'gut' : points >= 3 ? 'mittel' : 'schwach';
  return {
    level,
    label: { gut: 'Gut begründet', mittel: 'Begründbar', schwach: 'Eher schwach', verjaehrt: 'Wahrscheinlich verjährt' }[level],
    points, reasons, warnings, limitation,
    suggested: { immaterial: amount, material, total: amount + material },
  };
}