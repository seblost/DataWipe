/*
 * Postfach aufräumen: Antworten der Unternehmen werden im Postfach in Unterordner verschoben, z. B.
 *   DataWipe/Auskünfte · DataWipe/Löschungen · DataWipe/Automatische Antworten · DataWipe/Unzustellbar
 * Die Mails bleiben vollständig im Postfach erhalten (nur verschoben, nichts gelöscht).
 */

export const SUBFOLDERS = {
  access: 'Auskünfte',
  erasure: 'Löschungen',
  auto: 'Automatische Antworten',
  bounce: 'Unzustellbar',
  claim: 'Schadensersatz',
};

/** Bereinigt den Namen des Hauptordners (keine Trennzeichen, keine Sonderzeichen). */
export function cleanRoot(value) {
  const v = String(value ?? '').replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return v || 'DataWipe';
}

/** Liegt ein Ordner im DataWipe-Hauptordner? Solche Ordner werden beim Scan/Abgleich übersprungen. */
export function isFilingFolder(path, root, delimiter = '/') {
  const r = cleanRoot(root);
  return path === r || path.startsWith(`${r}${delimiter}`);
}

/**
 * Bestimmt den Unterordner einer eingehenden Mail:
 * Unzustellbar > automatische Antwort > Antwort auf Auskunft bzw. Löschung (nach dem letzten
 * eigenen Schreiben vor dieser Mail; Erinnerungen zählen zur jeweiligen Stufe).
 */
export function subfolderFor(store, msg) {
  if (msg.kind === 'bounce') return 'bounce';
  if (msg.auto_reply) return 'auto';
  if (store.get("SELECT 1 FROM cases WHERE id = ? AND kind = 'claim'", msg.case_id)) return 'claim';
  const sent = store.all(
    `SELECT kind FROM messages WHERE case_id = ? AND direction = 'out' AND status IN ('sent','bounced')
     AND date <= ? AND kind != 'reminder' ORDER BY date DESC, id DESC LIMIT 1`,
    msg.case_id, msg.date || new Date().toISOString(),
  )[0];
  return sent && ['erasure', 'violation'].includes(sent.kind) ? 'erasure' : 'access';
}

/** Noch nicht einsortierte eingehende Mails eines Postfachs. */
export function unfiled(store, accountId) {
  return store.all(
    `SELECT m.* FROM messages m JOIN cases k ON k.id = m.case_id
     WHERE k.account_id = ? AND m.direction = 'in' AND m.filed_folder IS NULL`, accountId,
  );
}

/** Demo-Modus: Einsortieren nur simulieren. */
export function fileDemo(store) {
  const root = cleanRoot(store.settings().fileRoot);
  const rows = store.all("SELECT * FROM messages WHERE direction = 'in' AND filed_folder IS NULL");
  for (const m of rows) {
    store.run('UPDATE messages SET filed_folder = ? WHERE id = ?', `${root}/${SUBFOLDERS[subfolderFor(store, m)]}`, m.id);
  }
  return { filed: rows.length, missing: 0 };
}

/**
 * Verschiebt alle noch nicht einsortierten Antworten eines Postfachs.
 * Die Mail wird über ihre Message-ID gesucht (robust, falls UIDs sich geändert haben),
 * ersatzweise über die beim Abgleich gemerkte UID.
 */
export async function fileMessages(client, store, account, ctx = { log() {}, update() {} }) {
  const settings = store.settings();
  const root = cleanRoot(settings.fileRoot);
  const rows = unfiled(store, account.id);
  if (!rows.length) return { filed: 0, missing: 0 };

  const list = await client.list();
  const delimiter = list.find((f) => f.delimiter)?.delimiter || '/';
  const existing = new Set(list.map((f) => f.path));
  const created = new Map();
  const ensure = async (key) => {
    if (created.has(key)) return created.get(key);
    if (!existing.has(root)) { await client.mailboxCreate(root); existing.add(root); }
    const r = await client.mailboxCreate([root, SUBFOLDERS[key]]);
    created.set(key, r.path);
    return r.path;
  };

  // nach Quellordner gruppieren (je Ordner eine Sperre)
  const bySource = new Map();
  for (const m of rows) {
    const src = m.imap_folder || 'INBOX';
    if (!bySource.has(src)) bySource.set(src, []);
    bySource.get(src).push(m);
  }

  let filed = 0;
  let missing = 0;
  for (const [src, msgs] of bySource) {
    if (isFilingFolder(src, root, delimiter)) {
      // liegt bereits in einem DataWipe-Ordner (z. B. vom Nutzer verschoben)
      for (const m of msgs) store.run('UPDATE messages SET filed_folder = ? WHERE id = ?', src.split(delimiter).join('/'), m.id);
      filed += msgs.length;
      continue;
    }
    if (!existing.has(src)) {
      for (const m of msgs) store.run("UPDATE messages SET filed_folder = '' WHERE id = ?", m.id);
      missing += msgs.length;
      continue;
    }
    // Zielordner vor der Sperre anlegen
    const targets = new Map();
    for (const m of msgs) {
      const key = subfolderFor(store, m);
      targets.set(m.id, { key, path: await ensure(key) });
    }
    const lock = await client.getMailboxLock(src);
    try {
      for (const m of msgs) {
        let uid = null;
        if (m.message_id) {
          const hits = await client.search({ header: { 'message-id': m.message_id } }, { uid: true });
          uid = hits && hits.length ? hits[hits.length - 1] : null;
        } else if (m.imap_uid) {
          uid = m.imap_uid;
        }
        if (!uid) {
          // nicht mehr im Ordner (gelöscht oder vom Nutzer verschoben) – nicht erneut versuchen
          store.run("UPDATE messages SET filed_folder = '' WHERE id = ?", m.id);
          missing++;
          continue;
        }
        const { key, path } = targets.get(m.id);
        if (key === 'auto' && settings.fileMarkAutoSeen) {
          await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
        }
        const res = await client.messageMove(String(uid), path, { uid: true });
        const newUid = res && res.uidMap ? res.uidMap.get(uid) ?? null : null;
        store.run('UPDATE messages SET filed_folder = ?, imap_folder = ?, imap_uid = ? WHERE id = ?',
          `${root}/${SUBFOLDERS[key]}`, path, newUid, m.id);
        filed++;
        ctx.log(`Einsortiert: „${m.subject || ''}“ → ${root}/${SUBFOLDERS[key]}`);
      }
    } finally {
      lock.release();
    }
  }
  return { filed, missing };
}
