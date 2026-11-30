import { baseDomain, companyKeyFor, knownCompanyFor, prettyNameFromDomain, isFreemail } from './domains.js';
import { NOREPLY_LOCAL, PRIVACY_ANY, localPart } from './mailmatch.js';

export function parseCompany(row) {
  if (!row) return null;
  return { ...row, domains: JSON.parse(row.domains || '[]') };
}

/** Findet oder legt ein Unternehmen für eine Absender-Domain an. */
function cleanDisplayName(name) {
  const n = String(name || '').replace(/["']/g, '').split(/\s+[|–-]\s+/)[0]
    .replace(/\b(newsletter|team|service|info|kundenservice|no-?reply)\b/gi, '').replace(/\s{2,}/g, ' ').trim();
  if (!n || n.length > 40 || n.includes('@') || /^[^a-z0-9äöü]+$/i.test(n)) return null;
  return n;
}

export function ensureCompany(store, domain, displayName) {
  const base = baseDomain(domain);
  const key = companyKeyFor(base);
  let row = store.get('SELECT * FROM companies WHERE key = ?', key);
  if (row?.status === 'alias') {
    const target = store.get('SELECT * FROM companies WHERE id = ?', Number(row.name.split(':')[1]));
    if (!target) store.run('DELETE FROM companies WHERE key = ?', key);
    row = target;
  }
  if (row) {
    const domains = JSON.parse(row.domains);
    if (!domains.includes(base)) {
      domains.push(base);
      store.run('UPDATE companies SET domains = ? WHERE id = ?', JSON.stringify(domains), row.id);
    }
    return row.id;
  }
  const known = knownCompanyFor(base);
  const name = known?.name || cleanDisplayName(displayName) || prettyNameFromDomain(base);
  const domains = known ? [...new Set([base, ...known.domains])] : [base];
  const r = store.run(
    `INSERT INTO companies(key, name, domains, contact_email, contact_source, webform_url, note)
     VALUES(?, ?, ?, ?, ?, ?, ?)`,
    key, name, JSON.stringify(domains), known?.email || null, known?.email ? 'liste' : null,
    known?.webform || null, known?.note || null,
  );
  return Number(r.lastInsertRowid);
}

/** Speichert die aggregierten Absender eines Scans. */
export function upsertSenders(store, accountId, aggregates, ownAddresses) {
  let added = 0;
  store.tx(() => {
    for (const raw of aggregates.values()) {
      // Mails ohne Datum/Betreff dürfen den Scan nicht abbrechen
      const a = { ...raw, first: raw.first ?? null, last: raw.last ?? null, subject: raw.subject ?? null, name: raw.name ?? null, count: raw.count ?? 1 };
      const domain = baseDomain(a.address);
      if (!domain || ownAddresses.has(a.address)) continue;
      if (/^(mailer-daemon|postmaster)@/i.test(a.address)) continue;
      const companyId = isFreemail(domain) ? null : ensureCompany(store, domain, a.name);
      const existing = store.get('SELECT * FROM senders WHERE account_id = ? AND address = ?', accountId, a.address);
      if (existing) {
        store.run(
          `UPDATE senders SET count = count + ?, display_name = COALESCE(?, display_name),
             first_seen = MIN(COALESCE(first_seen, ?), ?), last_seen = MAX(COALESCE(last_seen, ?), ?),
             newsletter = MAX(newsletter, ?), last_subject = COALESCE(?, last_subject), company_id = COALESCE(company_id, ?)
           WHERE account_id = ? AND address = ?`,
          a.count, a.name || null, a.first, a.first, a.last, a.last, a.newsletter ? 1 : 0,
          a.subject || null, companyId, accountId, a.address,
        );
      } else {
        added++;
        store.run(
          `INSERT INTO senders(account_id, address, company_id, domain, display_name, count, first_seen, last_seen, newsletter, last_subject)
           VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          accountId, a.address, companyId, domain, a.name || null, a.count, a.first, a.last,
          a.newsletter ? 1 : 0, a.subject || null,
        );
      }
    }
  });
  return added;
}

/** Postfach-ID aus Anfrageparametern; null = alle Postfächer. */
export function accountFilter(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Unternehmen mit Kennzahlen. Mit accountId nur Unternehmen, die diesem Postfach geschrieben haben
 * (oder für die dort ein Vorgang läuft, z. B. Datensammler) – Zahlen und Status dann nur für dieses Postfach.
 */
export function listCompanies(store, accountId = null) {
  const acc = accountFilter(accountId);
  const sOn = acc ? `AND s.account_id = ${acc}` : '';
  const s2 = acc ? `AND s2.account_id = ${acc}` : '';
  const k = acc ? `AND k.account_id = ${acc}` : '';
  const i = acc ? `AND i.account_id = ${acc}` : '';
  const rows = store.all(`
    SELECT c.*,
      COALESCE(SUM(s.count), 0) AS mail_count,
      COUNT(s.address) AS sender_count,
      MIN(s.first_seen) AS first_seen,
      MAX(s.last_seen) AS last_seen,
      MAX(s.newsletter) AS newsletter,
      GROUP_CONCAT(DISTINCT s.account_id) AS account_ids,
      (SELECT s2.display_name FROM senders s2 WHERE s2.company_id = c.id AND s2.display_name IS NOT NULL ${s2}
         ORDER BY s2.count DESC LIMIT 1) AS top_display_name,
      (SELECT id FROM cases k WHERE k.company_id = c.id AND k.kind = 'dsgvo' AND k.closed_at IS NULL ${k} ORDER BY k.id DESC LIMIT 1) AS open_case_id,
      (SELECT phase FROM cases k WHERE k.company_id = c.id AND k.kind = 'dsgvo' ${k} ORDER BY k.id DESC LIMIT 1) AS last_phase,
      (SELECT COUNT(*) FROM cases k WHERE k.company_id = c.id AND k.kind = 'dsgvo' AND k.closed_at IS NULL ${k}) AS open_cases,
      EXISTS (SELECT 1 FROM cases k WHERE k.company_id = c.id AND k.erased_at IS NOT NULL ${k}) AS watched,
      (SELECT COUNT(*) FROM violations v JOIN cases k ON k.id = v.case_id
         WHERE v.company_id = c.id AND v.status = 'neu' ${k}) AS violations,
      (SELECT COUNT(*) FROM incidents i WHERE i.company_id = c.id AND i.status = 'bestaetigt' ${i}) AS incident_count,
      (SELECT MAX(COALESCE(i.incident_date, i.notified_at)) FROM incidents i
         WHERE i.company_id = c.id AND i.status = 'bestaetigt' ${i}) AS last_incident_at,
      (SELECT GROUP_CONCAT(l.account_id) FROM company_links l WHERE l.company_id = c.id) AS link_account_ids,
      EXISTS (SELECT 1 FROM company_links l WHERE l.company_id = c.id ${acc ? `AND l.account_id = ${acc}` : ''}) AS manual,
      EXISTS (SELECT 1 FROM company_links l WHERE l.company_id = c.id AND l.source = 'passwortmanager' ${acc ? `AND l.account_id = ${acc}` : ''}) AS has_login
    FROM companies c
    LEFT JOIN senders s ON s.company_id = c.id ${sOn}
    WHERE c.status != 'alias'
    GROUP BY c.id
    ${acc ? `HAVING sender_count > 0 OR EXISTS (SELECT 1 FROM cases k WHERE k.company_id = c.id ${k})
      OR EXISTS (SELECT 1 FROM incidents i WHERE i.company_id = c.id AND i.status = 'bestaetigt' ${i})
      OR EXISTS (SELECT 1 FROM company_links l WHERE l.company_id = c.id AND l.account_id = ${acc})` : ''}
    ORDER BY mail_count DESC, c.name COLLATE NOCASE`);
  const ids = (v) => (v ? String(v).split(',').map(Number) : []);
  return rows.map(({ link_account_ids, ...r }) => ({
    ...parseCompany(r), account_ids: [...new Set([...ids(r.account_ids), ...ids(link_account_ids)])],
  }));
}

/**
 * Unternehmen von Hand ergänzen – z. B. wenn der Scan es nicht erkannt hat.
 * Eingabe: Absender-Adresse oder Website. Absender mit Freemail-Adresse (firma@gmx.de) werden
 * über die vollständige Adresse geführt, damit nicht „GMX“ als Unternehmen entsteht.
 */
export function addCompanyManually(store, { input, name = '', accountId = null }) {
  const raw = String(input || '').trim().toLowerCase().replace(/^mailto:/, '');
  if (!raw) throw new Error('Bitte die E-Mail-Adresse des Absenders oder die Website des Unternehmens angeben.');
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw);
  const host = isEmail ? raw.split('@')[1] : raw.replace(/^https?:\/\//, '').split(/[/?#]/)[0].replace(/^www\./, '');
  const domain = baseDomain(host);
  if (!domain || !domain.includes('.')) throw new Error('Das sieht weder nach einer E-Mail-Adresse noch nach einer Website aus (z. B. info@firma.de oder firma.de).');
  const cleanName = String(name || '').trim().slice(0, 100);

  return store.tx(() => {
    let id;
    if (isFreemail(domain)) {
      if (!isEmail) throw new Error(`${domain} ist ein E-Mail-Anbieter für Privatleute. Bitte die vollständige Absender-Adresse angeben (z. B. firma@${domain}).`);
      const key = `address:${raw}`;
      const row = store.get('SELECT id, name, status FROM companies WHERE key = ?', key);
      // zusammengeführt? → auf das Zielunternehmen auflösen
      if (row?.status === 'alias') row.id = Number(row.name.split(':')[1]);
      id = row?.id ?? Number(store.run(
        `INSERT INTO companies(key, name, domains, contact_email, contact_source) VALUES(?, ?, '[]', ?, 'manuell')`,
        key, cleanName || raw.split('@')[0], raw,
      ).lastInsertRowid);
      // bisher ausgeblendete Mails dieses Absenders zuordnen
      store.run('UPDATE senders SET company_id = ? WHERE address = ? AND company_id IS NULL', id, raw);
    } else {
      id = ensureCompany(store, domain, cleanName);
      if (isEmail) store.run('UPDATE senders SET company_id = ? WHERE address = ? AND company_id IS NULL', id, raw);
    }
    if (cleanName) store.run('UPDATE companies SET name = ? WHERE id = ?', cleanName, id);
    store.run("UPDATE companies SET status = 'aktiv' WHERE id = ? AND status = 'ignoriert'", id);
    if (accountId) store.run('INSERT OR IGNORE INTO company_links(company_id, account_id) VALUES(?, ?)', id, accountId);
    return id;
  });
}

/**
 * Absendersuche zur Diagnose: Wo steckt ein Absender, und warum fehlt er in der Unternehmensliste?
 */
export function searchSenders(store, q, accountId = null) {
  const term = String(q || '').trim().toLowerCase();
  if (term.length < 2) return [];
  const like = `%${term.replace(/[%_]/g, '')}%`;
  return store.all(`
    SELECT s.address, s.display_name, s.count, s.last_seen, s.domain, s.account_id, a.email AS account_email,
      c.id AS company_id, c.name AS company_name, c.status AS company_status
    FROM senders s JOIN accounts a ON a.id = s.account_id LEFT JOIN companies c ON c.id = s.company_id
    WHERE (LOWER(s.address) LIKE ? OR LOWER(COALESCE(s.display_name, '')) LIKE ?) ${accountId ? 'AND s.account_id = ?' : ''}
    ORDER BY s.count DESC LIMIT 15`, like, like, ...(accountId ? [accountId] : [])).map((r) => {
    let reason;
    if (!r.company_id) reason = isFreemail(r.domain) ? 'privat' : 'ohne';
    else if (r.company_status === 'ignoriert') reason = 'ignoriert';
    else if (r.company_status === 'alias') reason = 'alias';
    else reason = 'sichtbar';
    return { ...r, reason, freemail: isFreemail(r.domain) };
  });
}

export function companyDetail(store, id) {
  const c = parseCompany(store.get('SELECT * FROM companies WHERE id = ?', id));
  if (!c) return null;
  c.senders = store.all(
    `SELECT s.*, a.email AS account_email FROM senders s JOIN accounts a ON a.id = s.account_id
     WHERE s.company_id = ? ORDER BY s.count DESC`, id,
  );
  c.cases = store.all("SELECT * FROM cases WHERE company_id = ? AND kind = 'dsgvo' ORDER BY id DESC", id);
  c.violations = store.all("SELECT * FROM violations WHERE company_id = ? AND status != 'ignoriert' ORDER BY date DESC", id);
  c.incidents = store.all(
    `SELECT i.*, a.email AS account_email FROM incidents i LEFT JOIN accounts a ON a.id = i.account_id
     WHERE i.company_id = ? AND i.status = 'bestaetigt' ORDER BY COALESCE(i.incident_date, i.notified_at) DESC`, id,
  ).map((r) => ({ ...r, data_types: JSON.parse(r.data_types || '[]') }));
  return c;
}

/** Fasst zwei Unternehmen zusammen (z. B. amazon.de + amazon-mail.de). */
export function mergeCompanies(store, targetId, sourceIds) {
  store.tx(() => {
    const target = parseCompany(store.get('SELECT * FROM companies WHERE id = ?', targetId));
    if (!target) throw new Error('Zielunternehmen nicht gefunden');
    const domains = new Set(target.domains);
    for (const sid of sourceIds) {
      if (Number(sid) === Number(targetId)) continue;
      const src = parseCompany(store.get('SELECT * FROM companies WHERE id = ?', sid));
      if (!src) continue;
      src.domains.forEach((d) => domains.add(d));
      store.run('UPDATE senders SET company_id = ? WHERE company_id = ?', targetId, sid);
      store.run('UPDATE cases SET company_id = ? WHERE company_id = ?', targetId, sid);
      store.run('UPDATE violations SET company_id = ? WHERE company_id = ?', targetId, sid);
      store.run('UPDATE incidents SET company_id = ? WHERE company_id = ?', targetId, sid);
      store.run('UPDATE OR IGNORE company_links SET company_id = ? WHERE company_id = ?', targetId, sid);
      store.run('DELETE FROM company_links WHERE company_id = ?', sid);
      if (!target.contact_email && src.contact_email) {
        store.run('UPDATE companies SET contact_email = ?, contact_source = ?, contact_url = ? WHERE id = ?',
          src.contact_email, src.contact_source, src.contact_url, targetId);
      }
      // Schlüssel des Quellunternehmens als Alias behalten, damit neue Scans zuordnen
      store.run('DELETE FROM companies WHERE id = ?', sid);
      store.run('INSERT OR IGNORE INTO companies(key, name, domains, status) VALUES(?, ?, ?, ?)',
        src.key, `alias:${targetId}`, '[]', 'alias');
    }
    store.run('UPDATE companies SET domains = ? WHERE id = ?', JSON.stringify([...domains]), targetId);
  });
}

/** Löst Alias-Einträge (nach Zusammenführen) auf die echte Firma auf. */
export function resolveAlias(store, companyId) {
  const row = store.get('SELECT id, name, status FROM companies WHERE id = ?', companyId);
  if (row?.status === 'alias') return Number(row.name.split(':')[1]);
  return companyId;
}

/**
 * Setzt die Datenschutz-Kontaktadresse und aktualisiert offene Entwürfe (Auskunft/Löschung) dieses Unternehmens.
 * Ein evtl. vorhandener Vorschlag wird dabei verworfen.
 */
export function setCompanyContact(store, companyId, email, source = 'manuell', url = null) {
  const value = String(email || '').trim().toLowerCase() || null;
  store.run(
    'UPDATE companies SET contact_email = ?, contact_source = ?, contact_url = ?, contact_suggestion = NULL WHERE id = ?',
    value, value ? source : null, value ? url : null, companyId,
  );
  store.run(
    `UPDATE messages SET to_addr = ? WHERE status IN ('draft','failed') AND kind IN ('access','erasure','claim')
     AND case_id IN (SELECT id FROM cases WHERE company_id = ?)`, value, companyId,
  );
}

/**
 * Lernt aus einer Antwort, über welche Adresse das Unternehmen Datenschutzanfragen bearbeitet.
 * - noch kein Kontakt → Absender wird übernommen (Quelle „antwort“)
 * - datenschutztypische Adresse (privacy@, datenschutz@ …) ersetzt geratene/gelistete/gefundene Kontakte
 * - manuell gepflegte Kontakte werden nie überschrieben, sondern nur als Vorschlag angeboten
 * @returns {'set'|'suggested'|null}
 */
export function learnContactFromReply(store, companyId, address, { strong = false } = {}) {
  const addr = String(address || '').trim().toLowerCase();
  if (!addr.includes('@') || NOREPLY_LOCAL.test(localPart(addr))) return null;
  const c = parseCompany(store.get('SELECT * FROM companies WHERE id = ?', companyId));
  if (!c || c.contact_email === addr) return null;
  const sameOrg = c.domains.map(baseDomain).includes(baseDomain(addr));
  if (!sameOrg && !strong) return null;
  const privacyLike = PRIVACY_ANY.test(localPart(addr));
  if (!c.contact_email || (privacyLike && c.contact_source !== 'manuell')) {
    setCompanyContact(store, companyId, addr, 'antwort');
    return 'set';
  }
  if (c.contact_suggestion === addr) return null;
  store.run('UPDATE companies SET contact_suggestion = ? WHERE id = ?', addr, companyId);
  return 'suggested';
}

/** Legt einen Datensammler (Auskunftei, Adresshändler) als Unternehmen an bzw. findet ihn. */
export function ensureBrokerCompany(store, broker) {
  const key = `broker:${broker.key}`;
  const row = store.get('SELECT id FROM companies WHERE key = ?', key);
  if (row) return row.id;
  const r = store.run(
    `INSERT INTO companies(key, name, domains, contact_email, contact_source, webform_url, note, kind, category)
     VALUES(?, ?, ?, ?, ?, ?, ?, 'broker', ?)`,
    key, broker.name, JSON.stringify(broker.domains), broker.email || null, broker.email ? 'liste' : null,
    broker.webform || null, broker.note || null, broker.category,
  );
  return Number(r.lastInsertRowid);
}
