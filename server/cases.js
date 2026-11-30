import fs from 'node:fs';
import { parseCompany } from './companies.js';
import { languageFor } from './domains.js';
import { accessRequest, erasureRequest, reminderRequest, violationNotice, complaintText, claimRequest } from './templates.js';
import { addDaysDeadline, isPast, nowIso } from './dates.js';
import { DATA_TYPES, getIncident } from './incidents.js';
import { loginsFor } from './importer.js';

const AUTHORITIES = JSON.parse(
  fs.readFileSync(new URL('./data/authorities.json', import.meta.url), 'utf8'),
).authorities;
export { AUTHORITIES };

/*
 * Zweistufiger Ablauf je Unternehmen:
 *   access_draft → access_sent → access_answered → erasure_draft → erasure_sent → erasure_confirmed (abgeschlossen)
 * Die Löschung wird erst freigegeben, wenn die Auskunft beantwortet ist ODER die Frist abgelaufen ist.
 */
export const PHASES = {
  access_draft: 'Auskunft: Entwurf',
  access_sent: 'Auskunft angefragt',
  access_answered: 'Auskunft erhalten',
  erasure_draft: 'Löschung: Entwurf',
  erasure_sent: 'Löschung beantragt',
  erasure_confirmed: 'Löschung bestätigt',
  // Schadensersatz nach Art. 82 DSGVO (eigene Vorgangsart „claim“)
  claim_draft: 'Forderung: Entwurf',
  claim_sent: 'Forderung gestellt',
  claim_paid: 'Zahlung erhalten',
  claim_rejected: 'Forderung abgelehnt',
  closed: 'Geschlossen',
};

const OPEN_SENT = new Set(['access_sent', 'erasure_sent', 'claim_sent']);

function touch(store, caseId, fields = {}) {
  const sets = Object.keys(fields).map((k) => `${k} = ?`);
  sets.push("updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')");
  store.run(`UPDATE cases SET ${sets.join(', ')} WHERE id = ?`, ...Object.values(fields), caseId);
}

/**
 * E-Mail-Adresse, unter der das Unternehmen dich in diesem Vorgang kennt.
 * Jedes Postfach ist eine eigene Identität: Ein Schreiben nennt nur die Adresse des eigenen Postfachs,
 * damit das Unternehmen deine Postfächer nicht miteinander verknüpfen kann.
 */
export function identityEmails(store, companyId, accountId) {
  const acc = store.get('SELECT email FROM accounts WHERE id = ?', accountId);
  return acc ? [acc.email] : [];
}

/** Postfächer, an die das Unternehmen geschrieben hat (meiste Mails zuerst). */
function accountsForCompany(store, companyId) {
  const fromSenders = store.all(
    `SELECT s.account_id, SUM(s.count) AS n FROM senders s JOIN accounts a ON a.id = s.account_id
     WHERE s.company_id = ? GROUP BY s.account_id ORDER BY n DESC`, companyId,
  ).map((r) => r.account_id);
  // von Hand zugeordnete Postfächer (Unternehmen hinzufügen)
  const linked = store.all('SELECT account_id FROM company_links WHERE company_id = ?', companyId).map((r) => r.account_id);
  return [...new Set([...fromSenders, ...linked])];
}

function render(store, kind, caseRow, companyRow, extra = {}) {
  const profile = store.profile();
  const emails = identityEmails(store, companyRow.id, caseRow.account_id);
  // Benutzername(n) aus dem Passwortmanager helfen dem Unternehmen, das Konto zu finden
  const company = { ...companyRow, logins: loginsFor(store, companyRow.id, caseRow.account_id, emails) };
  const lang = extra.lang || caseRow.language;
  const incident = caseRow.incident_id ? getIncident(store, caseRow.incident_id) : null;
  if (kind === 'access') return accessRequest({ lang, profile, emails, company, incident });
  if (kind === 'claim') {
    const typeLabels = (incident?.data_types || []).map((t) => DATA_TYPES.find((d) => d.key === t)?.label || t);
    return claimRequest({
      lang, profile, emails, company, incident, typeLabels,
      amount: caseRow.claim_amount, days: store.settings().claimDays || 14,
    });
  }
  if (kind === 'erasure') {
    const access = store.get(
      "SELECT date FROM messages WHERE case_id = ? AND kind = 'access' AND status IN ('sent','bounced') ORDER BY id LIMIT 1",
      caseRow.id,
    );
    return erasureRequest({ lang, profile, emails, company, accessSentAt: access?.date });
  }
  if (kind === 'reminder') return reminderRequest({ lang, profile, ...extra });
  if (kind === 'violation') return violationNotice({ lang, profile, emails, company, ...extra });
  throw new Error(`Unbekannter Typ ${kind}`);
}

function openViolations(store, caseId) {
  return store.all("SELECT * FROM violations WHERE case_id = ? AND status = 'neu' ORDER BY date", caseId);
}

function violationContext(store, caseRow) {
  const erasure = lastSent(store, caseRow.id, ['erasure']);
  const days = store.settings().reminderDays || 14;
  return {
    erasureSentAt: erasure?.date || null,
    confirmedAt: caseRow.erased_at,
    violations: openViolations(store, caseRow.id),
    newDueAt: addDaysDeadline(nowIso(), days),
  };
}

function insertDraft(store, caseId, kind, toAddr, tpl, extra = {}) {
  const r = store.run(
    `INSERT INTO messages(case_id, direction, kind, to_addr, subject, body, status, in_reply_to, refs)
     VALUES(?, 'out', ?, ?, ?, ?, 'draft', ?, ?)`,
    caseId, kind, toAddr || null, tpl.subject, tpl.body, extra.inReplyTo || null, extra.refs || null,
  );
  return Number(r.lastInsertRowid);
}

/**
 * Stufe 1: legt für ausgewählte Unternehmen Auskunfts-Entwürfe an – je Postfach ein eigener Vorgang.
 * Mit accountId nur für dieses Postfach; ohne („alle Postfächer“) für jedes Postfach, an das das
 * Unternehmen geschrieben hat.
 */
export function createAccessDrafts(store, companyIds, { accountId = null } = {}) {
  const created = [];
  const skipped = [];
  const accEmail = (aid) => store.get('SELECT email FROM accounts WHERE id = ?', aid)?.email || '';
  store.tx(() => {
    for (const id of companyIds) {
      const company = parseCompany(store.get('SELECT * FROM companies WHERE id = ?', id));
      if (!company) continue;
      const targets = accountId ? [accountId] : accountsForCompany(store, id);
      if (accountId && !store.get('SELECT 1 FROM accounts WHERE id = ?', accountId)) {
        skipped.push({ id, name: company.name, reason: 'Postfach nicht gefunden' });
        continue;
      }
      if (!targets.length) {
        skipped.push({ id, name: company.name, reason: 'Bitte zuerst ein Postfach auswählen, von dem aus gesendet wird' });
        continue;
      }
      // Die mitgelieferten Datensammler sind deutsche Unternehmen – unabhängig von ihrer Domain (.com)
      const language = company.kind === 'broker' ? 'de' : languageFor(company.domains, company.contact_email);
      for (const aid of targets) {
        if (store.get("SELECT 1 FROM cases WHERE company_id = ? AND account_id = ? AND kind = 'dsgvo' AND closed_at IS NULL", id, aid)) {
          skipped.push({ id, name: company.name, reason: `Für ${accEmail(aid)} läuft bereits ein Vorgang` });
          continue;
        }
        const r = store.run('INSERT INTO cases(company_id, account_id, phase, language) VALUES(?, ?, ?, ?)',
          id, aid, 'access_draft', language);
        const caseId = Number(r.lastInsertRowid);
        const caseRow = store.get('SELECT * FROM cases WHERE id = ?', caseId);
        insertDraft(store, caseId, 'access', company.contact_email, render(store, 'access', caseRow, company));
        created.push(caseId);
      }
    }
  });
  return { created, skipped };
}

export function regenerateDraft(store, messageId, lang) {
  const msg = store.get("SELECT * FROM messages WHERE id = ? AND status IN ('draft','failed')", messageId);
  if (!msg) throw new Error('Nur Entwürfe können neu erzeugt werden');
  const caseRow = store.get('SELECT * FROM cases WHERE id = ?', msg.case_id);
  const company = parseCompany(store.get('SELECT * FROM companies WHERE id = ?', caseRow.company_id));
  let extra = { lang };
  if (msg.kind === 'reminder') extra = { lang, ...reminderContext(store, caseRow) };
  if (msg.kind === 'violation') extra = { lang, ...violationContext(store, caseRow) };
  const tpl = render(store, msg.kind, caseRow, company, extra);
  if (lang) touch(store, caseRow.id, { language: lang });
  store.run('UPDATE messages SET subject = ?, body = ? WHERE id = ?', tpl.subject, tpl.body, messageId);
}

function lastSent(store, caseId, kinds) {
  return store.get(
    `SELECT * FROM messages WHERE case_id = ? AND direction = 'out' AND status IN ('sent','bounced')
     AND kind IN (${kinds.map(() => '?').join(',')}) ORDER BY date DESC, id DESC LIMIT 1`,
    caseId, ...kinds,
  );
}

function reminderContext(store, caseRow) {
  const kind = caseRow.kind === 'claim' ? 'claim' : caseRow.phase.startsWith('erasure') ? 'erasure' : 'access';
  const original = lastSent(store, caseRow.id, [kind]);
  if (!original) throw new Error('Kein gesendetes Schreiben gefunden, auf das sich die Erinnerung beziehen kann');
  const days = store.settings().reminderDays || 14;
  return { original, dueAt: caseRow.due_at, newDueAt: addDaysDeadline(nowIso(), days) };
}

/** Wird vom Versand aufgerufen, sobald eine Nachricht erfolgreich raus ist. */
export function onMessageSent(store, msg, dueAt) {
  const caseRow = store.get('SELECT * FROM cases WHERE id = ?', msg.case_id);
  if (msg.kind === 'access') touch(store, caseRow.id, { phase: 'access_sent', due_at: dueAt });
  else if (msg.kind === 'erasure') touch(store, caseRow.id, { phase: 'erasure_sent', due_at: dueAt, reminder_count: 0 });
  else if (msg.kind === 'claim') touch(store, caseRow.id, { phase: 'claim_sent', due_at: dueAt, reminder_count: 0 });
  else if (msg.kind === 'reminder') {
    touch(store, caseRow.id, { due_at: dueAt, reminder_count: caseRow.reminder_count + 1, reminded_at: nowIso() });
  } else if (msg.kind === 'violation') {
    // Widerspruch nach Verstoß: Vorgang wird wieder geöffnet, Nachfrist läuft; danach ist die Beschwerde möglich
    touch(store, caseRow.id, {
      phase: 'erasure_sent', closed_at: null, close_reason: null, due_at: dueAt,
      reminder_count: caseRow.reminder_count + 1, reminded_at: nowIso(),
    });
    store.run("UPDATE violations SET status = 'gemeldet' WHERE case_id = ? AND status = 'neu'", caseRow.id);
  }
}

export function caseFlags(store, caseRow) {
  const overdue = OPEN_SENT.has(caseRow.phase) && isPast(caseRow.due_at);
  const unreviewed = store.get(
    "SELECT COUNT(*) AS n FROM messages WHERE case_id = ? AND direction = 'in' AND reviewed = 0", caseRow.id,
  ).n;
  const bounced = Boolean(store.get(
    "SELECT 1 FROM messages WHERE case_id = ? AND direction = 'out' AND status = 'bounced' AND id = (SELECT MAX(id) FROM messages WHERE case_id = ? AND direction = 'out' AND status != 'draft')",
    caseRow.id, caseRow.id,
  ));
  const pending = store.all("SELECT id, status FROM messages WHERE case_id = ? AND status IN ('draft','failed','queued')", caseRow.id);
  const hasDraft = pending.length > 0;
  const draftIds = pending.filter((m) => m.status !== 'queued').map((m) => m.id);
  const violations = store.get("SELECT COUNT(*) AS n FROM violations WHERE case_id = ? AND status = 'neu'", caseRow.id).n;
  const watched = Boolean(caseRow.erased_at);
  const actions = [];
  if (caseRow.kind === 'claim') {
    // Forderung: bezahlt / abgelehnt / Erinnerung mit letzter Frist – keine Beschwerde (Behörden sprechen keinen Schadensersatz zu)
    if (caseRow.closed_at) actions.push('reopen');
    else {
      if (bounced && !hasDraft) actions.push('resend');
      if (caseRow.phase === 'claim_sent') actions.push('claim_paid', 'claim_rejected');
      if (overdue && !hasDraft && caseRow.reminder_count === 0) actions.push('reminder');
      actions.push('close');
    }
    const nextSteps = caseRow.phase === 'claim_rejected' || (overdue && caseRow.reminder_count > 0);
    return { overdue, unreviewed, bounced, hasDraft, draftIds, violations: 0, watched: false, nextSteps, actions };
  }
  if (caseRow.closed_at) {
    if (caseRow.phase === 'erasure_confirmed' && violations) {
      if (!hasDraft) actions.push('violation_notice');
      actions.push('complaint', 'dismiss_violations');
    }
    actions.push('reopen');
  } else {
    if (bounced && !hasDraft) actions.push('resend');
    if (caseRow.phase === 'access_sent') actions.push('mark_answered');
    if (caseRow.phase === 'access_answered' || (caseRow.phase === 'access_sent' && overdue)) actions.push('start_erasure');
    if (caseRow.phase === 'erasure_sent') actions.push('confirm_erasure');
    if (overdue && !hasDraft) actions.push('reminder');
    if ((overdue && caseRow.reminder_count > 0) || violations) actions.push('complaint');
    if (violations) actions.push('dismiss_violations');
    actions.push('close');
  }
  return { overdue, unreviewed, bounced, hasDraft, draftIds, violations, watched, actions };
}

/** Vorgänge, optional nur die eines Postfachs. */
export function listCases(store, accountId = null) {
  const acc = Number.isInteger(Number(accountId)) && Number(accountId) > 0 ? Number(accountId) : null;
  const rows = store.all(`
    SELECT k.*, c.name AS company_name, c.contact_email, c.domains, c.kind AS company_kind, a.email AS account_email,
      (SELECT MAX(date) FROM messages m WHERE m.case_id = k.id AND m.direction = 'in') AS last_reply_at
    FROM cases k JOIN companies c ON c.id = k.company_id LEFT JOIN accounts a ON a.id = k.account_id
    ${acc ? 'WHERE k.account_id = ?' : ''}
    ORDER BY k.updated_at DESC`, ...(acc ? [acc] : []));
  return rows.map((r) => ({ ...r, domains: JSON.parse(r.domains || '[]'), phase_label: PHASES[r.phase], ...caseFlags(store, r) }));
}

export function caseDetail(store, id) {
  const caseRow = store.get(
    'SELECT k.*, a.email AS account_email FROM cases k LEFT JOIN accounts a ON a.id = k.account_id WHERE k.id = ?', id,
  );
  if (!caseRow) return null;
  const company = parseCompany(store.get('SELECT * FROM companies WHERE id = ?', caseRow.company_id));
  const messages = store.all('SELECT * FROM messages WHERE case_id = ? ORDER BY COALESCE(date, created_at), id', id)
    .map((m) => ({ ...m, attachments: m.attachments ? JSON.parse(m.attachments) : [] }));
  const violationList = store.all('SELECT * FROM violations WHERE case_id = ? ORDER BY date DESC', id);
  // Datenschutzvorfälle, die das Unternehmen dieser Identität (Postfach) gemeldet hat
  const incidents = store.all(
    `SELECT * FROM incidents WHERE company_id = ? AND account_id IS ? AND status = 'bestaetigt'
     ORDER BY COALESCE(incident_date, notified_at) DESC`, caseRow.company_id, caseRow.account_id,
  ).map((r) => ({ ...r, data_types: JSON.parse(r.data_types || '[]') }));
  return {
    ...caseRow, phase_label: PHASES[caseRow.phase], company, messages, violationList, incidents,
    linkedIncident: caseRow.incident_id ? getIncident(store, caseRow.incident_id) : null,
    watchSince: caseRow.erased_at ? new Date(new Date(caseRow.erased_at).getTime() + (store.settings().watchGraceDays ?? 7) * 864e5).toISOString() : null,
    ...caseFlags(store, caseRow),
  };
}

/** Benutzeraktionen im Vorgang. */
export function caseAction(store, id, action, payload = {}) {
  const caseRow = store.get('SELECT * FROM cases WHERE id = ?', id);
  if (!caseRow) throw new Error('Vorgang nicht gefunden');
  const flags = caseFlags(store, caseRow);
  if (!flags.actions.includes(action)) throw new Error(`Aktion „${action}“ ist im aktuellen Status nicht möglich`);
  const company = parseCompany(store.get('SELECT * FROM companies WHERE id = ?', caseRow.company_id));

  switch (action) {
    case 'mark_answered':
      touch(store, id, { phase: 'access_answered' });
      store.run("UPDATE messages SET reviewed = 1 WHERE case_id = ? AND direction = 'in'", id);
      return {};
    case 'start_erasure': {
      store.run("DELETE FROM messages WHERE case_id = ? AND status = 'draft' AND kind = 'reminder'", id);
      touch(store, id, { phase: 'erasure_draft', due_at: null, reminder_count: 0 });
      const fresh = store.get('SELECT * FROM cases WHERE id = ?', id);
      const lastAccess = lastSent(store, id, ['access']);
      const mid = insertDraft(store, id, 'erasure', lastAccess?.to_addr || company.contact_email,
        render(store, 'erasure', fresh, company),
        lastAccess?.message_id ? { inReplyTo: lastAccess.message_id, refs: lastAccess.message_id } : {});
      return { messageId: mid };
    }
    case 'reminder': {
      const ctx = reminderContext(store, caseRow);
      const tpl = render(store, 'reminder', caseRow, company, ctx);
      const refs = [ctx.original.refs, ctx.original.message_id].filter(Boolean).join(' ');
      const mid = insertDraft(store, id, 'reminder', ctx.original.to_addr, tpl,
        { inReplyTo: ctx.original.message_id, refs });
      return { messageId: mid };
    }
    case 'resend': {
      const last = store.get(
        "SELECT * FROM messages WHERE case_id = ? AND direction = 'out' AND status = 'bounced' ORDER BY id DESC LIMIT 1", id,
      );
      const mid = insertDraft(store, id, last.kind, company.contact_email !== last.to_addr ? company.contact_email : null,
        { subject: last.subject, body: last.body }, { inReplyTo: last.in_reply_to, refs: last.refs });
      return { messageId: mid };
    }
    case 'confirm_erasure':
      // Ab jetzt überwacht der Wächter, ob das Unternehmen trotzdem weiter schreibt
      touch(store, id, {
        phase: 'erasure_confirmed', closed_at: nowIso(), close_reason: 'Löschung bestätigt',
        erased_at: caseRow.erased_at || nowIso(),
      });
      store.run("UPDATE messages SET reviewed = 1 WHERE case_id = ? AND direction = 'in'", id);
      return {};
    case 'violation_notice': {
      const lastErasure = lastSent(store, id, ['erasure', 'violation']);
      const ctx = violationContext(store, caseRow);
      const refs = [lastErasure?.refs, lastErasure?.message_id].filter(Boolean).join(' ');
      const mid = insertDraft(store, id, 'violation', company.contact_email || lastErasure?.to_addr,
        render(store, 'violation', caseRow, company, ctx),
        lastErasure?.message_id ? { inReplyTo: lastErasure.message_id, refs } : {});
      return { messageId: mid };
    }
    case 'dismiss_violations':
      store.run("UPDATE violations SET status = 'ignoriert' WHERE case_id = ? AND status = 'neu'", id);
      return {};
    case 'claim_paid': {
      const paid = payload.amount === '' || payload.amount == null ? caseRow.claim_amount : Number(String(payload.amount).replace(',', '.'));
      if (!Number.isFinite(paid) || paid < 0) throw new Error('Ungültiger Betrag');
      touch(store, id, { phase: 'claim_paid', paid_amount: paid, closed_at: nowIso(), close_reason: 'Zahlung erhalten' });
      store.run("UPDATE messages SET reviewed = 1 WHERE case_id = ? AND direction = 'in'", id);
      return {};
    }
    case 'claim_rejected':
      touch(store, id, { phase: 'claim_rejected', closed_at: nowIso(), close_reason: 'Forderung abgelehnt' });
      store.run("UPDATE messages SET reviewed = 1 WHERE case_id = ? AND direction = 'in'", id);
      return {};
    case 'complaint':
      touch(store, id, { complained_at: nowIso() });
      return { complaint: complaint(store, id) };
    case 'close':
      store.run("DELETE FROM messages WHERE case_id = ? AND status IN ('draft','failed')", id);
      touch(store, id, { closed_at: nowIso(), close_reason: 'Manuell geschlossen' });
      return {};
    case 'reopen':
      touch(store, id, {
        closed_at: null, close_reason: null,
        ...(caseRow.kind === 'claim' && ['claim_paid', 'claim_rejected'].includes(caseRow.phase) ? { phase: 'claim_sent' } : {}),
      });
      return {};
    default:
      throw new Error('Unbekannte Aktion');
  }
}

export function complaint(store, id) {
  const caseRow = store.get('SELECT * FROM cases WHERE id = ?', id);
  const company = parseCompany(store.get('SELECT * FROM companies WHERE id = ?', caseRow.company_id));
  const outgoing = store.all("SELECT * FROM messages WHERE case_id = ? AND direction = 'out' ORDER BY date", id);
  const profile = store.profile();
  const authority = AUTHORITIES.find((a) => a.state === profile.state) || null;
  const violations = store.all("SELECT * FROM violations WHERE case_id = ? AND status != 'ignoriert' ORDER BY date", id);
  const overdue = OPEN_SENT.has(caseRow.phase) && isPast(caseRow.due_at);
  return { text: complaintText({ profile, company, caseRow, outgoing, authority, violations, overdue }), authority };
}

/** Für Webformulare: Anfrage als manuell versendet markieren (Frist läuft ab dem angegebenen Datum). */
export function markManualSent(store, messageId, dateIso, deadlineFn) {
  const msg = store.get("SELECT * FROM messages WHERE id = ? AND status IN ('draft','failed')", messageId);
  if (!msg) throw new Error('Entwurf nicht gefunden');
  const date = dateIso ? new Date(dateIso).toISOString() : nowIso();
  store.tx(() => {
    store.run("UPDATE messages SET status = 'sent', date = ?, manual = 1, error = NULL WHERE id = ?", date, messageId);
    onMessageSent(store, msg, deadlineFn(msg, date));
  });
}

// ---------------------------------------------------------------- Datenschutzvorfall → Auskunft / Schadensersatz

function incidentContext(store, incidentId) {
  const incident = getIncident(store, incidentId);
  if (!incident) throw new Error('Vorfall nicht gefunden');
  if (incident.status !== 'bestaetigt') throw new Error('Bitte den Vorfall zuerst bestätigen');
  if (!incident.company_id || !incident.account_id) throw new Error('Dem Vorfall fehlt Unternehmen oder Postfach');
  const company = parseCompany(store.get('SELECT * FROM companies WHERE id = ?', incident.company_id));
  return { incident, company };
}

/**
 * Auskunft zum Vorfall (Art. 15 + 34): ein normaler DSGVO-Vorgang (zweistufig wie immer),
 * dessen Schreiben zusätzlich gezielt nach dem Vorfall fragt.
 */
export function createIncidentAccess(store, incidentId) {
  const { incident, company } = incidentContext(store, incidentId);
  const open = store.get(
    "SELECT id FROM cases WHERE company_id = ? AND account_id = ? AND kind = 'dsgvo' AND closed_at IS NULL",
    company.id, incident.account_id,
  );
  if (open) return { caseId: open.id, existing: true };
  return store.tx(() => {
    const language = company.kind === 'broker' ? 'de' : languageFor(company.domains, company.contact_email);
    const caseId = Number(store.run(
      "INSERT INTO cases(company_id, account_id, phase, language, incident_id) VALUES(?, ?, 'access_draft', ?, ?)",
      company.id, incident.account_id, language, incident.id,
    ).lastInsertRowid);
    const caseRow = store.get('SELECT * FROM cases WHERE id = ?', caseId);
    insertDraft(store, caseId, 'access', company.contact_email, render(store, 'access', caseRow, company));
    return { caseId, existing: false };
  });
}

/** Schadensersatz nach Art. 82: eigener Vorgang (kind = claim) mit Forderungsschreiben als Entwurf */
export function createClaim(store, incidentId, amount) {
  const { incident, company } = incidentContext(store, incidentId);
  const value = Number(String(amount ?? '').replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) throw new Error('Bitte einen Betrag größer 0 angeben');
  if (value > 100000) throw new Error('Der Betrag wirkt unrealistisch hoch – bitte prüfen');
  const open = store.get("SELECT id FROM cases WHERE incident_id = ? AND kind = 'claim' AND closed_at IS NULL", incident.id);
  if (open) return { caseId: open.id, existing: true };
  return store.tx(() => {
    const language = company.kind === 'broker' ? 'de' : languageFor(company.domains, company.contact_email);
    const caseId = Number(store.run(
      "INSERT INTO cases(company_id, account_id, phase, language, kind, incident_id, claim_amount) VALUES(?, ?, 'claim_draft', ?, 'claim', ?, ?)",
      company.id, incident.account_id, language, incident.id, Math.round(value * 100) / 100,
    ).lastInsertRowid);
    const caseRow = store.get('SELECT * FROM cases WHERE id = ?', caseId);
    insertDraft(store, caseId, 'claim', company.contact_email, render(store, 'claim', caseRow, company));
    return { caseId, existing: false };
  });
}

/** Vorgänge zu einem Vorfall (Auskunft zum Vorfall, Forderung) */
export function incidentCases(store, incidentId) {
  const incident = getIncident(store, incidentId);
  if (!incident) return { access: null, claim: null };
  const access = store.get(
    `SELECT id, phase, closed_at, incident_id FROM cases WHERE company_id = ? AND account_id = ? AND kind = 'dsgvo'
     ORDER BY (incident_id = ?) DESC, id DESC LIMIT 1`, incident.company_id, incident.account_id, incident.id,
  ) || null;
  const claim = store.get("SELECT id, phase, closed_at, claim_amount, paid_amount, due_at FROM cases WHERE incident_id = ? AND kind = 'claim' ORDER BY id DESC LIMIT 1", incident.id) || null;
  return { access, claim };
}