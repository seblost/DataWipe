/**
 * Monatsfrist nach Art. 12 Abs. 3 DSGVO i. V. m. VO (EWG, Euratom) 1182/71:
 * Die Frist endet mit Ablauf des Tages im Folgemonat, der dieselbe Zahl trägt wie der Tag
 * des fristauslösenden Ereignisses. Fehlt dieser Tag, endet sie am letzten Tag des Monats.
 * Ergebnis: Fristende (23:59:59.999 lokale Zeit) als ISO-String.
 */
export function addMonthsDeadline(fromIso, months = 1) {
  const d = new Date(fromIso);
  const day = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1, 23, 59, 59, 999);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return target.toISOString();
}

export function addDaysDeadline(fromIso, days) {
  const d = new Date(fromIso);
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 23, 59, 59, 999);
  return t.toISOString();
}

export function formatDate(iso, lang = 'de') {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', {
    day: '2-digit', month: lang === 'de' ? '2-digit' : 'long', year: 'numeric',
  });
}

export function isPast(iso, now = new Date()) {
  return Boolean(iso) && new Date(iso).getTime() < now.getTime();
}

export const nowIso = () => new Date().toISOString();
