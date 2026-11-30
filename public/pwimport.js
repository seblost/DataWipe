// Liest Exporte von Passwortmanagern komplett im Browser.
// Es werden ausschließlich Name, Website(s) und Benutzername übernommen – Passwörter, Notizen,
// 2FA-Codes und alle übrigen Felder werden nie gelesen und nie an den DataWipe-Server geschickt.

/** Minimaler CSV-Parser (RFC 4180: Anführungszeichen, Kommas und Zeilenumbrüche in Feldern) */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const s = String(text).replace(/^﻿/, '');
  // Trennzeichen raten: Komma (Bitwarden, Chrome, Firefox) oder Semikolon (deutsche Excel-Exporte)
  const firstLine = s.slice(0, s.indexOf('\n') > -1 ? s.indexOf('\n') : s.length);
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

const COLS = {
  url: ['login_uri', 'url', 'website', 'web site', 'login url', 'uri', 'urls', 'webseite', 'adresse'],
  user: ['login_username', 'username', 'user name', 'benutzername', 'login', 'email', 'e-mail', 'user'],
  name: ['name', 'title', 'titel', 'account', 'konto'],
};
const findCol = (header, names) => header.findIndex((h) => names.includes(h.trim().toLowerCase()));

/**
 * @returns {{ entries: {name, hosts, username}[], format: string }}
 */
export function parsePasswordExport(text, filename = '') {
  const trimmed = String(text).trim();
  if (trimmed.startsWith('{') || /\.json$/i.test(filename)) {
    let data;
    try { data = JSON.parse(trimmed); } catch { throw new Error('Die Datei ist kein gültiges JSON.'); }
    if (data.encrypted) {
      throw new Error('Das ist ein verschlüsselter Bitwarden-Export. Bitte als „.json“ oder „.csv“ ohne Verschlüsselung exportieren – die Datei wird nur in deinem Browser gelesen.');
    }
    const items = Array.isArray(data.items) ? data.items : [];
    const entries = items
      .filter((it) => it && (it.type === 1 || it.login)) // nur Logins
      .map((it) => ({
        name: String(it.name || ''),
        hosts: (it.login?.uris || []).map((u) => u?.uri).filter(Boolean),
        username: String(it.login?.username || ''),
      }));
    return { entries, format: 'Bitwarden (JSON)' };
  }
  const rows = parseCsv(trimmed);
  if (rows.length < 2) throw new Error('Die CSV-Datei enthält keine Einträge.');
  const header = rows[0];
  const iUrl = findCol(header, COLS.url);
  const iUser = findCol(header, COLS.user);
  const iName = findCol(header, COLS.name);
  if (iUrl < 0) throw new Error('In der CSV-Datei wurde keine Spalte mit Websites gefunden (z. B. „login_uri“ oder „url“).');
  const entries = rows.slice(1).map((r) => ({
    name: iName >= 0 ? String(r[iName] || '') : '',
    // Bitwarden schreibt mehrere URLs kommagetrennt in ein Feld
    hosts: String(r[iUrl] || '').split(/[\s,]+/).filter(Boolean),
    username: iUser >= 0 ? String(r[iUser] || '') : '',
  }));
  const format = header.map((h) => h.toLowerCase()).includes('login_uri') ? 'Bitwarden (CSV)' : 'CSV';
  return { entries, format };
}
