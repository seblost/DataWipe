import dns from 'node:dns/promises';
import net from 'node:net';
import { baseDomain } from './domains.js';

/**
 * Kontaktsuche für Datenschutzanfragen.
 * Web-Suche ruft ausschließlich öffentliche Seiten des Unternehmens ab – es werden keine
 * Cookies, keine persönlichen Daten und kein Referrer übertragen.
 */

const PRIVACY_LOCAL = /^(datenschutz|privacy|dataprotection|data-protection|data\.protection|dpo|dsb|gdpr|dsgvo|datenschutzbeauftragter?|privacyoffice|privacy-office|dataprivacy|data-privacy|legal-privacy)/i;
const PRIVACY_ANY = /(datenschutz|privacy|dpo|gdpr|dsgvo|dataprotection|data-protection)/i;
const GENERIC_LOCAL = /^(info|kontakt|contact|service|kundenservice|support|hello|hallo|legal|recht)/i;
const IGNORE_LOCAL = /^(noreply|no-reply|donotreply|do-not-reply|newsletter|news|mailer|bounce|jobs|karriere|career|presse|press|example|sentry)/i;

export function heuristicCandidates(domain, lang = 'de') {
  const d = baseDomain(domain);
  if (!d) return [];
  const order = lang === 'de' ? ['datenschutz', 'privacy'] : ['privacy', 'datenschutz'];
  return order.map((l, i) => ({
    email: `${l}@${d}`, score: 10 - i, source: 'heuristik',
    label: 'Geraten – nicht geprüft', url: null,
  }));
}

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80')
    || v.startsWith('::ffff:') && isPrivateIp(v.replace('::ffff:', ''));
}

async function assertPublicHost(hostname) {
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new Error('Private Adresse blockiert');
    return;
  }
  const addrs = await dns.lookup(hostname, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('Private Adresse blockiert');
}

const MAX_BYTES = 1.5 * 1024 * 1024;

async function fetchPage(url, redirects = 0) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error('Nur http/https');
  await assertPublicHost(u.hostname);
  const res = await fetch(u, {
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; DataWipe/1.0; privacy-contact-lookup)',
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'de,en;q=0.8',
    },
    referrerPolicy: 'no-referrer',
    credentials: 'omit',
  });
  if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
    if (redirects >= 5) throw new Error('Zu viele Weiterleitungen');
    return fetchPage(new URL(res.headers.get('location'), u).toString(), redirects + 1);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') || '';
  if (!/html|text/i.test(type)) throw new Error('Keine HTML-Seite');
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    chunks.push(value);
    if (total > MAX_BYTES) { await reader.cancel(); break; }
  }
  return { url: res.url || u.toString(), html: Buffer.concat(chunks).toString('utf8') };
}

function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&(amp|commat|period|nbsp);/g, (_, n) => ({ amp: '&', commat: '@', period: '.', nbsp: ' ' }[n]));
}

const EMAIL_RE = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}/gi;

/** Extrahiert E-Mail-Adressen inkl. üblicher Verschleierungen ([at], (at), " at "). */
export function extractEmails(html) {
  let text = decodeEntities(html);
  const found = new Set();
  for (const m of text.matchAll(/mailto:([^"'?>\s]+)/gi)) found.add(decodeURIComponent(m[1]).toLowerCase());
  text = text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s*(\[|\(|\{)\s*(at|ät|@)\s*(\]|\)|\})\s*/gi, '@')
    .replace(/\s+(at|ät)\s+/gi, '@')
    .replace(/\s*(\[|\(|\{)\s*(dot|punkt|\.)\s*(\]|\)|\})\s*/gi, '.');
  for (const m of text.matchAll(EMAIL_RE)) found.add(m[0].toLowerCase());
  // Normalisieren: Satzzeichen u. Ä. abschneiden, nur gültige Adressen behalten
  const clean = new Set();
  for (const e of found) {
    const m = e.match(new RegExp(`^${EMAIL_RE.source}`, 'i'));
    if (m) clean.add(m[0].toLowerCase().replace(/[.-]+$/, ''));
  }
  return [...clean].filter((e) => !/\.(png|jpe?g|gif|svg|webp|css|js)$/i.test(e));
}

function findPrivacyLinks(html, baseUrl) {
  const links = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
    const href = m[1];
    const label = m[2].replace(/<[^>]+>/g, ' ');
    if (/datenschutz|privacy|impressum|imprint|legal|dsgvo|gdpr/i.test(href + ' ' + label)) {
      try {
        const u = new URL(href, baseUrl);
        if (/^https?:$/.test(u.protocol)) links.push(u.toString());
      } catch { /* ignorieren */ }
    }
  }
  return [...new Set(links)];
}

function scoreEmail(email, companyDomains, pageUrl) {
  const [local, dom] = email.split('@');
  if (IGNORE_LOCAL.test(local)) return -1;
  let score = 0;
  if (PRIVACY_LOCAL.test(local)) score += 60;
  else if (PRIVACY_ANY.test(local)) score += 45;
  else if (GENERIC_LOCAL.test(local)) score += 15;
  else score += 5;
  if (companyDomains.includes(baseDomain(dom))) score += 20;
  if (/datenschutz|privacy|dsgvo|gdpr/i.test(pageUrl)) score += 15;
  return score;
}

/**
 * Durchsucht Startseite und verlinkte Datenschutz-/Impressumsseiten nach Kontaktadressen.
 * Liefert Kandidaten sortiert nach Wahrscheinlichkeit.
 */
export async function webLookup(domains, { maxPages = 6 } = {}) {
  const companyDomains = [...new Set(domains.map(baseDomain).filter(Boolean))];
  const primary = companyDomains[0];
  if (!primary) return { candidates: [], pages: [], errors: ['Keine Domain'] };
  const pages = [];
  const errors = [];
  const queue = [`https://www.${primary}/`, `https://${primary}/`];
  const seen = new Set();
  const results = new Map();

  let rootLoaded = false;
  while (queue.length && pages.length < maxPages) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    try {
      const page = await fetchPage(url);
      pages.push(page.url);
      if (!rootLoaded) {
        rootLoaded = true;
        queue.length = 0; // zweite Startvariante nicht mehr nötig
        const links = findPrivacyLinks(page.html, page.url)
          .sort((a, b) => Number(/datenschutz|privacy/i.test(b)) - Number(/datenschutz|privacy/i.test(a)));
        queue.push(...links.slice(0, maxPages));
        for (const p of ['/datenschutz', '/privacy', '/impressum', '/privacy-policy']) {
          queue.push(new URL(p, page.url).toString());
        }
      }
      for (const email of extractEmails(page.html)) {
        const s = scoreEmail(email, companyDomains, page.url);
        if (s < 0) continue;
        const prev = results.get(email);
        if (!prev || prev.score < s) {
          results.set(email, { email, score: s, source: 'web', label: `Gefunden auf ${page.url}`, url: page.url });
        }
      }
    } catch (e) {
      errors.push(`${url}: ${e.message}`);
    }
  }
  const candidates = [...results.values()].sort((a, b) => b.score - a.score).slice(0, 8);
  return { candidates, pages, errors: rootLoaded ? [] : errors };
}
