import fs from 'node:fs';
import { ensureBrokerCompany } from './companies.js';

const DATA = JSON.parse(fs.readFileSync(new URL('./data/data-brokers.json', import.meta.url), 'utf8'));
export const BROKER_CATEGORIES = DATA.categories;
export const BROKERS = DATA.brokers;

/** Datensammler mit aktuellem Stand (angelegt? Kontakt? Vorgang?) für die Oberfläche. */
export function listBrokers(store, accountId = null) {
  return BROKERS.map((b) => {
    const c = store.get('SELECT * FROM companies WHERE key = ?', `broker:${b.key}`);
    // Status je Postfach: jedes Postfach fragt als eigene Identität an
    const lastCase = !c ? null : accountId
      ? store.get("SELECT * FROM cases WHERE company_id = ? AND account_id = ? AND kind = 'dsgvo' ORDER BY id DESC LIMIT 1", c.id, accountId)
      : store.get("SELECT * FROM cases WHERE company_id = ? AND kind = 'dsgvo' ORDER BY id DESC LIMIT 1", c.id);
    return {
      ...b,
      companyId: c?.id ?? null,
      contact_email: c?.contact_email ?? null,
      contact_source: c?.contact_source ?? null,
      webform_url: c?.webform_url ?? null,
      status: c?.status ?? null,
      caseId: lastCase?.id ?? null,
      phase: lastCase?.phase ?? null,
      closed_at: lastCase?.closed_at ?? null,
      due_at: lastCase?.due_at ?? null,
    };
  });
}

/** Legt die gewählten Datensammler als Unternehmen an und liefert deren IDs. */
export function ensureBrokers(store, keys) {
  const wanted = new Set(keys);
  return store.tx(() => BROKERS.filter((b) => wanted.has(b.key)).map((b) => ensureBrokerCompany(store, b)));
}
