import net from 'node:net';
import { baseDomain, companyKeyFor, knownCompanyFor, isFreemail, prettyNameFromDomain } from './domains.js';
import { ensureCompany } from './companies.js';

/*
 * Import aus dem Passwortmanager (Bitwarden & Co.): Konten, bei denen du registriert bist, auch wenn die
 * Firma dir nie schreibt. Der Browser liest die Exportdatei selbst und schickt nur Name, Hosts und
 * Benutzername – Passwörter, Notizen und 2FA-Codes erreichen den Server nie.
 */

const MAX_ENTRIES = 5000;

/** Host aus einer URL oder Domain-Angabe; null für Apps, IPs, lokale Adressen u. Ä. */
export function hostOf(value) {
  let v = String(value || '').trim().toLowerCase();
  if (!v) return null;
  if (/^(androidapp|iosapp|chrome|about|file|data|javascript):/.test(v)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(v)) v = `https://${v}`;
  let host;
  try { host = new URL(v).hostname; } catch { return null; }
  host = host.replace(/^www\./, '').replace(/\.$/, '');
  if (!host.includes('.') || net.isIP(host) || /(^|\.)(local|localhost|lan|home|internal|fritz\.box|intranet)$/.test(host)) return null;
  return host;
}

const cleanName = (n) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 80);

/**
 * Vorschau: Einträge nach Unternehmen gruppieren und Vorschläge machen.
 * @param entries [{ name, hosts: [..], username }]
 */
export function previewImport(store, entries, selectedAccountId = null) {
  if (!Array.isArray(entries)) throw new Error('Ungültige Importdaten');
  if (entries.length > MAX_ENTRIES) throw new Error(`Zu viele Einträge (max. ${MAX_ENTRIES})`);
  const accounts = store.all('SELECT id, email FROM accounts ORDER BY id');
  const byEmail = new Map(accounts.map((a) => [a.email.toLowerCase(), a.id]));
  const groups = new Map();
  let skipped = 0;

  for (const e of entries) {
    const hosts = [...new Set((Array.isArray(e.hosts) ? e.hosts : []).map(hostOf).filter(Boolean))];
    if (!hosts.length) { skipped++; continue; }
    const base = baseDomain(hosts[0]);
    if (!base || !base.includes('.')) { skipped++; continue; }
    const key = companyKeyFor(base);
    const g = groups.get(key) || { key, domains: new Set(), names: new Map(), logins: new Set(), entries: 0 };
    hosts.forEach((h) => g.domains.add(baseDomain(h)));
    const n = cleanName(e.name);
    if (n) g.names.set(n, (g.names.get(n) || 0) + 1);
    const login = String(e.username || '').trim().slice(0, 200);
    if (login) g.logins.add(login);
    g.entries++;
    groups.set(key, g);
  }

  const items = [...groups.values()].map((g) => {
    const domains = [...g.domains].filter(Boolean);
    const primary = domains[0];
    const known = knownCompanyFor(primary);
    const name = known?.name || [...g.names.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || prettyNameFromDomain(primary);
    const logins = [...g.logins];
    // Login = eine deiner Postfach-Adressen → dieses Postfach vorschlagen
    const matched = logins.map((l) => byEmail.get(l.toLowerCase())).find(Boolean) || null;
    let existing = store.get('SELECT id, name, status FROM companies WHERE key = ?', g.key);
    if (existing?.status === 'alias') existing = store.get('SELECT id, name, status FROM companies WHERE id = ?', Number(existing.name.split(':')[1]));
    const visibleIn = existing ? store.all(
      `SELECT account_id FROM senders WHERE company_id = ? UNION SELECT account_id FROM company_links WHERE company_id = ?`,
      existing.id, existing.id,
    ).map((r) => r.account_id) : [];
    const accountId = matched || selectedAccountId || accounts[0]?.id || null;
    const provider = isFreemail(primary);
    const alreadyThere = Boolean(existing && accountId && visibleIn.includes(accountId) && existing.status !== 'ignoriert');
    return {
      key: g.key, name, domains, logins, entries: g.entries, provider,
      existingId: existing?.id || null, existingStatus: existing?.status || null, visibleIn,
      accountId, accountMatched: Boolean(matched), alreadyThere,
      // E-Mail-Anbieter (GMX, Google …) nicht vorauswählen: eine Löschung beträfe dein Postfach selbst
      selected: !provider && !alreadyThere,
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'de'));

  return { items, total: entries.length, skipped };
}

/**
 * Übernahme: Unternehmen anlegen bzw. finden und dem gewählten Postfach zuordnen (mit Login-Name).
 * @param items [{ domain, name, accountId, login }]
 */
export function commitImport(store, items) {
  if (!Array.isArray(items) || !items.length) throw new Error('Nichts ausgewählt');
  const accountIds = new Set(store.all('SELECT id FROM accounts').map((a) => a.id));
  let created = 0;
  let linked = 0;
  store.tx(() => {
    for (const it of items.slice(0, MAX_ENTRIES)) {
      const domain = baseDomain(hostOf(it.domain) || '');
      const accountId = Number(it.accountId);
      if (!domain || !accountIds.has(accountId)) continue;
      const before = store.get('SELECT COUNT(*) AS n FROM companies').n;
      const id = ensureCompany(store, domain, cleanName(it.name));
      if (store.get('SELECT COUNT(*) AS n FROM companies').n > before) created++;
      store.run("UPDATE companies SET status = 'aktiv' WHERE id = ? AND status = 'ignoriert'", id);
      const logins = (Array.isArray(it.logins) ? it.logins : [it.login]).map((l) => String(l || '').trim()).filter(Boolean);
      const login = [...new Set(logins)].join('; ').slice(0, 300) || null;
      const r = store.run(
        `INSERT INTO company_links(company_id, account_id, source, login) VALUES(?, ?, 'passwortmanager', ?)
         ON CONFLICT(company_id, account_id) DO UPDATE SET login = COALESCE(excluded.login, company_links.login),
           source = CASE WHEN company_links.source = 'manuell' THEN company_links.source ELSE excluded.source END`,
        id, accountId, login,
      );
      if (r.changes) linked++;
    }
  });
  return { created, linked };
}

/** Benutzernamen, unter denen du bei einem Unternehmen (in diesem Postfach) ein Konto hast */
export function loginsFor(store, companyId, accountId, emails = []) {
  const own = new Set(emails.map((e) => e.toLowerCase()));
  const all = store.all('SELECT login FROM company_links WHERE company_id = ? AND account_id = ? AND login IS NOT NULL', companyId, accountId)
    .flatMap((r) => r.login.split(';').map((l) => l.trim())).filter(Boolean);
  // eigene Postfach-Adresse steht ohnehin im Schreiben; fremde Postfach-Adressen (andere Identität) nie nennen
  const otherMailboxes = new Set(store.all('SELECT email FROM accounts').map((a) => a.email.toLowerCase()));
  return [...new Set(all)].filter((l) => !own.has(l.toLowerCase()) && !otherMailboxes.has(l.toLowerCase()));
}
