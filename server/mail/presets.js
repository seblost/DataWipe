// Server-Vorlagen für gängige Anbieter. secure=true: TLS ab Verbindungsbeginn, false: STARTTLS.
export const PRESETS = [
  {
    id: 'gmx', label: 'GMX', domains: ['gmx.de', 'gmx.net', 'gmx.at', 'gmx.ch'],
    imap: { host: 'imap.gmx.net', port: 993, secure: true },
    smtp: { host: 'mail.gmx.net', port: 587, secure: false },
    hint: 'IMAP/POP3 muss in den GMX-Einstellungen unter „POP3 & IMAP Abruf“ aktiviert sein.',
  },
  {
    id: 'webde', label: 'WEB.DE', domains: ['web.de'],
    imap: { host: 'imap.web.de', port: 993, secure: true },
    smtp: { host: 'smtp.web.de', port: 587, secure: false },
    hint: 'IMAP/POP3 muss in den WEB.DE-Einstellungen unter „POP3 & IMAP“ aktiviert sein.',
  },
  {
    id: 'tonline', label: 'T-Online', domains: ['t-online.de', 'magenta.de'],
    imap: { host: 'secureimap.t-online.de', port: 993, secure: true },
    smtp: { host: 'securesmtp.t-online.de', port: 465, secure: true },
    hint: 'Benötigt das separate „E-Mail-Passwort“ aus dem Telekom-Kundencenter, nicht das Login-Passwort.',
  },
  {
    id: 'freenet', label: 'freenet', domains: ['freenet.de'],
    imap: { host: 'mx.freenet.de', port: 993, secure: true },
    smtp: { host: 'mx.freenet.de', port: 587, secure: false },
    hint: 'Externer Abruf muss im freenet-Postfach freigeschaltet sein.',
  },
  {
    id: 'posteo', label: 'Posteo', domains: ['posteo.de', 'posteo.net'],
    imap: { host: 'posteo.de', port: 993, secure: true },
    smtp: { host: 'posteo.de', port: 587, secure: false },
  },
  {
    id: 'mailboxorg', label: 'mailbox.org', domains: ['mailbox.org'],
    imap: { host: 'imap.mailbox.org', port: 993, secure: true },
    smtp: { host: 'smtp.mailbox.org', port: 465, secure: true },
  },
  {
    id: 'ionos', label: 'IONOS', domains: [],
    imap: { host: 'imap.ionos.de', port: 993, secure: true },
    smtp: { host: 'smtp.ionos.de', port: 465, secure: true },
  },
  {
    id: 'custom', label: 'Anderer Anbieter (manuell)', domains: [],
    imap: { host: '', port: 993, secure: true },
    smtp: { host: '', port: 587, secure: false },
  },
];

export function presetForEmail(email) {
  const d = String(email || '').split('@')[1]?.toLowerCase();
  return PRESETS.find((p) => p.domains.includes(d)) || null;
}
