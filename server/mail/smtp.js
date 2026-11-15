import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';

export function smtpTransport(account) {
  const secure = Boolean(account.smtp_secure);
  return nodemailer.createTransport({
    host: account.smtp_host,
    port: Number(account.smtp_port),
    secure,
    // Zugangsdaten nie unverschlüsselt senden (Ausnahme nur für lokale automatisierte Tests)
    requireTLS: !secure && process.env.DATAWIPE_TEST_NO_TLS !== '1',
    ignoreTLS: process.env.DATAWIPE_TEST_NO_TLS === '1',
    auth: { user: account.username, pass: account.password },
    connectionTimeout: 20000,
    greetingTimeout: 15000,
    socketTimeout: 60000,
    tls: { minVersion: 'TLSv1.2', servername: account.smtp_host },
  });
}

export function newMessageId(fromAddress) {
  const domain = String(fromAddress).split('@')[1] || 'datawipe.local';
  return `<dw-${crypto.randomUUID()}@${domain}>`;
}

/** Baut die Mail einmal als Rohdaten: identisch für Versand und Kopie im Gesendet-Ordner. */
export async function buildRaw({ from, to, subject, text, messageId, inReplyTo, references }) {
  const composer = new MailComposer({
    from, to, subject, text, messageId,
    inReplyTo: inReplyTo || undefined,
    references: references || undefined,
    date: new Date(),
  });
  return composer.compile().build();
}

export async function sendRaw(account, { from, to, raw }) {
  const transport = smtpTransport(account);
  try {
    return await transport.sendMail({ envelope: { from, to: [to] }, raw });
  } finally {
    transport.close();
  }
}

export async function verifySmtp(account) {
  const transport = smtpTransport(account);
  try {
    await transport.verify();
    return true;
  } finally {
    transport.close();
  }
}
