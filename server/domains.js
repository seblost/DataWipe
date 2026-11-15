import fs from 'node:fs';
import { getDomain } from 'tldts';

const known = JSON.parse(
  fs.readFileSync(new URL('./data/known-companies.json', import.meta.url), 'utf8'),
).companies;

const domainToKnown = new Map();
for (const c of known) for (const d of c.domains) domainToKnown.set(d.toLowerCase(), c);

// Private Freemail-Anbieter: Absender von dort sind meist Privatpersonen, keine Unternehmen.
export const FREEMAIL = new Set([
  'gmx.de', 'gmx.net', 'gmx.at', 'gmx.ch', 'gmx.com', 'web.de', 't-online.de', 'freenet.de',
  'gmail.com', 'googlemail.com', 'outlook.com', 'outlook.de', 'hotmail.com', 'hotmail.de',
  'live.com', 'live.de', 'msn.com', 'yahoo.com', 'yahoo.de', 'ymail.com', 'icloud.com', 'me.com',
  'mac.com', 'aol.com', 'aol.de', 'posteo.de', 'posteo.net', 'mailbox.org', 'proton.me',
  'protonmail.com', 'pm.me', 'arcor.de', 'online.de', 'email.de', 'mail.de', 'vodafonemail.de',
  'tutanota.com', 'tutanota.de', 'tuta.io', 'tuta.com', 'mail.com', 'yandex.com', 'magenta.de',
]);

/** Registrierbare Domain (eTLD+1), z. B. news.mail.zalando.de -> zalando.de */
export function baseDomain(hostOrAddress) {
  if (!hostOrAddress) return null;
  const host = String(hostOrAddress).trim().toLowerCase().split('@').pop().replace(/\.$/, '');
  return getDomain(host, { allowPrivateDomains: false }) || host || null;
}

export function isFreemail(domain) {
  return FREEMAIL.has(String(domain || '').toLowerCase());
}

export function knownCompanyFor(domain) {
  if (!domain) return null;
  const d = domain.toLowerCase();
  return domainToKnown.get(d) || domainToKnown.get(baseDomain(d)) || null;
}

/** Eindeutiger Gruppierungsschlüssel für ein Unternehmen. */
export function companyKeyFor(domain) {
  const k = knownCompanyFor(domain);
  return k ? `known:${k.key}` : `domain:${baseDomain(domain)}`;
}

/** Ermittelt Schreib-Sprache aus der Domain: DE/AT/CH -> deutsch, sonst englisch. */
export function languageFor(domains = [], contactEmail = '') {
  const all = [...domains, baseDomain(contactEmail)].filter(Boolean);
  if (all.some((d) => /\.(de|at|ch|li)$/i.test(d))) return 'de';
  return 'en';
}

export function prettyNameFromDomain(domain) {
  const base = baseDomain(domain) || domain;
  const label = base.split('.')[0];
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export { known as KNOWN_COMPANIES };
