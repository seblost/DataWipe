import { formatDate } from './dates.js';

/**
 * Identifikationsangaben. Normale Unternehmen erhalten nur, was sie ohnehin kennen (Name, E-Mail, ggf. Anschrift).
 * Datensammler (Auskunfteien, Adresshändler) kennen dich nicht per E-Mail – dort sind Geburtsdatum und
 * frühere Anschriften nötig, damit sie dich überhaupt finden.
 */
function identityBlock(lang, profile, emails, extended = false) {
  const L = lang === 'de'
    ? { name: 'Name', mails: emails.length > 1 ? 'E-Mail-Adressen' : 'E-Mail-Adresse', addr: 'Anschrift', birth: 'Geburtsdatum', prev: 'Frühere Anschriften' }
    : { name: 'Name', mails: emails.length > 1 ? 'Email addresses' : 'Email address', addr: 'Postal address', birth: 'Date of birth', prev: 'Previous addresses' };
  const lines = [];
  if (profile.name) lines.push(`${L.name}: ${profile.name}`);
  if (extended && profile.birthdate) lines.push(`${L.birth}: ${formatDate(`${profile.birthdate}T12:00:00`, lang)}`);
  lines.push(`${L.mails}: ${emails.join(', ')}`);
  const addr = [profile.street, [profile.zip, profile.city].filter(Boolean).join(' '), profile.country]
    .filter((s) => s && s.trim()).join(', ');
  if (addr && (profile.street || profile.city)) lines.push(`${L.addr}: ${addr}`);
  const prev = String(profile.previousAddresses || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (extended && prev.length) lines.push(`${L.prev}: ${prev.join('; ')}`);
  return lines.join('\n');
}

// Zusatz für Datensammler im Auskunftsersuchen
const BROKER_EXTRA = {
  auskunftei: {
    de: 'Da Sie als Auskunftei tätig sind, bitte ich insbesondere um Auskunft über alle zu meiner Person gespeicherten bzw. in den letzten zwölf Monaten übermittelten Wahrscheinlichkeitswerte (Scores), die zu ihrer Berechnung genutzten Datenarten sowie die Empfänger, denen Sie Auskünfte über mich erteilt haben (Art. 15 Abs. 1 lit. c und h DSGVO).\n\n',
    en: 'As you operate as a credit reference agency, please include in particular all scores stored about me or transmitted in the last twelve months, the categories of data used to calculate them, and all recipients to whom you have provided information about me (Art. 15(1)(c) and (h) GDPR).\n\n',
  },
  adresshandel: {
    de: 'Da Sie mit Adress- und Marketingdaten handeln, bitte ich insbesondere um Auskunft darüber, von wem Sie meine Daten erhalten haben und an wen Sie sie weitergegeben haben (Art. 15 Abs. 1 lit. c und g DSGVO), einschließlich etwaiger zugeordneter Merkmale oder Zielgruppen-Einstufungen.\n\n',
    en: 'As you trade in address and marketing data, please state in particular from whom you obtained my data and to whom you have disclosed it (Art. 15(1)(c) and (g) GDPR), including any attributes or audience segments assigned to me.\n\n',
  },
};
const brokerExtra = (company, lang) => (company.kind === 'broker' ? BROKER_EXTRA[company.category]?.[lang] || '' : '');

function signature(profile) {
  return profile.name ? `\n${profile.name}` : '';
}

/** Auskunftsersuchen nach Art. 15 DSGVO */
export function accessRequest({ lang = 'de', profile, emails, company }) {
  const ident = identityBlock(lang, profile, emails, company.kind === 'broker');
  const extra = brokerExtra(company, lang);
  if (lang === 'de') {
    return {
      subject: `Auskunftsersuchen nach Art. 15 DSGVO${profile.name ? ` – ${profile.name}` : ''}`,
      body: `Sehr geehrte Damen und Herren,

hiermit mache ich von meinem Recht auf Auskunft gemäß Art. 15 der Datenschutz-Grundverordnung (DSGVO) Gebrauch. Bitte bestätigen Sie mir, ob ${company.name} personenbezogene Daten zu meiner Person verarbeitet. Ist dies der Fall, bitte ich um Auskunft über:

1. die gespeicherten personenbezogenen Daten sowie eine Kopie dieser Daten (Art. 15 Abs. 3 DSGVO),
2. die Zwecke der Verarbeitung,
3. die Kategorien der verarbeiteten personenbezogenen Daten,
4. die Empfänger oder Kategorien von Empfängern, denen die Daten offengelegt wurden oder werden, insbesondere Empfänger in Drittländern,
5. die geplante Speicherdauer oder, falls dies nicht möglich ist, die Kriterien für deren Festlegung,
6. die Herkunft der Daten, soweit sie nicht bei mir erhoben wurden,
7. das Bestehen einer automatisierten Entscheidungsfindung einschließlich Profiling (Art. 22 DSGVO) sowie aussagekräftige Informationen über die involvierte Logik und die angestrebten Auswirkungen,
8. bei einer Übermittlung in ein Drittland die geeigneten Garantien gemäß Art. 46 DSGVO.

${extra}Zu meiner Identifikation:
${ident}

Bitte beantworten Sie mein Ersuchen unverzüglich, spätestens jedoch innerhalb eines Monats nach Eingang (Art. 12 Abs. 3 DSGVO). Die Auskunft ist unentgeltlich zu erteilen. Da ich mein Ersuchen elektronisch stelle, bitte ich um Übermittlung der Informationen in einem gängigen elektronischen Format an diese E-Mail-Adresse (Art. 15 Abs. 3 Satz 3 DSGVO).

Bitte beachten Sie, dass zur Identifikation keine weiteren Daten erforderlich sind, als Ihnen bereits vorliegen.

Mit freundlichen Grüßen${signature(profile)}`,
    };
  }
  return {
    subject: `Subject access request under Art. 15 GDPR${profile.name ? ` – ${profile.name}` : ''}`,
    body: `Dear Sir or Madam,

I hereby exercise my right of access under Article 15 of the General Data Protection Regulation (GDPR). Please confirm whether or not ${company.name} processes personal data concerning me. If so, please provide me with:

1. the personal data you hold about me and a copy of that data (Art. 15(3) GDPR),
2. the purposes of the processing,
3. the categories of personal data concerned,
4. the recipients or categories of recipients to whom the data have been or will be disclosed, in particular recipients in third countries,
5. the envisaged storage period or, if not possible, the criteria used to determine it,
6. the source of the data, where they were not collected from me,
7. the existence of automated decision-making, including profiling (Art. 22 GDPR), and meaningful information about the logic involved and the envisaged consequences,
8. where data are transferred to a third country, the appropriate safeguards pursuant to Art. 46 GDPR.

${extra}For identification:
${ident}

Please respond without undue delay and in any event within one month of receipt of this request (Art. 12(3) GDPR). The information must be provided free of charge. As I am making this request electronically, please provide the information in a commonly used electronic format to this email address (Art. 15(3) GDPR).

Please note that no further data beyond what you already hold should be required to identify me.

Kind regards${signature(profile)}`,
  };
}

/** Löschersuchen nach Art. 17 DSGVO (zweite Stufe) */
export function erasureRequest({ lang = 'de', profile, emails, company, accessSentAt }) {
  const ident = identityBlock(lang, profile, emails, company.kind === 'broker');
  if (lang === 'de') {
    const ref = accessSentAt
      ? `bezugnehmend auf mein Auskunftsersuchen vom ${formatDate(accessSentAt, 'de')} fordere ich Sie hiermit auf,`
      : 'hiermit fordere ich Sie auf,';
    return {
      subject: `Antrag auf Löschung nach Art. 17 DSGVO${profile.name ? ` – ${profile.name}` : ''}`,
      body: `Sehr geehrte Damen und Herren,

${ref} sämtliche bei ${company.name} über mich gespeicherten personenbezogenen Daten gemäß Art. 17 Abs. 1 DSGVO unverzüglich zu löschen.

Ich widerrufe hiermit alle erteilten Einwilligungen mit Wirkung für die Zukunft (Art. 7 Abs. 3 DSGVO) und widerspreche jeder weiteren Verarbeitung meiner Daten, insbesondere zu Zwecken der Direktwerbung und des Profilings (Art. 21 Abs. 2 und 3 DSGVO). Ein bestehendes Kundenkonto bitte ich ebenfalls zu schließen.

Soweit gesetzliche Aufbewahrungspflichten einer Löschung entgegenstehen, bitte ich um Einschränkung der Verarbeitung gemäß Art. 18 DSGVO sowie um Mitteilung, welche Daten auf welcher Rechtsgrundlage und bis wann aufbewahrt werden.

Bitte teilen Sie die Löschung allen Empfängern mit, denen meine Daten offengelegt wurden (Art. 19 DSGVO), und bestätigen Sie mir die Löschung unverzüglich, spätestens innerhalb eines Monats nach Eingang dieses Schreibens (Art. 12 Abs. 3 DSGVO).

Zu meiner Identifikation:
${ident}

Die Aufbewahrung dieses Schreibens und Ihrer Antwort ausschließlich zu Nachweiszwecken bleibt hiervon unberührt.

Mit freundlichen Grüßen${signature(profile)}`,
    };
  }
  const ref = accessSentAt
    ? `with reference to my subject access request of ${formatDate(accessSentAt, 'en')}, I hereby request`
    : 'I hereby request';
  return {
    subject: `Request for erasure under Art. 17 GDPR${profile.name ? ` – ${profile.name}` : ''}`,
    body: `Dear Sir or Madam,

${ref} that ${company.name} erase without undue delay all personal data concerning me, pursuant to Article 17(1) GDPR.

I hereby withdraw any consent I have given, with effect for the future (Art. 7(3) GDPR), and object to any further processing of my data, in particular for direct marketing and profiling (Art. 21(2) and (3) GDPR). Please also close any customer account associated with me.

Where statutory retention obligations prevent erasure, please restrict the processing pursuant to Art. 18 GDPR and inform me which data are retained, on which legal basis and until when.

Please communicate the erasure to every recipient to whom my data have been disclosed (Art. 19 GDPR), and confirm the erasure to me without undue delay and in any event within one month of receipt of this request (Art. 12(3) GDPR).

For identification:
${ident}

Retaining this request and your reply solely as evidence of compliance remains unaffected.

Kind regards${signature(profile)}`,
  };
}

/** Erinnerung / Mahnung mit Nachfrist */
export function reminderRequest({ lang = 'de', profile, original, dueAt, newDueAt }) {
  const isErasure = original.kind === 'erasure';
  const quoted = String(original.body || '').split('\n').map((l) => `> ${l}`).join('\n');
  if (lang === 'de') {
    const what = isErasure ? 'meinen Antrag auf Löschung nach Art. 17 DSGVO' : 'mein Auskunftsersuchen nach Art. 15 DSGVO';
    return {
      subject: `Erinnerung: ${original.subject}`,
      body: `Sehr geehrte Damen und Herren,

am ${formatDate(original.date, 'de')} habe ich Ihnen ${what} übermittelt (siehe unten). Die gesetzliche Frist von einem Monat gemäß Art. 12 Abs. 3 DSGVO ist am ${formatDate(dueAt, 'de')} abgelaufen, ohne dass ich eine vollständige Antwort erhalten habe.

Ich fordere Sie auf, mein Ersuchen bis spätestens ${formatDate(newDueAt, 'de')} vollständig zu beantworten. Andernfalls werde ich Beschwerde bei der zuständigen Datenschutz-Aufsichtsbehörde einlegen (Art. 77 DSGVO) und behalte mir weitere Schritte, einschließlich der Geltendmachung von Schadensersatz nach Art. 82 DSGVO, ausdrücklich vor.

Mit freundlichen Grüßen${signature(profile)}

----- Ursprüngliche Nachricht vom ${formatDate(original.date, 'de')} -----
${quoted}`,
    };
  }
  const what = isErasure ? 'my request for erasure under Art. 17 GDPR' : 'my subject access request under Art. 15 GDPR';
  return {
    subject: `Reminder: ${original.subject}`,
    body: `Dear Sir or Madam,

on ${formatDate(original.date, 'en')} I sent you ${what} (see below). The statutory deadline of one month under Art. 12(3) GDPR expired on ${formatDate(dueAt, 'en')} without a complete response.

I ask you to respond in full by ${formatDate(newDueAt, 'en')} at the latest. Otherwise I will lodge a complaint with the competent data protection supervisory authority (Art. 77 GDPR) and expressly reserve further steps, including claims for compensation under Art. 82 GDPR.

Kind regards${signature(profile)}

----- Original message of ${formatDate(original.date, 'en')} -----
${quoted}`,
  };
}

const fmtViolations = (violations, lang) => violations
  .map((v) => {
    const s = v.subject || (lang === 'de' ? '(ohne Betreff)' : '(no subject)');
    return `- ${formatDate(v.date, lang)}: ${lang === 'de' ? `„${s}“` : `"${s}"`} (${v.from_addr})`;
  })
  .join('\n');

/** Widerspruch, wenn ein Unternehmen nach bestätigter Löschung weiter schreibt (Wächter). */
export function violationNotice({ lang = 'de', profile, emails, company, erasureSentAt, confirmedAt, violations, newDueAt }) {
  const ident = identityBlock(lang, profile, emails, company.kind === 'broker');
  const list = fmtViolations(violations, lang);
  if (lang === 'de') {
    const intro = erasureSentAt
      ? `am ${formatDate(erasureSentAt, 'de')} habe ich die Löschung meiner personenbezogenen Daten nach Art. 17 DSGVO beantragt. Seit dem ${formatDate(confirmedAt, 'de')} liegt mir Ihre Bestätigung der Löschung vor.`
      : `seit dem ${formatDate(confirmedAt, 'de')} liegt mir Ihre Bestätigung vor, dass meine personenbezogenen Daten nach Art. 17 DSGVO gelöscht wurden.`;
    return {
      subject: `Widerspruch: Weitere Zusendungen trotz bestätigter Löschung (Art. 17, 21 DSGVO)${profile.name ? ` – ${profile.name}` : ''}`,
      body: `Sehr geehrte Damen und Herren,

${intro}

Dennoch habe ich seitdem weitere E-Mails von Ihnen erhalten:
${list}

Das zeigt, dass meine Daten weiterhin verarbeitet werden. Ich widerspreche erneut jeder Verarbeitung meiner Daten, insbesondere zu Werbezwecken (Art. 21 Abs. 2 und 3 DSGVO), und fordere Sie auf, bis spätestens ${formatDate(newDueAt, 'de')}

1. meine Daten vollständig zu löschen, einschließlich aller Verteiler und bei Dienstleistern (Art. 17, 19 DSGVO),
2. mir die Löschung zu bestätigen und
3. mitzuteilen, wie es trotz Ihrer Bestätigung zur weiteren Verarbeitung kam.

Andernfalls werde ich Beschwerde bei der zuständigen Datenschutz-Aufsichtsbehörde einlegen (Art. 77 DSGVO) und behalte mir Ansprüche nach Art. 82 DSGVO ausdrücklich vor.

Zu meiner Identifikation:
${ident}

Mit freundlichen Grüßen${signature(profile)}`,
    };
  }
  const intro = erasureSentAt
    ? `on ${formatDate(erasureSentAt, 'en')} I requested the erasure of my personal data under Art. 17 GDPR. Since ${formatDate(confirmedAt, 'en')} I have had your confirmation that the erasure was carried out.`
    : `since ${formatDate(confirmedAt, 'en')} I have had your confirmation that my personal data were erased under Art. 17 GDPR.`;
  return {
    subject: `Objection: Further emails despite confirmed erasure (Art. 17, 21 GDPR)${profile.name ? ` – ${profile.name}` : ''}`,
    body: `Dear Sir or Madam,

${intro}

Nevertheless, I have since received further emails from you:
${list}

This shows that my data are still being processed. I again object to any processing of my data, in particular for marketing purposes (Art. 21(2) and (3) GDPR), and ask you, by ${formatDate(newDueAt, 'en')} at the latest, to

1. erase my data completely, including all mailing lists and data held by processors (Art. 17, 19 GDPR),
2. confirm the erasure to me, and
3. explain how the processing continued despite your confirmation.

Otherwise I will lodge a complaint with the competent supervisory authority (Art. 77 GDPR) and expressly reserve claims under Art. 82 GDPR.

For identification:
${ident}

Kind regards${signature(profile)}`,
  };
}

/** Beschwerde bei der Aufsichtsbehörde (Art. 77 DSGVO) – immer deutsch, Wohnsitzbehörde. */
export function complaintText({ profile, company, caseRow, outgoing, authority, violations = [], overdue = true }) {
  const LABEL = {
    access: 'Auskunftsersuchen (Art. 15 DSGVO)', erasure: 'Löschantrag (Art. 17 DSGVO)',
    reminder: 'Erinnerung mit Nachfrist', violation: 'Widerspruch wegen weiterer Zusendungen nach Löschung',
  };
  const steps = outgoing
    .filter((m) => m.status === 'sent' || m.status === 'bounced')
    .map((m) => `- ${formatDate(m.date, 'de')}: ${LABEL[m.kind] || m.kind} an ${m.to_addr}`)
    .join('\n');
  const addr = [profile.street, [profile.zip, profile.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const parts = [];
  if (violations.length) {
    parts.push(`Der Verantwortliche hat mir die Löschung meiner Daten bestätigt${caseRow.erased_at ? ` (vermerkt am ${formatDate(caseRow.erased_at, 'de')})` : ''}. Dennoch habe ich danach weitere E-Mails erhalten:
${fmtViolations(violations, 'de')}

Dies deutet darauf hin, dass meine Daten entgegen Art. 17 DSGVO und trotz meines Widerspruchs (Art. 21 Abs. 3 DSGVO) weiterhin verarbeitet werden.`);
  }
  if (overdue && caseRow.due_at) {
    parts.push(`Die Frist von einem Monat gemäß Art. 12 Abs. 3 DSGVO${caseRow.reminder_count ? ' sowie die in meinem letzten Schreiben gesetzte Nachfrist' : ''} (zuletzt bis ${formatDate(caseRow.due_at, 'de')}) ist abgelaufen, ohne dass der Verantwortliche mein Ersuchen vollständig beantwortet hat.`);
  }
  return `Beschwerde gemäß Art. 77 DSGVO

Beschwerdeführer/in: ${profile.name || '[Name]'}${addr ? `, ${addr}` : ''}
Verantwortlicher: ${company.name}${company.domains?.length ? ` (${company.domains.join(', ')})` : ''}${company.contact_email ? `, Kontakt: ${company.contact_email}` : ''}
${authority ? `Zuständige Aufsichtsbehörde: ${authority.name}\n` : ''}
Sachverhalt:
Ich habe gegenüber dem oben genannten Verantwortlichen meine Betroffenenrechte geltend gemacht:
${steps || '- [Bitte Daten der Anfragen ergänzen]'}

${parts.join('\n\n') || '[Bitte beschreiben, worin der Verstoß besteht.]'}

Ich bitte Sie, den Sachverhalt zu prüfen und den Verantwortlichen zur Erfüllung meiner Rechte nach der DSGVO anzuhalten. Kopien der Schreiben (Export aus meiner Dokumentation) füge ich bei.

Mit freundlichen Grüßen
${profile.name || ''}`;
}