import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { PRESETS, presetForEmail } from './mail/presets.js';
import { withImap, listFolders, findSentFolder } from './mail/imap.js';
import { verifySmtp } from './mail/smtp.js';
import { startJob, getJob, runningJobs, friendlyError } from './jobs.js';
import { scanAccount, scanIncidentsOnly } from './scan.js';
import {
  DATA_TYPES, listIncidents, createIncident, updateIncident, deleteIncident, getIncident, incidentsCsv, incidentsReport,
  CONSEQUENCES, assessClaim, spamTrend,
} from './incidents.js';
import {
  listCompanies, companyDetail, mergeCompanies, setCompanyContact, accountFilter, addCompanyManually, searchSenders,
} from './companies.js';
import { listBrokers, ensureBrokers, BROKER_CATEGORIES } from './brokers.js';
import { cleanRoot, fileMessages, fileDemo, SUBFOLDERS } from './filing.js';
import { previewImport, commitImport } from './importer.js';
import { heuristicCandidates, webLookup } from './contacts.js';
import { languageFor } from './domains.js';
import {
  createAccessDrafts, regenerateDraft, listCases, caseDetail, caseAction, complaint, markManualSent, AUTHORITIES, PHASES,
  createIncidentAccess, createClaim, incidentCases,
} from './cases.js';
import { sendMessages, validateForSend, deadlineFor } from './sender.js';
import { syncReplies, syncDemo } from './replies.js';
import { exportCsv, exportReport } from './export.js';
import { DEFAULT_SETTINGS, DEFAULT_PROFILE } from './db.js';

const PUBLIC_DIR = new URL('../public/', import.meta.url);

function publicAccount(a) {
  if (!a) return null;
  const { password, ...rest } = a;
  return { ...rest, has_password: Boolean(password), scan_folders: a.scan_folders ? JSON.parse(a.scan_folders) : null };
}

function accountFields(body) {
  const f = {
    label: String(body.label || body.email || '').trim(),
    email: String(body.email || '').trim().toLowerCase(),
    username: String(body.username || body.email || '').trim(),
    imap_host: String(body.imap_host || '').trim(),
    imap_port: Number(body.imap_port) || 993,
    imap_secure: body.imap_secure ? 1 : 0,
    smtp_host: String(body.smtp_host || '').trim(),
    smtp_port: Number(body.smtp_port) || 587,
    smtp_secure: body.smtp_secure ? 1 : 0,
  };
  if (!f.email.includes('@')) throw httpError(400, 'Bitte eine gültige E-Mail-Adresse angeben');
  if (!f.imap_host || !f.smtp_host) throw httpError(400, 'IMAP- und SMTP-Server sind erforderlich');
  return f;
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

const ids = (v) => (Array.isArray(v) ? v : [v]).map(Number).filter(Number.isInteger);

export function createApp(store, { token, port }) {
  const app = express();
  app.disable('x-powered-by');
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

  // Schutz gegen DNS-Rebinding und fremde Webseiten: nur lokaler Host, API nur mit Sitzungs-Token.
  app.use((req, res, next) => {
    if (!allowedHosts.has(req.headers.host)) return res.status(403).send('Forbidden host');
    res.set({
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Cache-Control': 'no-store',
    });
    next();
  });

  const indexHtml = () => fs.readFileSync(new URL('index.html', PUBLIC_DIR), 'utf8').replace('__DATAWIPE_TOKEN__', token);
  app.get(['/', '/index.html'], (req, res) => res.type('html').send(indexHtml()));
  app.use(express.static(fileURLToPath(PUBLIC_DIR), { index: false }));

  const api = express.Router();
  api.use(express.json({ limit: '2mb' }));
  api.use((req, res, next) => {
    if (req.headers['x-datawipe-token'] !== token) return res.status(401).json({ error: 'Ungültiges Sitzungs-Token – Seite neu laden' });
    next();
  });

  // ---------- Übersicht ----------
  // Postfach-Auswahl der Oberfläche (?account=<id>); fehlt oder unbekannt → alle Postfächer
  const selectedAccount = (req) => {
    const acc = accountFilter(req.query.account ?? req.body?.accountId);
    return acc && store.get('SELECT 1 FROM accounts WHERE id = ?', acc) ? acc : null;
  };

  api.get('/state', (req, res) => {
    const acc = selectedAccount(req);
    const cases = listCases(store, acc);
    const companies = listCompanies(store, acc);
    const caseScope = acc ? `AND case_id IN (SELECT id FROM cases WHERE account_id = ${acc})` : '';
    const counts = {
      accounts: store.get('SELECT COUNT(*) n FROM accounts').n,
      companies: companies.filter((c) => c.status === 'aktiv' && c.kind !== 'broker').length,
      drafts: store.get(`SELECT COUNT(*) n FROM messages WHERE status IN ('draft','failed') ${caseScope}`).n,
      open: cases.filter((c) => !c.closed_at).length,
      overdue: cases.filter((c) => c.overdue && !c.closed_at).length,
      unreviewed: cases.reduce((s, c) => s + c.unreviewed, 0),
      bounced: cases.filter((c) => c.bounced && !c.closed_at).length,
      done: cases.filter((c) => c.phase === 'erasure_confirmed').length,
      violations: cases.reduce((s, c) => s + c.violations, 0),
      watched: cases.filter((c) => c.watched).length,
      brokers: cases.filter((c) => c.company_kind === 'broker').length,
      suggestions: companies.filter((c) => c.contact_suggestion && c.status === 'aktiv').length,
      unfiled: store.get(`SELECT COUNT(*) n FROM messages WHERE direction = 'in' AND filed_folder IS NULL ${caseScope}`).n,
      incidents: store.get(`SELECT COUNT(*) n FROM incidents WHERE status = 'bestaetigt' ${acc ? `AND account_id = ${acc}` : ''}`).n,
      incidentSuggestions: store.get(`SELECT COUNT(*) n FROM incidents WHERE status = 'vorschlag' ${acc ? `AND account_id = ${acc}` : ''}`).n,
      claims: cases.filter((c) => c.kind === 'claim' && !c.closed_at).length,
      filed: store.get(`SELECT COUNT(*) n FROM messages WHERE direction = 'in' AND filed_folder IS NOT NULL AND filed_folder != '' ${caseScope}`).n,
    };
    const byPhase = {};
    for (const c of cases) byPhase[c.phase] = (byPhase[c.phase] || 0) + 1;
    const upcoming = cases.filter((c) => !c.closed_at && c.due_at && ['access_sent', 'erasure_sent'].includes(c.phase))
      .sort((a, b) => a.due_at.localeCompare(b.due_at)).slice(0, 8);
    const attention = cases.filter((c) => c.violations || (!c.closed_at && (c.overdue || c.unreviewed || c.bounced))).slice(0, 12);
    res.json({
      counts, byPhase, upcoming, attention, phases: PHASES,
      account: acc,
      accounts: store.all('SELECT id, label, email FROM accounts ORDER BY id'),
      profileComplete: Boolean(store.profile().name),
      settings: store.settings(),
      dataFile: store.file,
      jobs: runningJobs(),
    });
  });

  // ---------- Profil & Einstellungen ----------
  api.get('/profile', (req, res) => res.json({ profile: store.profile(), authorities: AUTHORITIES.map((a) => a.state) }));
  api.put('/profile', (req, res) => {
    const p = {};
    for (const k of Object.keys(DEFAULT_PROFILE)) p[k] = String(req.body[k] ?? '').trim().slice(0, k === 'previousAddresses' ? 1000 : 200);
    if (p.birthdate && !/^\d{4}-\d{2}-\d{2}$/.test(p.birthdate)) throw httpError(400, 'Ungültiges Geburtsdatum');
    store.setSetting('profile', p);
    res.json({ profile: store.profile() });
  });
  api.get('/settings', (req, res) => res.json(store.settings()));
  api.put('/settings', (req, res) => {
    const s = store.settings();
    for (const k of Object.keys(DEFAULT_SETTINGS)) if (k in req.body && k !== 'demo') s[k] = req.body[k];
    s.sendDelaySec = Math.min(300, Math.max(0, Number(s.sendDelaySec) || 0));
    s.reminderDays = Math.min(60, Math.max(7, Number(s.reminderDays) || 14));
    s.watchGraceDays = Math.min(60, Math.max(0, Number(s.watchGraceDays ?? 7)));
    s.claimDays = Math.min(60, Math.max(7, Number(s.claimDays) || 14));
    s.fileReplies = Boolean(s.fileReplies);
    s.fileMarkAutoSeen = Boolean(s.fileMarkAutoSeen);
    s.fileRoot = cleanRoot(s.fileRoot);
    s.webLookup = Boolean(s.webLookup);
    store.setSetting('settings', s);
    res.json(store.settings());
  });
  api.post('/wipe', (req, res) => {
    if (req.body?.confirm !== 'ALLES LÖSCHEN') throw httpError(400, 'Bestätigung fehlt');
    if (runningJobs().length) throw httpError(409, 'Bitte warten, bis laufende Aufgaben beendet sind');
    store.wipe();
    res.json({ ok: true });
  });

  // ---------- Postfächer ----------
  api.get('/presets', (req, res) => res.json({ presets: PRESETS, suggestion: presetForEmail(req.query.email)?.id || null }));
  api.get('/accounts', (req, res) => res.json(store.all('SELECT * FROM accounts ORDER BY id').map(publicAccount)));

  api.post('/accounts/test', async (req, res) => {
    const f = accountFields(req.body);
    let password = req.body.password;
    if (!password && req.body.id) password = store.get('SELECT password FROM accounts WHERE id = ?', Number(req.body.id))?.password;
    if (!password) throw httpError(400, 'Passwort fehlt');
    const acc = { ...f, password };
    if (store.settings().demo) return res.json({ imap: true, smtp: true, folders: [], demo: true });
    const out = { imap: false, smtp: false, folders: [], errors: {} };
    try {
      out.folders = await withImap(acc, (c) => listFolders(c));
      out.imap = true;
      out.sentFolder = findSentFolder(out.folders);
    } catch (e) { out.errors.imap = friendlyError(e); }
    try { await verifySmtp(acc); out.smtp = true; } catch (e) { out.errors.smtp = friendlyError(e); }
    res.json(out);
  });

  api.post('/accounts', (req, res) => {
    const f = accountFields(req.body);
    if (!req.body.password) throw httpError(400, 'Passwort fehlt');
    if (store.get('SELECT 1 FROM accounts WHERE email = ?', f.email)) throw httpError(409, 'Dieses Postfach ist bereits eingerichtet');
    const r = store.run(
      `INSERT INTO accounts(label, email, username, password, imap_host, imap_port, imap_secure, smtp_host, smtp_port, smtp_secure, sent_folder)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      f.label, f.email, f.username, String(req.body.password), f.imap_host, f.imap_port, f.imap_secure,
      f.smtp_host, f.smtp_port, f.smtp_secure, req.body.sent_folder || null,
    );
    res.json(publicAccount(store.get('SELECT * FROM accounts WHERE id = ?', Number(r.lastInsertRowid))));
  });

  api.put('/accounts/:id', (req, res) => {
    const id = Number(req.params.id);
    const cur = store.get('SELECT * FROM accounts WHERE id = ?', id);
    if (!cur) throw httpError(404, 'Postfach nicht gefunden');
    if ('scan_folders' in req.body || 'sent_folder' in req.body) {
      store.run('UPDATE accounts SET scan_folders = ?, sent_folder = ? WHERE id = ?',
        req.body.scan_folders ? JSON.stringify(req.body.scan_folders) : cur.scan_folders,
        req.body.sent_folder ?? cur.sent_folder, id);
    }
    if (req.body.imap_host) {
      const f = accountFields(req.body);
      store.run(
        `UPDATE accounts SET label=?, email=?, username=?, imap_host=?, imap_port=?, imap_secure=?, smtp_host=?, smtp_port=?, smtp_secure=?,
           password = COALESCE(?, password) WHERE id = ?`,
        f.label, f.email, f.username, f.imap_host, f.imap_port, f.imap_secure, f.smtp_host, f.smtp_port, f.smtp_secure,
        req.body.password ? String(req.body.password) : null, id,
      );
    }
    res.json(publicAccount(store.get('SELECT * FROM accounts WHERE id = ?', id)));
  });

  api.delete('/accounts/:id', (req, res) => {
    store.run('DELETE FROM accounts WHERE id = ?', Number(req.params.id));
    res.json({ ok: true });
  });

  api.get('/accounts/:id/folders', async (req, res) => {
    const acc = store.get('SELECT * FROM accounts WHERE id = ?', Number(req.params.id));
    if (!acc) throw httpError(404, 'Postfach nicht gefunden');
    if (store.settings().demo) return res.json({ folders: [], selected: [], sentFolder: null });
    const folders = await withImap(acc, (c) => listFolders(c));
    const selected = acc.scan_folders ? JSON.parse(acc.scan_folders) : folders.filter((f) => f.defaultScan).map((f) => f.path);
    res.json({ folders, selected, sentFolder: acc.sent_folder || findSentFolder(folders) });
  });

  api.post('/accounts/:id/scan', (req, res) => {
    const acc = store.get('SELECT * FROM accounts WHERE id = ?', Number(req.params.id));
    if (!acc) throw httpError(404, 'Postfach nicht gefunden');
    if (req.body?.full) {
      store.run('DELETE FROM folder_state WHERE account_id = ?', acc.id);
      store.run('UPDATE accounts SET last_incident_scan_at = NULL WHERE id = ?', acc.id);
    }
    const job = startJob('scan', async (ctx) => {
      if (store.settings().demo) return { messages: 0, newSenders: 0, note: 'Demo-Modus: kein echtes Postfach' };
      return scanAccount(store, acc, ctx);
    });
    res.json({ jobId: job.id });
  });

  api.get('/jobs/:id', (req, res) => {
    const job = getJob(req.params.id);
    if (!job) throw httpError(404, 'Aufgabe nicht gefunden');
    res.json(job);
  });

  // ---------- Unternehmen ----------
  api.get('/companies', (req, res) => res.json(listCompanies(store, selectedAccount(req))));
  api.get('/companies/:id', (req, res) => {
    const c = companyDetail(store, Number(req.params.id));
    if (!c) throw httpError(404, 'Unternehmen nicht gefunden');
    c.language = c.kind === 'broker' ? 'de' : languageFor(c.domains, c.contact_email);
    c.heuristics = c.domains[0] ? heuristicCandidates(c.domains[0], c.language) : [];
    res.json(c);
  });
  api.patch('/companies/:id', (req, res) => {
    const id = Number(req.params.id);
    const cur = store.get('SELECT * FROM companies WHERE id = ?', id);
    if (!cur) throw httpError(404, 'Unternehmen nicht gefunden');
    const b = req.body;
    if ('name' in b) store.run('UPDATE companies SET name = ? WHERE id = ?', String(b.name).trim() || cur.name, id);
    if ('status' in b && ['aktiv', 'ignoriert'].includes(b.status)) store.run('UPDATE companies SET status = ? WHERE id = ?', b.status, id);
    if ('note' in b) store.run('UPDATE companies SET note = ? WHERE id = ?', String(b.note || ''), id);
    if ('webform_url' in b) store.run('UPDATE companies SET webform_url = ? WHERE id = ?', b.webform_url || null, id);
    if ('contact_email' in b) {
      const source = ['manuell', 'web', 'liste', 'heuristik', 'antwort'].includes(b.contact_source) ? b.contact_source : 'manuell';
      setCompanyContact(store, id, b.contact_email, source, b.contact_url || null);
    }
    if (b.dismiss_suggestion) store.run('UPDATE companies SET contact_suggestion = NULL WHERE id = ?', id);
    res.json(companyDetail(store, id));
  });
  // Unternehmen von Hand ergänzen + Absendersuche zur Diagnose
  api.post('/companies', (req, res) => {
    const id = addCompanyManually(store, { input: req.body.input, name: req.body.name, accountId: selectedAccount(req) });
    res.json(companyDetail(store, id));
  });
  // Import aus dem Passwortmanager: Der Browser schickt nur Name, Hosts und Benutzername (keine Passwörter)
  api.post('/import/preview', (req, res) => {
    const entries = (req.body.entries || []).map((e) => ({ name: e?.name, hosts: e?.hosts, username: e?.username }));
    res.json(previewImport(store, entries, selectedAccount(req)));
  });
  api.post('/import/commit', (req, res) => res.json(commitImport(store, req.body.items)));

  api.get('/senders/search', (req, res) => {
    const acc = selectedAccount(req);
    res.json({
      results: searchSenders(store, req.query.q, acc),
      lastScanAt: acc ? store.get('SELECT last_scan_at FROM accounts WHERE id = ?', acc)?.last_scan_at : null,
    });
  });
  api.post('/companies/status', (req, res) => {
    const status = req.body.status === 'ignoriert' ? 'ignoriert' : 'aktiv';
    for (const id of ids(req.body.ids)) store.run('UPDATE companies SET status = ? WHERE id = ?', status, id);
    res.json({ ok: true });
  });
  api.post('/companies/merge', (req, res) => {
    mergeCompanies(store, Number(req.body.targetId), ids(req.body.sourceIds));
    res.json({ ok: true });
  });
  api.post('/companies/:id/lookup', async (req, res) => {
    if (!store.settings().webLookup) throw httpError(403, 'Web-Suche ist in den Einstellungen deaktiviert');
    const c = companyDetail(store, Number(req.params.id));
    if (!c) throw httpError(404, 'Unternehmen nicht gefunden');
    const r = await webLookup(c.domains);
    res.json({ ...r, heuristics: heuristicCandidates(c.domains[0], languageFor(c.domains)) });
  });
  api.post('/companies/lookup-batch', (req, res) => {
    if (!store.settings().webLookup) throw httpError(403, 'Web-Suche ist in den Einstellungen deaktiviert');
    const list = ids(req.body.ids);
    const job = startJob('lookup', async (ctx) => {
      let found = 0;
      for (let i = 0; i < list.length; i++) {
        const c = companyDetail(store, list[i]);
        if (!c || c.contact_email) continue;
        ctx.update(`Suche Kontakt für ${c.name} (${i + 1}/${list.length}) …`, i / list.length);
        try {
          const r = await webLookup(c.domains);
          const best = r.candidates[0];
          if (best && best.score >= 60) {
            store.run("UPDATE companies SET contact_email = ?, contact_source = 'web', contact_url = ? WHERE id = ?", best.email, best.url, c.id);
            store.run(
              `UPDATE messages SET to_addr = ? WHERE status IN ('draft','failed') AND (to_addr IS NULL OR to_addr = '')
               AND case_id IN (SELECT id FROM cases WHERE company_id = ? AND closed_at IS NULL)`, best.email, c.id,
            );
            found++;
            ctx.log(`${c.name}: ${best.email}`);
          } else {
            ctx.log(`${c.name}: keine eindeutige Datenschutz-Adresse gefunden`);
          }
        } catch (e) { ctx.log(`${c.name}: ${e.message}`); }
      }
      return { found, total: list.length };
    });
    res.json({ jobId: job.id });
  });

  // ---------- Datensammler (Auskunfteien, Adresshändler) ----------
  api.get('/brokers', (req, res) => res.json({ categories: BROKER_CATEGORIES, brokers: listBrokers(store, selectedAccount(req)) }));
  api.post('/brokers/ensure', (req, res) => {
    res.json({ companyIds: ensureBrokers(store, (req.body.keys || []).map(String)) });
  });
  api.post('/brokers/request', (req, res) => {
    // Datensammler haben dir nie geschrieben – das sendende Postfach muss ausdrücklich gewählt sein
    const acc = selectedAccount(req);
    if (!acc) throw httpError(400, 'Bitte links oben ein Postfach auswählen – von dort wird die Anfrage gesendet.');
    const companyIds = ensureBrokers(store, (req.body.keys || []).map(String));
    res.json(createAccessDrafts(store, companyIds, { accountId: acc }));
  });

  // ---------- Datenschutzvorfälle (Art. 34 DSGVO) ----------
  // Schadensersatz prüfen: Einschätzung, Indizien, zugehörige Vorgänge
  api.get('/incidents/:id/claim', (req, res) => {
    const id = Number(req.params.id);
    const incident = listIncidents(store).find((i) => i.id === id) || getIncident(store, id);
    if (!incident) throw httpError(404, 'Vorfall nicht gefunden');
    res.json({
      incident,
      assessment: assessClaim(store, incident),
      spam: spamTrend(store, incident.account_id, incident.incident_date || incident.notified_at),
      cases: incidentCases(store, id),
      consequences: CONSEQUENCES,
      dataTypes: DATA_TYPES.map(({ key, label }) => ({ key, label })),
      claimDays: store.settings().claimDays || 14,
    });
  });
  api.post('/incidents/:id/access', (req, res) => res.json(createIncidentAccess(store, Number(req.params.id))));
  api.post('/incidents/:id/claim', (req, res) => res.json(createClaim(store, Number(req.params.id), req.body.amount)));

  api.get('/incidents', (req, res) => {
    res.json({ incidents: listIncidents(store, selectedAccount(req)), dataTypes: DATA_TYPES.map(({ key, label }) => ({ key, label })) });
  });
  api.post('/incidents', (req, res) => res.json(createIncident(store, { ...req.body, accountId: selectedAccount(req) })));
  api.patch('/incidents/:id', (req, res) => res.json(updateIncident(store, Number(req.params.id), req.body || {})));
  api.delete('/incidents/:id', (req, res) => {
    if (!getIncident(store, Number(req.params.id))) throw httpError(404, 'Vorfall nicht gefunden');
    deleteIncident(store, Number(req.params.id));
    res.json({ ok: true });
  });
  api.post('/incidents/scan', (req, res) => {
    if (runningJobs().some((j) => ['scan', 'incidents'].includes(j.type))) throw httpError(409, 'Es läuft bereits ein Scan');
    const acc = selectedAccount(req);
    const job = startJob('incidents', async (ctx) => {
      if (store.settings().demo) return { found: 0, note: 'Demo-Modus: kein echtes Postfach' };
      const accounts = store.all(`SELECT * FROM accounts ${acc ? 'WHERE id = ?' : ''} ORDER BY id`, ...(acc ? [acc] : []));
      const total = { found: 0, errors: [] };
      for (const a of accounts) {
        try { total.found += (await scanIncidentsOnly(store, a, ctx)).found; } catch (e) { total.errors.push(`${a.email}: ${friendlyError(e)}`); }
      }
      return total;
    });
    res.json({ jobId: job.id });
  });
  api.get('/incidents.csv', (req, res) => {
    res.type('text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="datawipe-vorfaelle.csv"')
      .send(incidentsCsv(store, selectedAccount(req)));
  });

  // ---------- Vorgänge ----------
  api.get('/cases', (req, res) => res.json(listCases(store, selectedAccount(req))));
  api.post('/cases', (req, res) => res.json(createAccessDrafts(store, ids(req.body.companyIds), { accountId: selectedAccount(req) })));
  api.get('/cases/:id', (req, res) => {
    const c = caseDetail(store, Number(req.params.id));
    if (!c) throw httpError(404, 'Vorgang nicht gefunden');
    res.json(c);
  });
  api.post('/cases/:id/action', (req, res) => res.json(caseAction(store, Number(req.params.id), String(req.body.action), req.body)));
  api.get('/cases/:id/complaint', (req, res) => res.json(complaint(store, Number(req.params.id))));

  api.patch('/messages/:id', (req, res) => {
    const id = Number(req.params.id);
    const m = store.get('SELECT * FROM messages WHERE id = ?', id);
    if (!m) throw httpError(404, 'Nachricht nicht gefunden');
    if ('reviewed' in req.body) store.run('UPDATE messages SET reviewed = ? WHERE id = ?', req.body.reviewed ? 1 : 0, id);
    if (['subject', 'body', 'to_addr'].some((k) => k in req.body)) {
      if (!['draft', 'failed'].includes(m.status)) throw httpError(409, 'Versendete Nachrichten können nicht geändert werden');
      store.run('UPDATE messages SET subject = COALESCE(?, subject), body = COALESCE(?, body), to_addr = COALESCE(?, to_addr) WHERE id = ?',
        req.body.subject ?? null, req.body.body ?? null, req.body.to_addr != null ? String(req.body.to_addr).trim().toLowerCase() : null, id);
    }
    res.json(store.get('SELECT * FROM messages WHERE id = ?', id));
  });
  api.delete('/messages/:id', (req, res) => {
    const m = store.get("SELECT * FROM messages WHERE id = ? AND status IN ('draft','failed')", Number(req.params.id));
    if (!m) throw httpError(409, 'Nur Entwürfe können verworfen werden');
    store.tx(() => {
      store.run('DELETE FROM messages WHERE id = ?', m.id);
      const k = store.get('SELECT * FROM cases WHERE id = ?', m.case_id);
      const remaining = store.get('SELECT COUNT(*) n FROM messages WHERE case_id = ?', k.id).n;
      if (!remaining) store.run('DELETE FROM cases WHERE id = ?', k.id);
      else if (k.phase === 'erasure_draft' && m.kind === 'erasure') store.run("UPDATE cases SET phase = 'access_answered' WHERE id = ?", k.id);
    });
    res.json({ ok: true });
  });
  api.post('/messages/:id/regenerate', (req, res) => {
    regenerateDraft(store, Number(req.params.id), req.body.lang === 'en' ? 'en' : req.body.lang === 'de' ? 'de' : undefined);
    res.json(store.get('SELECT * FROM messages WHERE id = ?', Number(req.params.id)));
  });
  api.post('/messages/:id/manual-sent', (req, res) => {
    markManualSent(store, Number(req.params.id), req.body.date, (msg, date) => deadlineFor(store, msg, date));
    res.json({ ok: true });
  });

  api.post('/send/check', (req, res) => res.json({ problems: validateForSend(store, ids(req.body.ids)) }));
  api.post('/send', (req, res) => {
    const list = ids(req.body.ids);
    const problems = validateForSend(store, list);
    if (problems.length) return res.status(400).json({ error: 'Einige Entwürfe können nicht gesendet werden', problems });
    if (runningJobs().some((j) => j.type === 'send')) throw httpError(409, 'Es läuft bereits ein Versand');
    const job = startJob('send', (ctx) => sendMessages(store, list, ctx));
    res.json({ jobId: job.id });
  });

  // Postfach aufräumen: bereits zugeordnete Antworten jetzt einsortieren
  api.get('/filing', (req, res) => res.json({ root: cleanRoot(store.settings().fileRoot), subfolders: Object.values(SUBFOLDERS) }));
  api.post('/file-replies', (req, res) => {
    if (runningJobs().some((j) => j.type === 'sync' || j.type === 'file')) throw httpError(409, 'Es läuft bereits ein Abgleich');
    const job = startJob('file', async (ctx) => {
      if (store.settings().demo) return fileDemo(store);
      const total = { filed: 0, missing: 0, errors: [] };
      for (const acc of store.all('SELECT * FROM accounts')) {
        ctx.update(`Sortiere Antworten in ${acc.email} ein …`);
        try {
          const r = await withImap(acc, (client) => fileMessages(client, store, acc, ctx));
          total.filed += r.filed;
          total.missing += r.missing;
        } catch (e) {
          total.errors.push(`${acc.email}: ${friendlyError(e)}`);
        }
      }
      return total;
    });
    res.json({ jobId: job.id });
  });

  api.post('/sync', (req, res) => {
    const job = startJob('sync', async (ctx) => {
      if (store.settings().demo) {
        const r = syncDemo(store);
        return store.settings().fileReplies ? { ...r, filed: fileDemo(store).filed } : r;
      }
      const accounts = store.all('SELECT * FROM accounts');
      const total = { matched: 0, bounces: 0, errors: [] };
      for (const acc of accounts) {
        ctx.log(`Postfach ${acc.email}`);
        try {
          const r = await syncReplies(store, acc, ctx);
          total.matched += r.matched;
          total.bounces += r.bounces;
        } catch (e) {
          total.errors.push(`${acc.email}: ${friendlyError(e)}`);
        }
      }
      return total;
    });
    res.json({ jobId: job.id });
  });

  // ---------- Export ----------
  api.get('/export.csv', (req, res) => {
    res.type('text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="datawipe-export.csv"').send(exportCsv(store, selectedAccount(req)));
  });
  app.use('/api', api);

  // Druckansicht in eigenem Tab (Token als Parameter, da hier kein Header gesetzt werden kann)
  app.get('/report', (req, res) => {
    if (req.query.t !== token) return res.status(401).send('Ungültiges Token – bitte aus der App heraus öffnen.');
    const list = req.query.ids ? ids(String(req.query.ids).split(',')) : null;
    res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.type('html').send(exportReport(store, list, selectedAccount(req)));
  });
  app.get('/incidents-report', (req, res) => {
    if (req.query.t !== token) return res.status(401).send('Ungültiges Token – bitte aus der App heraus öffnen.');
    res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.type('html').send(incidentsReport(store, selectedAccount(req)));
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Nicht gefunden' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? friendlyError(err) : err.message });
  });

  return app;
}
