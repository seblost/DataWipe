// Gemeinsame Regeln zum Einordnen eingehender Mails (Antwort, Abwesenheitsnotiz, Unzustellbar, Werbung)

export const SUBJECT_HINT = /(re:|aw:|wg:|fw:|dsgvo|gdpr|datenschutz|privacy|auskunft|löschung|loeschung|erasure|deletion|access request|data subject|betroffenen|anfrage|request|ticket|case|vorgang|#\d+)/i;
export const AUTO_SUBJECT = /(automatische antwort|auto.?reply|autoreply|abwesenheit|out of office|eingangsbestätigung|empfangsbestätigung|we have received|wir haben ihre|ticket.*(erstellt|created)|request received)/i;
export const BOUNCE_SUBJECT = /(undeliver|unzustellbar|nicht zugestellt|delivery status notification|returned mail|mail delivery failed|failure notice|delivery failure|zustellung fehlgeschlagen)/i;

/** Absender, an die man nicht antworten kann/soll */
export const NOREPLY_LOCAL = /^(no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|notifications?|notify|bounces?|newsletter|news|mailer|automated|system)([._+-]|$)/i;

/** Datenschutz-typische Postfächer */
export const PRIVACY_LOCAL = /^(datenschutz|privacy|dataprotection|data-protection|data\.protection|dpo|dsb|gdpr|dsgvo|datenschutzbeauftragter?|privacyoffice|privacy-office|dataprivacy|data-privacy|legal-privacy)/i;
export const PRIVACY_ANY = /(datenschutz|privacy|dpo|gdpr|dsgvo|dataprotection|data-protection)/i;

export function splitIds(...values) {
  return values.filter(Boolean).join(' ').match(/<[^>]+>/g) || [];
}

export function localPart(address) {
  return String(address || '').split('@')[0].toLowerCase();
}
