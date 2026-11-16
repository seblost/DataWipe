import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';

export function imapClient(account) {
  return new ImapFlow({
    host: account.imap_host,
    port: Number(account.imap_port),
    secure: Boolean(account.imap_secure),
    auth: { user: account.username, pass: account.password },
    logger: false,
    emitLogs: false,
    connectionTimeout: 20000,
    greetingTimeout: 15000,
    socketTimeout: 120000,
  });
}

export async function withImap(account, fn) {
  const client = imapClient(account);
  client.on('error', () => {}); // Fehler werden über die Promises gemeldet
  await client.connect();
  try {
    return await fn(client);
  } finally {
    try { await client.logout(); } catch { client.close(); }
  }
}

const SKIP_USE = new Set(['\\Trash', '\\Drafts', '\\Sent', '\\Junk', '\\All', '\\Flagged']);

/** Ordnerliste mit Vorschlag, welche Ordner standardmäßig gescannt werden. */
export async function listFolders(client) {
  const list = await client.list();
  return list
    .filter((f) => !f.flags?.has?.('\\Noselect'))
    .map((f) => ({
      path: f.path,
      name: f.name,
      delimiter: f.delimiter || '/',
      specialUse: f.specialUse || null,
      defaultScan: !SKIP_USE.has(f.specialUse),
    }));
}

export function findSentFolder(folders) {
  return (
    folders.find((f) => f.specialUse === '\\Sent')?.path
    || folders.find((f) => /^(gesendet|sent|gesendete( elemente| objekte)?|sent items|sent messages)$/i.test(f.name))?.path
    || null
  );
}

function headerValue(headersBuf, name) {
  if (!headersBuf) return '';
  const text = headersBuf.toString('utf8');
  const re = new RegExp(`^${name}:([^\\r\\n]*(?:\\r?\\n[ \\t][^\\r\\n]*)*)`, 'im');
  const m = text.match(re);
  return m ? m[1].replace(/\r?\n[ \t]/g, ' ').trim() : '';
}

/**
 * Liest nur Kopfzeilen (Absender, Datum, Betreff) – keine Inhalte.
 * Inkrementell über UID: es werden nur neue Nachrichten seit dem letzten Scan geholt.
 */
export async function scanFolder(client, folder, state, onMessage) {
  const lock = await client.getMailboxLock(folder, { readOnly: true });
  try {
    const mb = client.mailbox;
    const uidValidity = String(mb.uidValidity);
    let lastUid = state && state.uidvalidity === uidValidity ? Number(state.last_uid) : 0;
    if (!mb.exists) return { uidValidity, lastUid, count: 0 };
    let count = 0;
    let maxUid = lastUid;
    const range = `${lastUid + 1}:*`;
    for await (const msg of client.fetch(range, { uid: true, envelope: true, headers: ['list-unsubscribe'] }, { uid: true })) {
      if (msg.uid <= lastUid) continue;
      maxUid = Math.max(maxUid, msg.uid);
      const from = msg.envelope?.from?.[0];
      if (!from?.address) continue;
      count++;
      onMessage({
        uid: msg.uid,
        messageId: msg.envelope?.messageId || null,
        inReplyTo: msg.envelope?.inReplyTo || null,
        address: from.address.toLowerCase(),
        name: from.name || '',
        date: msg.envelope.date ? new Date(msg.envelope.date).toISOString() : null,
        subject: msg.envelope.subject || '',
        to: (msg.envelope.to || []).map((t) => t.address?.toLowerCase()).filter(Boolean),
        newsletter: Boolean(headerValue(msg.headers, 'list-unsubscribe')),
      });
    }
    return { uidValidity, lastUid: maxUid, count };
  } finally {
    lock.release();
  }
}

/**
 * Sucht in einem Ordner nach Nachrichten seit `since` und liefert Kopfdaten,
 * damit sie Vorgängen zugeordnet werden können.
 */
export async function fetchSince(client, folder, since) {
  const lock = await client.getMailboxLock(folder, { readOnly: true });
  const out = [];
  try {
    if (!client.mailbox.exists) return out;
    const uids = await client.search({ since }, { uid: true });
    if (!uids || !uids.length) return out;
    for await (const msg of client.fetch(uids, {
      uid: true, envelope: true, size: true,
      headers: ['references', 'auto-submitted', 'x-autoreply', 'list-unsubscribe', 'content-type'],
    }, { uid: true })) {
      out.push({
        folder,
        uid: msg.uid,
        size: msg.size,
        messageId: msg.envelope?.messageId || null,
        inReplyTo: msg.envelope?.inReplyTo || null,
        references: headerValue(msg.headers, 'references'),
        autoSubmitted: headerValue(msg.headers, 'auto-submitted') || headerValue(msg.headers, 'x-autoreply'),
        listUnsubscribe: headerValue(msg.headers, 'list-unsubscribe'),
        contentType: headerValue(msg.headers, 'content-type'),
        from: msg.envelope?.from?.[0]?.address?.toLowerCase() || '',
        fromName: msg.envelope?.from?.[0]?.name || '',
        subject: msg.envelope?.subject || '',
        date: msg.envelope?.date ? new Date(msg.envelope.date).toISOString() : null,
      });
    }
    return out;
  } finally {
    lock.release();
  }
}

const MAX_SOURCE = 15 * 1024 * 1024;

/** Lädt eine einzelne Nachricht und extrahiert Text + Anhangsnamen (nur lokal). */
export async function fetchParsed(client, folder, uid, size) {
  if (size && size > MAX_SOURCE) {
    return { text: '[Nachricht zu groß für die Vorschau – bitte im Mailprogramm öffnen]', attachments: [], raw: '' };
  }
  const lock = await client.getMailboxLock(folder, { readOnly: true });
  try {
    const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
    if (!msg?.source) return { text: '', attachments: [], raw: '' };
    const parsed = await simpleParser(msg.source, { skipImageLinks: true, skipTextToHtml: true });
    const text = parsed.text || (parsed.html ? String(parsed.html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') : '');
    return {
      text: text.slice(0, 20000),
      attachments: (parsed.attachments || []).map((a) => a.filename || a.contentType).filter(Boolean),
      raw: msg.source.toString('utf8', 0, Math.min(msg.source.length, 2 * 1024 * 1024)),
    };
  } finally {
    lock.release();
  }
}

export async function appendToSent(account, raw) {
  if (!account.sent_folder) return false;
  return withImap(account, (client) => client.append(account.sent_folder, raw, ['\\Seen'], new Date()));
}
