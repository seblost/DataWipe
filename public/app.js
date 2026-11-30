// DataWipe – Oberfläche (ohne externe Abhängigkeiten, alles lokal)
import { parsePasswordExport } from './pwimport.js';

const TOKEN = document.querySelector('meta[name="datawipe-token"]').content;
const main = document.getElementById('main');
const app = { settings: {}, profileComplete: false, companies: null, accounts: null };
const ui = { companyFilter: 'aktiv', companySearch: '', selection: new Set(), caseFilter: 'handlung', caseSelection: new Set() };

// ---------------------------------------------------------------- Postfach-Auswahl
// Jedes Postfach ist eine eigene Identität. „all“ = Zusatzansicht über alle Postfächer.
const ACCOUNT_KEY = 'datawipe.account';
try { ui.account = localStorage.getItem(ACCOUNT_KEY) || null; } catch { ui.account = null; }

/** Gewähltes Postfach als ID, oder null für „Alle Postfächer“. */
function currentAccount() {
  return ui.account && ui.account !== 'all' ? Number(ui.account) : null;
}
/** Query-Parameter für die API, z. B. "?account=2". */
function acctQ(prefix = '?') {
  const id = currentAccount();
  return id ? `${prefix}account=${id}` : '';
}
function accountById(id) {
  return (app.accounts || []).find((a) => a.id === Number(id)) || null;
}
const multiAccount = () => (app.accounts || []).length > 1;

/** Stellt sicher, dass die Auswahl zu den vorhandenen Postfächern passt (Standard: erstes Postfach). */
function normalizeAccountChoice() {
  const list = app.accounts || [];
  let next = ui.account;
  if (!list.length) next = 'all';
  else if (next === 'all') next = list.length > 1 ? 'all' : String(list[0].id);
  else if (!list.some((a) => String(a.id) === String(next))) next = String(list[0].id);
  const changed = next !== ui.account;
  ui.account = next;
  try { localStorage.setItem(ACCOUNT_KEY, next); } catch { /* nur Komfort */ }
  return changed;
}

function selectAccount(value) {
  ui.account = String(value);
  try { localStorage.setItem(ACCOUNT_KEY, ui.account); } catch { /* nur Komfort */ }
  ui.selection.clear();
  ui.caseSelection.clear();
  ui.brokerSelection?.clear();
  render.keepScroll = false;
  render();
}

function drawAccountSwitcher() {
  const box = document.getElementById('account-switcher');
  const list = app.accounts || [];
  box.hidden = !list.length;
  if (!list.length) return box.replaceChildren();
  const sel = h('select', { id: 'account-select', 'aria-label': 'Postfach auswählen', onChange: (e) => selectAccount(e.target.value) },
    list.map((a) => h('option', { value: String(a.id), selected: String(a.id) === ui.account, title: a.label || a.email }, a.email)),
    list.length > 1 ? h('option', { value: 'all', selected: ui.account === 'all' }, 'Alle Postfächer') : null);
  box.replaceChildren(h('label', { for: 'account-select' }, '📬 Postfach'), list.length > 1 ? sel : h('div', { class: 'single-account mono' }, list[0].email));
}

/** Kennzeichnung des aktuellen Bereichs in Seitentiteln */
function scopeChip() {
  if (!multiAccount()) return null;
  const a = accountById(currentAccount());
  return h('span', { class: `scope-chip ${a ? '' : 'all'}`, title: a ? 'Es wird nur dieses Postfach angezeigt' : 'Zusatzansicht über alle Postfächer' }, a ? `📬 ${a.email}` : '📬 Alle Postfächer');
}
/** Kleine Postfach-Kennzeichnung für Zeilen in der Ansicht „Alle Postfächer“ */
function accountTag(idOrEmail) {
  if (!multiAccount() || currentAccount()) return null;
  const email = typeof idOrEmail === 'number' ? accountById(idOrEmail)?.email : idOrEmail;
  return email ? h('span', { class: 'badge acct' }, email) : null;
}

// ---------------------------------------------------------------- Hilfsfunktionen
async function api(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { 'x-datawipe-token': TOKEN, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : await res.text();
  if (!res.ok) {
    const err = new Error(data?.error || `Fehler ${res.status}`);
    err.data = data;
    throw err;
  }
  return data;
}

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (['value', 'checked', 'disabled', 'selected', 'open', 'indeterminate'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(add);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  kids.forEach(add);
  return el;
}

function toast(msg, type = '') {
  const t = h('div', { class: `toast ${type}` }, msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), type === 'bad' ? 7000 : 3800);
}

function modal({ title, body, actions = [], wide = false, onClose }) {
  const close = () => { backdrop.remove(); document.removeEventListener('keydown', esc); onClose?.(); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const foot = actions.length ? h('div', { class: 'modal-foot' }, actions.map((a) => h('button', {
    class: [a.primary && 'primary', a.danger && 'danger solid'].filter(Boolean).join(' '),
    onClick: async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try { await a.onClick?.(close); } catch (err) { toast(err.message, 'bad'); } finally { btn.disabled = false; }
    },
  }, a.label))) : null;
  const box = h('div', { class: `modal ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'modal-head' }, h('h2', {}, title), h('button', { class: 'small', onClick: close, 'aria-label': 'Schließen' }, '✕')),
    h('div', { class: 'modal-body' }, body),
    foot);
  const backdrop = h('div', { class: 'modal-backdrop', onMousedown: (e) => { if (e.target === backdrop) close(); } }, box);
  document.body.append(backdrop);
  document.addEventListener('keydown', esc);
  box.querySelector('input, textarea, select, button.primary')?.focus();
  return { close, box };
}

function confirmDialog(title, message, okLabel = 'OK', { danger = false } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    modal({
      title,
      body: typeof message === 'string' ? h('p', {}, message) : message,
      onClose: () => { if (!answered) resolve(false); },
      actions: [
        { label: 'Abbrechen', onClick: (close) => close() },
        { label: okLabel, primary: !danger, danger, onClick: (close) => { answered = true; resolve(true); close(); } },
      ],
    });
  });
}

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–');
const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '–');
function daysUntil(iso) {
  const d = Math.ceil((new Date(iso).getTime() - Date.now()) / 864e5);
  return d;
}
function deadlineBadge(c) {
  if (!c.due_at || !['access_sent', 'erasure_sent'].includes(c.phase) || c.closed_at) return h('span', { class: 'muted' }, '–');
  const d = daysUntil(c.due_at);
  if (d < 0) return h('span', { class: 'badge bad', title: fmtDate(c.due_at) }, `${-d} T. überfällig`);
  if (d <= 7) return h('span', { class: 'badge warn', title: fmtDate(c.due_at) }, `noch ${d} T.`);
  return h('span', { class: 'badge', title: fmtDate(c.due_at) }, `bis ${fmtDate(c.due_at)}`);
}

// Farbe = Stufe (Auskunft / Antwort da / Löschung / fertig), Form = Zustand (Entwurf / wartet / erledigt)
const PHASE_STYLE = {
  access_draft: 'access draft', access_sent: 'access wait', access_answered: 'answered done',
  erasure_draft: 'erasure draft', erasure_sent: 'erasure wait', erasure_confirmed: 'final done', closed: 'closed',
  claim_draft: 'claim draft', claim_sent: 'claim wait', claim_paid: 'final done', claim_rejected: 'claim closed',
};
const FINAL_PHASES = new Set(['erasure_confirmed', 'claim_paid', 'claim_rejected']);
// Fortschritt im Zwei-Stufen-Ablauf: 0–4 erledigte Schritte
const PHASE_STEP = { access_draft: 0, access_sent: 1, access_answered: 2, erasure_draft: 2, erasure_sent: 3, erasure_confirmed: 4 };
const PHASE_LABEL = {
  access_draft: 'Auskunft: Entwurf', access_sent: 'Auskunft angefragt', access_answered: 'Auskunft erhalten',
  erasure_draft: 'Löschung: Entwurf', erasure_sent: 'Löschung beantragt', erasure_confirmed: 'Löschung bestätigt', closed: 'Geschlossen',
  claim_draft: 'Forderung: Entwurf', claim_sent: 'Forderung gestellt', claim_paid: 'Zahlung erhalten', claim_rejected: 'Forderung abgelehnt',
};
function phaseBadge(phase, closed) {
  if (closed && !FINAL_PHASES.has(phase)) return h('span', { class: 'phase closed' }, 'Geschlossen');
  return h('span', { class: `phase ${PHASE_STYLE[phase] || 'closed'}` }, PHASE_LABEL[phase] || phase);
}
const euro = (n) => `${Number(n || 0).toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} €`;
function phaseTrack(phase, closed) {
  if (String(phase).startsWith('claim')) return null; // Forderungen haben eigene Schritte
  if (closed && phase !== 'erasure_confirmed') return null;
  const step = PHASE_STEP[phase] ?? 0;
  const names = ['Auskunft angefragt', 'Auskunft erhalten', 'Löschung beantragt', 'Löschung bestätigt'];
  return h('div', { class: `phase-track ${(PHASE_STYLE[phase] || '').split(' ')[0]}`, title: `${step} von 4 Schritten: ${names.slice(0, step).join(' → ') || 'noch nichts gesendet'}` },
    names.map((_, i) => h('span', { class: i < step ? 'on' : '' })));
}

const SOURCE_LABEL = { liste: ['Liste – bitte prüfen', 'warn'], web: ['Web-Suche', 'info'], heuristik: ['Geraten', 'warn'], manuell: ['Manuell', 'ok'], antwort: ['Aus Antwort', 'ok'] };
function contactCell(c) {
  const suggestion = c.contact_suggestion
    ? h('div', { class: 'suggest', title: 'Das Unternehmen hat von dieser Adresse geantwortet' }, '💡 Vorschlag: ', h('span', { class: 'mono' }, c.contact_suggestion))
    : null;
  if (c.contact_email) {
    const [lbl, cls] = SOURCE_LABEL[c.contact_source] || ['', ''];
    return h('div', {}, h('div', { class: 'mono' }, c.contact_email), lbl ? h('span', { class: `badge ${cls}` }, lbl) : null, suggestion);
  }
  if (c.webform_url) return h('div', {}, h('span', { class: 'badge info' }, 'Webformular'), suggestion);
  return h('div', {}, h('span', { class: 'badge missing', title: 'Datenschutz-Adresse noch unbekannt – im Unternehmen oder direkt im Entwurf suchen' }, 'Kontakt fehlt'), suggestion);
}

/** Status des Wächters nach bestätigter Löschung */
function watchBadge(k) {
  if (k.violations) return h('span', { class: 'badge bad', title: 'Das Unternehmen schreibt dir trotz bestätigter Löschung' }, `⚠ ${k.violations}× trotz Löschung`);
  if (k.watched) return h('span', { class: 'badge watch', title: 'DataWipe meldet, falls das Unternehmen dir weiter schreibt' }, '🛡 Überwacht');
  return null;
}

const CATEGORY_LABEL = { auskunftei: 'Auskunftei', adresshandel: 'Adresshandel' };
function kindBadge(c) {
  return c.kind === 'broker' ? h('span', { class: 'badge broker' }, `Datensammler · ${CATEGORY_LABEL[c.category] || ''}`) : null;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('In die Zwischenablage kopiert', 'ok'); } catch { toast('Kopieren nicht möglich', 'bad'); }
}

async function downloadFile(apiPath, name) {
  const res = await fetch(`/api${apiPath}`, { headers: { 'x-datawipe-token': TOKEN } });
  if (!res.ok) return toast('Export fehlgeschlagen', 'bad');
  const blob = await res.blob();
  const a = h('a', { href: URL.createObjectURL(blob), download: `${name}-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const downloadCsv = () => downloadFile(`/export.csv${acctQ()}`, 'datawipe-export');
function openReport(ids) {
  window.open(`/report?t=${encodeURIComponent(TOKEN)}${ids ? `&ids=${ids.join(',')}` : acctQ('&')}`, '_blank', 'noopener');
}

/** Startet eine Hintergrundaufgabe und zeigt den Fortschritt an. */
function runJob(title, start, summarize, { after } = {}) {
  return new Promise((resolve) => {
    const bar = h('div');
    const msg = h('p', {}, 'Wird gestartet …');
    const log = h('div', { class: 'log', hidden: true });
    const resultBox = h('div');
    let done = false;
    const m = modal({
      title,
      body: [msg, h('div', { class: 'progress' }, bar), log, resultBox],
      actions: [{ label: 'Schließen', onClick: (close) => close() }],
      onClose: () => { if (done) after?.(); resolve(); },
    });
    const poll = async (jobId) => {
      try {
        const j = await api('GET', `/jobs/${jobId}`);
        bar.style.width = `${Math.round((j.progress || 0) * 100)}%`;
        msg.textContent = j.status === 'running' ? j.message : j.status === 'done' ? 'Fertig.' : 'Fehlgeschlagen.';
        if (j.log?.length) { log.hidden = false; log.textContent = j.log.join('\n'); log.scrollTop = log.scrollHeight; }
        if (j.status === 'running') return setTimeout(() => poll(jobId), 700);
        done = true;
        if (j.status === 'error') resultBox.replaceChildren(h('div', { class: 'notice bad' }, j.error));
        else resultBox.replaceChildren(summarize(j.result, m.close));
      } catch (e) {
        resultBox.replaceChildren(h('div', { class: 'notice bad' }, e.message));
      }
    };
    start().then((r) => poll(r.jobId)).catch((e) => {
      done = true;
      msg.textContent = 'Konnte nicht gestartet werden.';
      const problems = e.data?.problems;
      resultBox.replaceChildren(h('div', { class: 'notice bad' }, e.message,
        problems ? h('ul', {}, problems.map((p) => h('li', {}, `${p.company ? `${p.company}: ` : ''}${p.problem}`))) : null));
    });
  });
}

function syncReplies(after) {
  return runJob('Postfächer auf Antworten prüfen', () => api('POST', '/sync'), (r) => h('div', { class: `notice ${r.errors?.length || r.violations ? 'warn' : 'ok'}` },
    h('p', {}, `${r.matched} neue Antwort(en), ${r.bounces} Unzustellbar-Meldung(en) zugeordnet.`),
    r.learned ? h('p', {}, `💡 ${r.learned} Datenschutz-Kontakt(e) aus Antworten gelernt.`) : null,
    r.violations ? h('p', {}, h('b', {}, `⚠ ${r.violations} Mail(s) von Unternehmen trotz bestätigter Löschung.`), ' Details im jeweiligen Vorgang.') : null,
    r.filed ? h('p', {}, `📁 ${r.filed} Antwort(en) im Postfach einsortiert.`) : null,
    r.note ? h('p', { class: 'small' }, r.note) : null,
    r.errors?.length ? h('ul', {}, r.errors.map((e) => h('li', {}, e))) : null), { after });
}

// ---------------------------------------------------------------- Router
const routes = [
  [/^#?\/?$/, 'dashboard', viewDashboard],
  [/^#\/accounts$/, 'accounts', viewAccounts],
  [/^#\/companies$/, 'companies', viewCompanies],
  [/^#\/brokers$/, 'brokers', viewBrokers],
  [/^#\/incidents$/, 'incidents', viewIncidents],
  [/^#\/incidents\/(\d+)$/, 'incidents', viewClaim],
  [/^#\/cases$/, 'cases', viewCases],
  [/^#\/cases\/(\d+)$/, 'cases', viewCase],
  [/^#\/settings$/, 'settings', viewSettings],
];

let renderSeq = 0;
async function render() {
  const seq = ++renderSeq;
  const hash = location.hash || '#/';
  const route = routes.find(([re]) => re.test(hash)) || routes[0];
  const params = hash.match(route[0])?.slice(1) || [];
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === route[1]));
  // Listen nutzen die volle Breite, Textseiten bleiben gut lesbar schmal
  main.classList.toggle('wide', ['#/companies', '#/cases', '#/incidents'].includes(hash));
  try {
    if (!app.accounts) await refreshGlobal(); // Postfächer kennen, bevor die Ansicht gefiltert lädt
    const node = await route[2](...params);
    if (seq !== renderSeq) return;
    const scroll = window.scrollY;
    main.firstChild?.onUnmount?.();
    main.replaceChildren(node);
    node.onMount?.();
    if (render.keepScroll) window.scrollTo(0, scroll);
    render.keepScroll = false;
  } catch (e) {
    if (seq !== renderSeq) return;
    main.replaceChildren(h('div', { class: 'notice bad' }, `Fehler: ${e.message}`));
  }
  refreshGlobal();
}
const rerender = () => { render.keepScroll = true; return render(); };
window.addEventListener('hashchange', () => { render.keepScroll = false; render(); });

async function refreshGlobal() {
  try {
    let s = await api('GET', `/state${acctQ()}`);
    app.accounts = s.accounts;
    if (normalizeAccountChoice()) s = await api('GET', `/state${acctQ()}`);
    drawAccountSwitcher();
    app.settings = s.settings;
    app.profileComplete = s.profileComplete;
    app.state = s;
    const n = s.counts.overdue + s.counts.unreviewed + s.counts.bounced + s.attention.filter((k) => k.violations).length;
    const b = document.getElementById('badge-cases');
    b.hidden = !n;
    b.textContent = n;
    const bi = document.getElementById('badge-incidents');
    bi.hidden = !s.counts.incidentSuggestions;
    bi.textContent = s.counts.incidentSuggestions;
    bi.title = 'Mögliche Vorfallsmeldungen zum Prüfen';
    document.getElementById('demo-badge').hidden = !s.settings.demo;
  } catch { /* ignorieren */ }
}

function pageHead(title, subtitle, ...actions) {
  return h('div', { class: 'page-head' },
    h('div', {}, h('h1', {}, title), subtitle ? h('p', { class: 'muted' }, subtitle) : null),
    actions.length ? h('div', { class: 'actions' }, actions) : null);
}

// ---------------------------------------------------------------- Übersicht
async function viewDashboard() {
  const s = await api('GET', `/state${acctQ()}`);
  const c = s.counts;
  const onboarding = !c.accounts || !s.profileComplete || !c.companies;
  const stat = (num, lbl, href, cls = '') => h('a', { class: `stat ${cls}`, href }, h('div', { class: 'num' }, num), h('div', { class: 'lbl' }, lbl));

  return h('div', {},
    pageHead(['Übersicht ', scopeChip()], 'Finde heraus, wer deine Daten hat, und lass sie löschen.',
      c.open ? h('button', { onClick: () => syncReplies(rerender) }, '↻ Auf Antworten prüfen') : null),
    onboarding ? h('div', { class: 'card' },
      h('h2', {}, 'So funktioniert DataWipe'),
      h('ol', { class: 'steps' },
        h('li', { class: s.profileComplete ? 'done' : '' }, h('a', { href: '#/settings' }, 'Profil anlegen'), ' – dein Name für die Schreiben (bleibt lokal).'),
        h('li', { class: c.accounts ? 'done' : '' }, h('a', { href: '#/accounts' }, 'Postfach verbinden'), ' – per IMAP/SMTP, z. B. GMX oder WEB.DE.'),
        h('li', { class: c.companies ? 'done' : '' }, 'Postfach scannen – DataWipe liest nur Absender, Datum und Betreff.'),
        h('li', {}, h('a', { href: '#/companies' }, 'Unternehmen auswählen'), ' und Auskunft nach Art. 15 DSGVO anfordern.'),
        h('li', {}, 'Antworten abwarten (Frist: 1 Monat), dann ', h('b', {}, 'Löschung nach Art. 17 DSGVO'), ' beantragen.'),
      )) : null,
    h('div', { class: 'stats' },
      stat(c.companies, 'Unternehmen gefunden', '#/companies'),
      stat(c.drafts, 'Entwürfe zu prüfen', '#/cases', c.drafts ? 'warn' : ''),
      stat(c.open, 'Offene Vorgänge', '#/cases'),
      stat(c.overdue, 'Frist überschritten', '#/cases', c.overdue ? 'bad' : ''),
      stat(c.unreviewed, 'Neue Antworten', '#/cases', c.unreviewed ? 'warn' : ''),
      stat(c.done, 'Löschungen bestätigt', '#/cases', c.done ? 'ok' : ''),
      c.incidents ? stat(c.incidents, 'Datenschutzvorfälle', '#/incidents', 'bad') : null,
      c.claims ? stat(c.claims, 'Offene Forderungen', '#/cases', 'warn') : null,
      c.watched ? stat(c.violations, c.violations ? 'Mails trotz Löschung' : `${c.watched} Löschung(en) überwacht`, '#/cases', c.violations ? 'bad' : 'ok') : null,
    ),
    s.attention.some((k) => k.violations) ? h('div', { class: 'notice bad' },
      h('b', {}, '⚠ Trotz bestätigter Löschung angeschrieben: '),
      s.attention.filter((k) => k.violations).map((k, i) => [i ? ', ' : '', h('a', { href: `#/cases/${k.id}` }, `${k.company_name} (${k.violations}×)`)]),
      ' – du kannst Widerspruch einlegen oder dich direkt bei der Aufsichtsbehörde beschweren.') : null,
    c.incidentSuggestions ? h('div', { class: 'notice warn' },
      h('b', {}, `🔎 ${c.incidentSuggestions} mögliche Meldung(en) über Datenschutzvorfälle gefunden. `),
      'Prüfe, ob ein Unternehmen dir mitgeteilt hat, dass deine Daten betroffen sind. ',
      h('a', { href: '#/incidents' }, 'Jetzt prüfen →')) : null,
    !s.settings.fileReplies && c.unfiled >= 3 ? h('div', { class: 'notice info small' },
      `📁 ${c.unfiled} Antworten von Unternehmen liegen noch in deinem Postfach verteilt. DataWipe kann sie automatisch in eigene Ordner einsortieren. `,
      h('a', { href: '#/settings' }, 'Einrichten →')) : null,
    c.suggestions ? h('div', { class: 'notice info small' }, `💡 Für ${c.suggestions} Unternehmen gibt es einen Kontakt-Vorschlag aus einer Antwort. `,
      h('a', { href: '#/companies', onClick: () => { ui.companyFilter = 'vorschlag'; } }, 'Ansehen →')) : null,
    h('div', { class: 'grid grid-2' },
      h('div', { class: 'card' },
        h('h2', {}, 'Braucht deine Aufmerksamkeit'),
        s.attention.length ? h('ul', { class: 'list' }, s.attention.map((k) => h('li', {},
          h('div', {}, h('a', { href: `#/cases/${k.id}` }, k.company_name), ' ', phaseBadge(k.phase, k.closed_at), ' ', accountTag(k.account_email)),
          h('div', { class: 'row' },
            k.violations ? watchBadge(k) : null,
            k.unreviewed ? h('span', { class: 'badge warn' }, 'Neue Antwort') : null,
            k.bounced ? h('span', { class: 'badge bad' }, 'Unzustellbar') : null,
            k.overdue ? h('span', { class: 'badge bad' }, 'Frist abgelaufen') : null)))) : h('p', { class: 'empty' }, 'Alles erledigt 🎉'),
      ),
      h('div', { class: 'card' },
        h('h2', {}, 'Nächste Fristen'),
        s.upcoming.length ? h('ul', { class: 'list' }, s.upcoming.map((k) => h('li', {},
          h('div', {}, h('a', { href: `#/cases/${k.id}` }, k.company_name), ' ', accountTag(k.account_email), h('div', { class: 'small muted' }, PHASE_LABEL[k.phase])),
          deadlineBadge(k)))) : h('p', { class: 'empty' }, 'Keine laufenden Fristen'),
      ),
    ),
    !c.brokers && c.accounts ? h('a', { class: 'card promo', href: '#/brokers' },
      h('div', { class: 'promo-icon' }, '🗂'),
      h('div', {}, h('h2', {}, 'Auskunfteien & Adresshändler'),
        h('p', { class: 'muted' }, 'SCHUFA, Adresshändler & Co. haben oft Daten über dich, ohne dir je geschrieben zu haben – sie tauchen in deinem Postfach nicht auf. Frage sie direkt an.'),
        h('span', { class: 'btn primary small' }, 'Datensammler ansehen →'))) : null,
    h('p', { class: 'small muted' }, '🔒 Deine Daten liegen ausschließlich lokal: ', h('span', { class: 'mono' }, s.dataFile)),
  );
}

// ---------------------------------------------------------------- Postfächer
async function viewAccounts() {
  const accounts = await api('GET', '/accounts');
  return h('div', {},
    pageHead('Postfächer', 'Verbinde deine E-Mail-Konten per IMAP (lesen) und SMTP (senden).',
      h('button', { class: 'primary', onClick: () => accountForm() }, '+ Postfach hinzufügen')),
    accounts.length ? null : h('div', { class: 'card' }, h('p', { class: 'empty' }, 'Noch kein Postfach verbunden.')),
    accounts.length > 1 ? h('div', { class: 'notice info small' },
      h('b', {}, 'Mehrere Postfächer = mehrere Identitäten. '),
      'Unternehmen, Anfragen und Fristen werden je Postfach getrennt geführt. Schreibt ein Unternehmen an zwei deiner Adressen, bekommt es zwei getrennte Anfragen, die jeweils nur die eigene Adresse nennen. Welches Postfach du gerade siehst, wählst du links oben.') : null,
    accounts.map((a) => h('div', { class: `card ${multiAccount() && currentAccount() === a.id ? 'account-current' : ''}` },
      h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('h2', {}, a.label || a.email, ' ',
          multiAccount() && currentAccount() === a.id ? h('span', { class: 'badge info' }, 'Ausgewählt') : null), h('div', { class: 'mono muted' }, a.email)),
        multiAccount() && currentAccount() !== a.id ? h('button', { onClick: () => { selectAccount(a.id); location.hash = '#/'; } }, 'Anzeigen') : null,
        h('button', { class: 'primary', onClick: () => scanAccount(a) }, a.last_scan_at ? '↻ Neue Mails scannen' : '🔍 Postfach scannen'),
        h('button', { onClick: () => folderDialog(a) }, 'Ordner'),
        h('button', { onClick: () => accountForm(a) }, 'Bearbeiten'),
        h('button', { class: 'danger', onClick: () => deleteAccount(a) }, 'Entfernen')),
      h('hr'),
      h('dl', { class: 'kv small' },
        h('dt', {}, 'IMAP'), h('dd', { class: 'mono' }, `${a.imap_host}:${a.imap_port} (${a.imap_secure ? 'SSL/TLS' : 'STARTTLS'})`),
        h('dt', {}, 'SMTP'), h('dd', { class: 'mono' }, `${a.smtp_host}:${a.smtp_port} (${a.smtp_secure ? 'SSL/TLS' : 'STARTTLS'})`),
        h('dt', {}, 'Gesendet-Ordner'), h('dd', {}, a.sent_folder || h('span', { class: 'muted' }, 'wird beim Scan erkannt')),
        h('dt', {}, 'Gescannte Ordner'), h('dd', {}, a.scan_folders ? a.scan_folders.join(', ') : h('span', { class: 'muted' }, 'Standard (alle außer Papierkorb, Spam, Entwürfe, Gesendet)')),
        h('dt', {}, 'Letzter Scan'), h('dd', {}, fmtDateTime(a.last_scan_at)),
        h('dt', {}, 'Letzter Abgleich'), h('dd', {}, fmtDateTime(a.last_sync_at)),
      ),
      a.last_scan_at ? h('p', { class: 'small muted' }, h('button', { class: 'link', onClick: () => scanAccount(a, true) }, 'Komplett neu scannen'), ' – liest alle Ordner erneut von vorne.') : null,
    )),
    h('div', { class: 'notice info small' },
      h('b', {}, 'Datenschutz: '), 'Zugangsdaten werden nur in der lokalen Datenbank auf diesem Rechner gespeichert (geschützt durch dein Windows-Benutzerkonto). ',
      'DataWipe verbindet sich ausschließlich mit deinem Mailserver. Beim Scan werden nur Kopfzeilen (Absender, Datum, Betreff) gelesen – keine Mail-Inhalte.'),
  );
}

async function scanAccount(a, full = false) {
  if (full && !(await confirmDialog('Komplett neu scannen?', 'Alle Ordner werden erneut von Anfang an gelesen. Das kann bei großen Postfächern einige Minuten dauern.', 'Neu scannen'))) return;
  await runJob(`Scanne ${a.email}`, () => api('POST', `/accounts/${a.id}/scan`, { full }), (r, close) => h('div', { class: 'notice ok' },
    h('p', {}, r.note || `${r.messages} Nachrichten in ${r.folders} Ordner(n) gelesen, ${r.newSenders} neue Absender. Insgesamt ${r.companies} Unternehmen.`),
    r.violations ? h('p', {}, h('b', {}, `⚠ ${r.violations} Mail(s) von Unternehmen trotz bestätigter Löschung gefunden.`)) : null,
    r.incidents ? h('p', {}, h('b', {}, `🔎 ${r.incidents} mögliche Meldung(en) über Datenschutzvorfälle gefunden.`), ' ',
      h('a', { href: '#/incidents', onClick: () => close() }, 'Prüfen →')) : null,
    h('button', { class: 'primary', onClick: () => { close(); location.hash = '#/companies'; } }, 'Unternehmen ansehen →')), { after: rerender });
}

async function deleteAccount(a) {
  if (!(await confirmDialog('Postfach entfernen?', `Zugangsdaten und Scan-Ergebnisse für ${a.email} werden aus DataWipe entfernt. Deine E-Mails beim Anbieter bleiben unberührt.`, 'Entfernen', { danger: true }))) return;
  await api('DELETE', `/accounts/${a.id}`);
  toast('Postfach entfernt');
  rerender();
}

async function accountForm(existing) {
  const { presets } = await api('GET', '/presets');
  const f = {};
  const input = (name, type = 'text', value = '', attrs = {}) => (f[name] = h('input', { type, name, value, ...attrs }));
  const hint = h('div', { class: 'notice small', hidden: true });
  const result = h('div');
  const preset = h('select', { onChange: () => applyPreset(preset.value) },
    presets.map((p) => h('option', { value: p.id }, p.label)));
  const applyPreset = (id) => {
    const p = presets.find((x) => x.id === id);
    if (!p) return;
    preset.value = id;
    if (id !== 'custom') {
      f.imap_host.value = p.imap.host; f.imap_port.value = p.imap.port; f.imap_secure.checked = p.imap.secure;
      f.smtp_host.value = p.smtp.host; f.smtp_port.value = p.smtp.port; f.smtp_secure.checked = p.smtp.secure;
    }
    hint.hidden = !p.hint;
    hint.textContent = p.hint ? `Hinweis: ${p.hint}` : '';
  };
  input('email', 'email', existing?.email || '', {
    placeholder: 'name@gmx.de', autocomplete: 'off',
    onChange: async () => {
      if (!f.username.value || f.username.value === f.username.dataset.auto) { f.username.value = f.email.value; f.username.dataset.auto = f.email.value; }
      if (!f.label.value) f.label.value = f.email.value;
      if (existing) return;
      const r = await api('GET', `/presets?email=${encodeURIComponent(f.email.value)}`);
      if (r.suggestion) applyPreset(r.suggestion);
    },
  });
  input('label', 'text', existing?.label || '', { placeholder: 'z. B. Privat GMX' });
  input('username', 'text', existing?.username || '', { autocomplete: 'off' });
  input('password', 'password', '', { autocomplete: 'new-password', placeholder: existing ? 'unverändert lassen' : '' });
  input('imap_host', 'text', existing?.imap_host || '');
  input('imap_port', 'number', existing?.imap_port || 993);
  f.imap_secure = h('input', { type: 'checkbox', checked: existing ? Boolean(existing.imap_secure) : true });
  input('smtp_host', 'text', existing?.smtp_host || '');
  input('smtp_port', 'number', existing?.smtp_port || 587);
  f.smtp_secure = h('input', { type: 'checkbox', checked: existing ? Boolean(existing.smtp_secure) : false });
  if (!existing) applyPreset('gmx'); else preset.value = 'custom';

  const values = () => ({
    id: existing?.id, email: f.email.value, label: f.label.value, username: f.username.value, password: f.password.value,
    imap_host: f.imap_host.value, imap_port: f.imap_port.value, imap_secure: f.imap_secure.checked,
    smtp_host: f.smtp_host.value, smtp_port: f.smtp_port.value, smtp_secure: f.smtp_secure.checked,
  });
  let sentFolder = existing?.sent_folder || null;
  const field = (lbl, el, hintText) => h('div', { class: 'field' }, h('label', {}, lbl), el, hintText ? h('div', { class: 'hint' }, hintText) : null);

  modal({
    title: existing ? 'Postfach bearbeiten' : 'Postfach hinzufügen',
    wide: true,
    body: [
      h('div', { class: 'grid grid-2' },
        field('E-Mail-Adresse', f.email),
        field('Anbieter', preset),
        field('Benutzername', f.username, 'Meist die E-Mail-Adresse'),
        field('Passwort', f.password, 'Wird nur lokal gespeichert.'),
        field('Bezeichnung', f.label)),
      hint,
      h('details', { open: preset.value === 'custom' },
        h('summary', { class: 'small muted' }, 'Servereinstellungen'),
        h('div', { class: 'grid grid-2' },
          h('div', {}, field('IMAP-Server', f.imap_host), h('div', { class: 'row' }, h('div', { class: 'grow' }, field('Port', f.imap_port)), h('label', { class: 'check' }, f.imap_secure, 'SSL/TLS (sonst STARTTLS)'))),
          h('div', {}, field('SMTP-Server', f.smtp_host), h('div', { class: 'row' }, h('div', { class: 'grow' }, field('Port', f.smtp_port)), h('label', { class: 'check' }, f.smtp_secure, 'SSL/TLS (sonst STARTTLS)'))))),
      result,
    ],
    actions: [
      {
        label: 'Verbindung testen',
        onClick: async () => {
          result.replaceChildren(h('p', { class: 'muted' }, 'Teste Verbindung …'));
          const r = await api('POST', '/accounts/test', values());
          sentFolder = r.sentFolder || sentFolder;
          result.replaceChildren(h('div', { class: `notice ${r.imap && r.smtp ? 'ok' : 'bad'}` },
            h('div', {}, r.imap ? `✓ IMAP: Anmeldung erfolgreich, ${r.folders.length} Ordner gefunden` : `✗ IMAP: ${r.errors.imap}`),
            h('div', {}, r.smtp ? '✓ SMTP: Anmeldung erfolgreich' : `✗ SMTP: ${r.errors.smtp}`)));
        },
      },
      {
        label: 'Speichern', primary: true,
        onClick: async (close) => {
          const body = { ...values(), sent_folder: sentFolder };
          if (existing) await api('PUT', `/accounts/${existing.id}`, body);
          else await api('POST', '/accounts', body);
          toast('Postfach gespeichert', 'ok');
          close();
          rerender();
        },
      },
    ],
  });
}

async function folderDialog(a) {
  const r = await api('GET', `/accounts/${a.id}/folders`);
  if (!r.folders.length) return toast('Keine Ordner gefunden (Demo-Modus oder Verbindung fehlgeschlagen)');
  const boxes = r.folders.map((f) => ({ f, el: h('input', { type: 'checkbox', checked: r.selected.includes(f.path) }) }));
  const sent = h('select', {}, h('option', { value: '' }, '– keiner –'), r.folders.map((f) => h('option', { value: f.path, selected: f.path === r.sentFolder }, f.path)));
  modal({
    title: `Ordner für ${a.email}`,
    body: [
      h('p', { class: 'muted' }, 'Welche Ordner sollen nach Unternehmen durchsucht werden?'),
      h('div', {}, boxes.map(({ f, el }) => h('label', { class: 'check' }, el, f.path, f.specialUse ? h('span', { class: 'badge' }, f.specialUse.replace('\\', '')) : null))),
      h('hr'),
      h('div', { class: 'field' }, h('label', {}, 'Gesendet-Ordner (Kopie der DSGVO-Anfragen)'), sent),
    ],
    actions: [{ label: 'Speichern', primary: true, onClick: async (close) => {
      await api('PUT', `/accounts/${a.id}`, { scan_folders: boxes.filter((b) => b.el.checked).map((b) => b.f.path), sent_folder: sent.value || null });
      toast('Gespeichert', 'ok'); close(); rerender();
    } }],
  });
}

// ---------------------------------------------------------------- Unternehmen
const COMPANY_FILTERS = {
  aktiv: ['Alle aktiven', (c) => c.status === 'aktiv'],
  ohne_vorgang: ['Noch nicht angefragt', (c) => c.status === 'aktiv' && !c.last_phase],
  ohne_kontakt: ['Kontakt fehlt', (c) => c.status === 'aktiv' && !c.contact_email],
  newsletter: ['Newsletter-Absender', (c) => c.status === 'aktiv' && c.newsletter],
  vorschlag: ['Kontakt-Vorschlag aus Antwort', (c) => c.status === 'aktiv' && Boolean(c.contact_suggestion)],
  datensammler: ['Datensammler', (c) => c.kind === 'broker'],
  ueberwacht: ['Löschung überwacht', (c) => Boolean(c.watched)],
  vorfall: ['Mit Datenschutzvorfall', (c) => c.incident_count > 0],
  offen: ['Mit offenem Vorgang', (c) => Boolean(c.open_case_id)],
  ignoriert: ['Ignoriert', (c) => c.status === 'ignoriert'],
  alle: ['Alle', () => true],
};

async function viewCompanies() {
  const companies = await api('GET', `/companies${acctQ()}`);
  app.companies = companies;
  for (const id of [...ui.selection]) if (!companies.some((c) => c.id === id)) ui.selection.delete(id);
  const tbody = h('tbody');
  const headCheck = h('input', { type: 'checkbox', 'aria-label': 'Alle sichtbaren auswählen' });
  const search = h('input', { type: 'search', placeholder: 'Unternehmen oder Domain suchen …', value: ui.companySearch });
  const filter = h('select', {}, Object.entries(COMPANY_FILTERS).map(([k, [lbl]]) => h('option', { value: k, selected: k === ui.companyFilter }, lbl)));
  const resultCount = h('span', { class: 'small muted' });
  const bar = h('div', { class: 'actionbar' }); // immer sichtbar – Buttons werden erst mit Auswahl aktiv
  const tableWrap = h('div', { class: 'table-wrap tall' });
  const rowEls = new Map();
  let rows = [];

  const visible = () => {
    const q = ui.companySearch.toLowerCase();
    return companies.filter(COMPANY_FILTERS[ui.companyFilter][1])
      .filter((c) => !q || c.name.toLowerCase().includes(q) || c.domains.some((d) => d.includes(q)) || (c.top_display_name || '').toLowerCase().includes(q));
  };
  const selected = () => companies.filter((c) => ui.selection.has(c.id));

  const drawBar = () => {
    const sel = selected();
    const n = sel.length;
    const anyIgnored = sel.some((c) => c.status === 'ignoriert');
    bar.replaceChildren(...[
      h('span', { class: `sel-count ${n ? 'on' : ''}` }, n ? `${n} ausgewählt` : 'Für mehrere auf einmal: Haken setzen'),
      h('button', { class: 'primary', disabled: !n, onClick: () => requestAccess(sel) }, '✉ Auskunft anfordern'),
      app.settings.webLookup ? h('button', { disabled: !n, onClick: () => lookupBatch(sel) }, '🔍 Kontakte suchen') : null,
      h('button', { disabled: !n, onClick: () => setStatus(sel, anyIgnored ? 'aktiv' : 'ignoriert') }, anyIgnored ? 'Wieder aktivieren' : 'Ignorieren'),
      h('button', { disabled: n < 2, title: n < 2 ? 'Mindestens zwei Unternehmen auswählen' : '', onClick: () => mergeDialog(sel) }, 'Zusammenführen'),
      n ? h('button', { class: 'link small', onClick: () => { ui.selection.clear(); syncSelection(); } }, 'Auswahl aufheben') : null,
    ].filter(Boolean));
  };

  // Auswahl ändern, ohne die Tabelle neu aufzubauen (sonst springt die Liste nach oben)
  const syncSelection = () => {
    for (const [id, tr] of rowEls) {
      const on = ui.selection.has(id);
      tr.classList.toggle('selected', on);
      tr.firstChild.querySelector('input').checked = on;
    }
    headCheck.checked = rows.length > 0 && rows.every((c) => ui.selection.has(c.id));
    headCheck.indeterminate = !headCheck.checked && rows.some((c) => ui.selection.has(c.id));
    drawBar();
  };
  const toggle = (id, on) => { if (on) ui.selection.add(id); else ui.selection.delete(id); syncSelection(); };

  /** Direkte Aktion je Zeile – ohne Umweg über den Haken */
  const rowAction = (c) => {
    const stop = (e) => e.stopPropagation();
    if (c.open_case_id) return h('a', { class: 'btn small', href: `#/cases/${c.open_case_id}`, onClick: stop }, 'Vorgang öffnen →');
    if (c.status === 'ignoriert') return h('button', { class: 'small', onClick: (e) => { stop(e); setStatus([c], 'aktiv'); } }, 'Wieder anzeigen');
    return h('button', { class: 'small soft', onClick: (e) => { stop(e); requestAccess([c]); } }, '✉ Auskunft anfordern');
  };

  const drawRows = () => {
    rows = visible();
    rowEls.clear();
    resultCount.textContent = rows.length === companies.length ? `${rows.length} Einträge` : `${rows.length} von ${companies.length}`;
    tbody.replaceChildren(...(rows.length ? rows.map((c) => {
      const cb = h('input', { type: 'checkbox', checked: ui.selection.has(c.id), 'aria-label': `${c.name} auswählen`,
        onClick: (e) => { e.stopPropagation(); toggle(c.id, e.target.checked); } });
      const tr = h('tr', { class: `clickable ${ui.selection.has(c.id) ? 'selected' : ''}`, onClick: () => companyDialog(c.id) },
        h('td', { class: 'sel', onClick: (e) => { e.stopPropagation(); if (e.target !== cb) cb.click(); } }, cb),
        h('td', {}, h('div', { class: 'name-line' }, h('b', {}, c.name), c.newsletter ? h('span', { class: 'badge', title: 'Versendet Newsletter' }, 'Newsletter') : null, kindBadge(c), incidentBadge(c),
          c.has_login ? h('span', { class: 'badge login', title: 'Du hast dort ein Konto (aus dem Passwortmanager)' }, '🔑 Konto')
            : c.manual && !c.mail_count ? h('span', { class: 'badge', title: 'Von Hand hinzugefügt' }, '✎ von Hand') : null),
          h('div', { class: 'small muted' }, c.domains.slice(0, 3).join(', ') + (c.domains.length > 3 ? ` +${c.domains.length - 3}` : '')),
          c.account_ids.length && !currentAccount() && multiAccount() ? h('div', { class: 'row acct-row' }, c.account_ids.map((id) => accountTag(id))) : null),
        h('td', { class: 'num' }, c.kind === 'broker' ? h('span', { class: 'muted', title: 'Datensammler schreiben dir meist nicht' }, '–') : c.mail_count),
        h('td', { class: 'small nowrap' }, fmtDate(c.last_seen)),
        h('td', {}, contactCell(c)),
        h('td', {}, c.last_phase ? h('div', { class: 'row' }, phaseBadge(c.last_phase, !c.open_case_id), watchBadge(c),
          c.open_cases > 1 ? h('span', { class: 'badge', title: 'Getrennte Vorgänge je Postfach' }, `${c.open_cases} Vorgänge`) : null)
          : c.status === 'ignoriert' ? h('span', { class: 'badge' }, 'Ignoriert') : h('span', { class: 'muted' }, '–')),
        h('td', { class: 'act' }, rowAction(c)));
      rowEls.set(c.id, tr);
      return tr;
    }) : [h('tr', {}, h('td', { colspan: 7, class: 'empty' }, companies.length ? 'Keine Treffer für diesen Filter.' : 'Noch keine Unternehmen – scanne zuerst ein Postfach.'))]));
    syncSelection();
  };

  headCheck.addEventListener('click', () => {
    if (headCheck.checked) rows.forEach((c) => ui.selection.add(c.id)); else rows.forEach((c) => ui.selection.delete(c.id));
    syncSelection();
  });
  const resetScroll = () => { tableWrap.scrollTop = 0; ui.companyScroll = 0; };
  search.addEventListener('input', () => { ui.companySearch = search.value; drawRows(); resetScroll(); });
  filter.addEventListener('change', () => { ui.companyFilter = filter.value; drawRows(); resetScroll(); });
  // Scrollposition merken – nach Aktionen (Ignorieren, Dialog speichern …) geht es an derselben Stelle weiter
  tableWrap.addEventListener('scroll', () => { ui.companyScroll = tableWrap.scrollTop; });

  tableWrap.append(h('table', { class: 'companies' },
    h('thead', {}, h('tr', {}, h('th', { class: 'sel' }, headCheck), h('th', {}, 'Unternehmen'), h('th', { class: 'num' }, 'Mails'), h('th', {}, 'Zuletzt'),
      h('th', {}, 'Datenschutz-Kontakt'), h('th', {}, 'Status'), h('th', { class: 'act' }, 'Aktion'))),
    tbody));

  const container = h('div', {},
    pageHead(['Unternehmen ', scopeChip()], (() => {
      const n = companies.filter((c) => c.status === 'aktiv' && c.kind !== 'broker').length;
      const a = accountById(currentAccount());
      return a ? `${n} Unternehmen haben an ${a.email} geschrieben – sie kennen also mindestens diese Adresse.`
        : `${n} Unternehmen haben dir geschrieben – sie kennen also mindestens eine deiner Adressen.`;
    })(),
      h('button', { class: 'primary', onClick: () => addCompanyDialog() }, '＋ Unternehmen hinzufügen'),
      h('button', { onClick: () => passwordImportDialog() }, '🔑 Aus Passwortmanager'),
      h('a', { class: 'btn', href: '#/brokers' }, '🗂 Datensammler')),
    h('div', { class: 'toolbar' }, search, filter, resultCount),
    bar,
    tableWrap);
  drawRows();
  // nach dem Einhängen in die Seite (render ruft onMount) die gemerkte Position wiederherstellen
  container.onMount = () => { tableWrap.scrollTop = ui.companyScroll || 0; };
  // vor dem Austausch der Seite die aktuelle Position sichern (Scroll-Events allein reichen nicht immer)
  container.onUnmount = () => { ui.companyScroll = tableWrap.scrollTop; };
  return container;
}

/**
 * Unternehmen von Hand ergänzen. Die Absendersuche zeigt dabei, ob und warum ein Absender
 * bisher fehlt (ignoriert, Privatadresse, noch nicht gescannt).
 */
function addCompanyDialog(prefill = '') {
  const acc = accountById(currentAccount());
  if (!acc && multiAccount()) return toast('Bitte links oben das Postfach wählen, an das das Unternehmen geschrieben hat.', 'bad');
  const input = h('input', { type: 'text', value: prefill, placeholder: 'info@firma.de oder firma.de', autocomplete: 'off' });
  const name = h('input', { type: 'text', placeholder: 'z. B. Firma GmbH (optional)' });
  const results = h('div', { class: 'sender-results' });
  const REASON = {
    sichtbar: ['In der Liste', 'ok'], ignoriert: ['Ausgeblendet (ignoriert)', 'warn'],
    privat: ['Privatadresse – ausgeblendet', 'warn'], ohne: ['Keinem Unternehmen zugeordnet', 'warn'], alias: ['Zusammengeführt', ''],
  };
  let timer = null;
  let closeDialog = () => {};

  const search = async () => {
    const q = input.value.trim().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    if (q.length < 3) return results.replaceChildren();
    const { results: list, lastScanAt } = await api('GET', `/senders/search?q=${encodeURIComponent(q)}${acctQ('&')}`);
    if (!list.length) {
      return results.replaceChildren(h('div', { class: 'notice warn small' },
        h('b', {}, `Kein Absender mit „${q}“ im Scan von ${acc?.email || 'diesem Postfach'}. `), 'Mögliche Gründe:',
        h('ul', {},
          h('li', {}, `Die Mail kam nach dem letzten Scan (${lastScanAt ? fmtDateTime(lastScanAt) : 'noch nie gescannt'}) → `, h('a', { href: '#/accounts', onClick: () => closeDialog() }, 'Postfächer → Neue Mails scannen')),
          h('li', {}, 'Sie liegt in einem Ordner, der nicht gescannt wird, z. B. Spam → unter Postfächer „Ordner“ auswählen.'),
          h('li', {}, 'Sie kam an ein anderes Postfach → links oben wechseln.')),
        'Du kannst das Unternehmen trotzdem direkt hinzufügen.'));
    }
    results.replaceChildren(h('p', { class: 'small muted' }, 'Gefundene Absender:'), ...list.map((r) => {
      const [lbl, cls] = REASON[r.reason] || ['', ''];
      let action = null;
      if (r.reason === 'sichtbar') action = h('button', { class: 'small', onClick: () => { closeDialog(); companyDialog(r.company_id); } }, 'Öffnen');
      if (r.reason === 'ignoriert') action = h('button', { class: 'small primary', onClick: async () => {
        await api('POST', '/companies/status', { ids: [r.company_id], status: 'aktiv' });
        toast(`${r.company_name} wird wieder angezeigt`, 'ok'); closeDialog(); rerender();
      } }, 'Wieder anzeigen');
      if (r.reason === 'privat' || r.reason === 'ohne') action = h('button', { class: 'small primary', onClick: () => {
        input.value = r.address; if (!name.value && r.display_name) name.value = r.display_name;
        toast('Übernommen – mit „Hinzufügen“ speichern');
      } }, 'Übernehmen');
      return h('div', { class: 'cand' },
        h('div', {}, h('div', {}, h('span', { class: 'mono' }, r.address), r.display_name ? h('span', { class: 'muted' }, ` · ${r.display_name}`) : null),
          h('div', { class: 'src' }, `${r.count} Mail(s), zuletzt ${fmtDate(r.last_seen)}`, r.company_name && r.reason !== 'privat' ? ` · Unternehmen: ${r.company_name}` : '', ' ',
            h('span', { class: `badge ${cls}` }, lbl))),
        action);
    }));
  };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 300); });

  const m = modal({
    title: 'Unternehmen hinzufügen',
    wide: true,
    body: [
      h('p', { class: 'small muted' }, 'Fehlt ein Unternehmen, obwohl es dir geschrieben hat? Gib seine Absender-Adresse aus der Mail oder seine Website ein. ',
        multiAccount() ? ['Es wird dem Postfach ', h('b', { class: 'mono' }, acc.email), ' zugeordnet.'] : null),
      h('div', { class: 'grid grid-2' },
        h('div', { class: 'field' }, h('label', {}, 'Absender-Adresse oder Website'), input,
          h('div', { class: 'hint' }, 'Absender mit Privat-Anbietern (z. B. firma@gmx.de) bitte mit vollständiger Adresse.')),
        h('div', { class: 'field' }, h('label', {}, 'Name des Unternehmens'), name)),
      results,
    ],
    actions: [{ label: 'Hinzufügen', primary: true, onClick: async (close) => {
      const c = await api('POST', '/companies', { input: input.value, name: name.value, accountId: currentAccount() });
      toast(`${c.name} hinzugefügt`, 'ok');
      close();
      await rerender();
      companyDialog(c.id);
    } }],
  });
  closeDialog = m.close;
  if (prefill) search();
}

/**
 * Import aus Bitwarden & Co.: Die Exportdatei wird nur im Browser gelesen. An den lokalen
 * DataWipe-Server gehen nur Name, Website und Benutzername – nie Passwörter.
 */
function passwordImportDialog() {
  if (!(app.accounts || []).length) return toast('Bitte zuerst ein Postfach einrichten – jedes Konto wird einem Postfach (Identität) zugeordnet.', 'bad');
  const body = h('div');
  let state = null; // { items, total, skipped, format }

  const STATUS = (it) => {
    if (it.provider) return ['E-Mail-Anbieter', 'warn', 'Dein Postfach-Anbieter – eine Löschung beträfe dein E-Mail-Konto selbst.'];
    if (it.alreadyThere) return ['Schon in der Liste', 'ok', 'Das Unternehmen steht bereits in diesem Postfach. Beim Import wird nur der Benutzername ergänzt.'];
    if (it.existingStatus === 'ignoriert') return ['Ausgeblendet', 'warn', 'Du hattest es ignoriert – der Import holt es zurück.'];
    if (it.existingId) return ['Bekannt (anderes Postfach)', 'info', 'Das Unternehmen ist bekannt, aber noch nicht in diesem Postfach.'];
    return ['Neu', 'info', 'Taucht bisher nicht auf – vermutlich schreibt es dir keine Mails.'];
  };

  const stepFile = () => {
    const file = h('input', { type: 'file', accept: '.json,.csv,application/json,text/csv' });
    const err = h('div');
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      if (!f) return;
      err.replaceChildren(h('p', { class: 'muted' }, 'Lese Datei …'));
      try {
        if (f.size > 30 * 1024 * 1024) throw new Error('Die Datei ist ungewöhnlich groß (> 30 MB).');
        const { entries, format } = parsePasswordExport(await f.text(), f.name);
        file.value = ''; // Dateiinhalt nicht länger festhalten
        if (!entries.length) throw new Error('Keine Login-Einträge gefunden.');
        const r = await api('POST', '/import/preview', { entries, accountId: currentAccount() });
        state = { ...r, format };
        stepPreview();
      } catch (e) {
        err.replaceChildren(h('div', { class: 'notice bad small' }, e.message));
      }
    });
    body.replaceChildren(
      h('p', {}, 'Viele Unternehmen haben deine Daten, schreiben dir aber nie. Dein Passwortmanager kennt sie trotzdem – jedes Konto dort ist ein Unternehmen mit deinen Daten.'),
      h('div', { class: 'grid grid-2' },
        h('div', { class: 'card flat' },
          h('h3', {}, 'So exportierst du aus Bitwarden'),
          h('ol', { class: 'small' },
            h('li', {}, 'Bitwarden-Webtresor oder Desktop-App öffnen'),
            h('li', {}, h('b', {}, 'Werkzeuge → Tresor exportieren'), ' (Desktop: Datei → Tresor exportieren)'),
            h('li', {}, 'Format ', h('b', {}, '.json'), ' oder ', h('b', {}, '.csv'), ' wählen – ', h('b', {}, 'nicht'), ' „verschlüsselt“'),
            h('li', {}, 'Datei hier auswählen')),
          h('p', { class: 'small muted' }, 'Auch CSV-Exporte aus Chrome, Firefox, 1Password oder KeePass funktionieren (Spalten für Website und Benutzername).')),
        h('div', { class: 'card flat privacy' },
          h('h3', {}, '🔒 Was mit der Datei passiert'),
          h('ul', { class: 'small' },
            h('li', {}, 'Sie wird ', h('b', {}, 'nur in diesem Browser'), ' gelesen.'),
            h('li', {}, 'Übernommen werden nur ', h('b', {}, 'Name, Website und Benutzername'), '.'),
            h('li', {}, h('b', {}, 'Passwörter, Notizen und 2FA-Codes'), ' werden nie gelesen, gespeichert oder übertragen.')),
          h('p', { class: 'small warn-text' }, '⚠ Die Exportdatei enthält alle Passwörter im Klartext. Lösche sie nach dem Import (auch aus dem Papierkorb).'))),
      h('div', { class: 'field' }, h('label', {}, 'Exportdatei (.json oder .csv)'), file),
      err);
  };

  const stepPreview = () => {
    const { items, total, skipped, format } = state;
    const search = h('input', { type: 'search', placeholder: 'Filtern …' });
    const tbody = h('tbody');
    const count = h('b');
    const updateCount = () => { count.textContent = `${items.filter((i) => i.selected).length} ausgewählt`; };
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const rows = items.filter((i) => !q || i.name.toLowerCase().includes(q) || i.domains.some((d) => d.includes(q)));
      tbody.replaceChildren(...rows.map((it) => {
        const [lbl, cls, tip] = STATUS(it);
        const cb = h('input', { type: 'checkbox', checked: it.selected, 'aria-label': `${it.name} importieren`, onChange: (e) => { it.selected = e.target.checked; updateCount(); } });
        const acc = multiAccount() ? h('select', { class: 'small-select', onChange: (e) => { it.accountId = Number(e.target.value); } },
          app.accounts.map((a) => h('option', { value: String(a.id), selected: a.id === it.accountId }, a.email))) : null;
        return h('tr', {},
          h('td', { onClick: (e) => { if (e.target !== cb) cb.click(); } }, cb),
          h('td', {}, h('b', {}, it.name), h('div', { class: 'small muted' }, it.domains.slice(0, 3).join(', ') + (it.domains.length > 3 ? ` +${it.domains.length - 3}` : ''))),
          h('td', { class: 'small mono' }, it.logins.slice(0, 2).join(', ') + (it.logins.length > 2 ? ` +${it.logins.length - 2}` : '')),
          h('td', {}, h('span', { class: `badge ${cls}`, title: tip }, lbl)),
          multiAccount() ? h('td', {}, acc, it.accountMatched ? h('div', { class: 'small ok-text' }, '✓ passt zum Login') : null) : null);
      }));
      updateCount();
    };
    search.addEventListener('input', draw);
    const setAll = (fn) => { items.forEach((i) => { i.selected = fn(i); }); draw(); };
    body.replaceChildren(
      h('div', { class: 'notice ok small' }, `${total} Einträge aus ${format} gelesen → ${items.length} Unternehmen erkannt`,
        skipped ? ` · ${skipped} übersprungen (Apps, lokale Adressen, ohne Website)` : '', '. Passwörter wurden nicht übernommen.'),
      h('div', { class: 'toolbar' }, search,
        h('button', { class: 'small', onClick: () => setAll((i) => !i.provider && !i.alreadyThere) }, 'Alle neuen'),
        h('button', { class: 'small', onClick: () => setAll(() => true) }, 'Alle'),
        h('button', { class: 'small', onClick: () => setAll(() => false) }, 'Keine'),
        h('span', { class: 'grow' }), count),
      h('div', { class: 'table-wrap import-table' }, h('table', { class: 'small' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Unternehmen'), h('th', {}, 'Login'), h('th', {}, 'Status'), multiAccount() ? h('th', {}, 'Postfach (Identität)') : null)),
        tbody)),
      multiAccount() ? h('p', { class: 'small muted' }, 'Ist der Login eine deiner Postfach-Adressen, ist dieses Postfach vorgewählt. Sonst das links oben gewählte – prüfe die Zuordnung, denn Anfragen gehen später von diesem Postfach aus.') : null);
    draw();
  };

  stepFile();
  modal({
    title: '🔑 Konten aus dem Passwortmanager übernehmen',
    wide: true,
    body,
    actions: [{ label: 'Importieren', primary: true, onClick: async (close) => {
      if (!state) return toast('Bitte zuerst eine Exportdatei auswählen', 'bad');
      const chosen = state.items.filter((i) => i.selected);
      if (!chosen.length) return toast('Nichts ausgewählt', 'bad');
      const r = await api('POST', '/import/commit', {
        items: chosen.map((i) => ({ domain: i.domains[0], name: i.name, accountId: i.accountId, logins: i.logins })),
      });
      close();
      ui.companyFilter = 'aktiv';
      await rerender();
      modal({
        title: 'Import abgeschlossen',
        body: [h('p', {}, `${r.linked} Unternehmen übernommen, davon ${r.created} neu.`),
          h('p', {}, 'Sie stehen jetzt mit „🔑 Konto“ in der Unternehmensliste – du kannst dort Auskunft oder Löschung anfordern.'),
          h('div', { class: 'notice warn' }, h('b', {}, '⚠ Lösche jetzt die Exportdatei'), ' (und leere den Papierkorb). Sie enthält alle deine Passwörter im Klartext.')],
        actions: [{ label: 'OK', primary: true, onClick: (c) => c() }],
      });
    } }],
  });
}

async function setStatus(sel, status) {
  await api('POST', '/companies/status', { ids: sel.map((c) => c.id), status });
  ui.selection.clear();
  toast(status === 'ignoriert' ? 'Ausgeblendet – unter Filter „Ignoriert“ wieder zu finden' : 'Wieder aktiviert');
  rerender();
}

async function requestAccess(sel) {
  const acc = accountById(currentAccount());
  // Im einzelnen Postfach ist „läuft bereits“ eindeutig; in „Alle Postfächer“ entscheidet der Server je Postfach
  const already = acc ? sel.filter((c) => c.open_case_id) : [];
  const todo = acc ? sel.filter((c) => !c.open_case_id) : sel;
  const noContact = todo.filter((c) => !c.contact_email);
  if (!todo.length) return toast('Für alle ausgewählten Unternehmen läuft bereits ein Vorgang');
  const perMailbox = !acc && multiAccount() ? todo.reduce((s, c) => s + Math.max(1, c.account_ids.length), 0) : todo.length;
  const ok = await confirmDialog('Auskunft nach Art. 15 DSGVO anfordern', h('div', {},
    acc
      ? h('p', {}, `Für ${todo.length} Unternehmen wird ein Auskunftsersuchen als `, h('b', {}, 'Entwurf'), ' angelegt – gesendet von ', h('b', { class: 'mono' }, acc.email), '. Du prüfst jeden Entwurf, bevor etwas versendet wird.')
      : h('p', {}, `Für ${todo.length} Unternehmen werden bis zu ${perMailbox} Auskunftsersuchen als `, h('b', {}, 'Entwurf'),
        ' angelegt: ', h('b', {}, 'je Postfach eine eigene Anfrage'), ', die nur die Adresse dieses Postfachs nennt. Du prüfst jeden Entwurf vor dem Versand.'),
    already.length ? h('p', { class: 'small muted' }, `${already.length} Unternehmen mit laufendem Vorgang werden übersprungen.`) : null,
    noContact.length ? h('div', { class: 'notice warn small' }, `Bei ${noContact.length} Unternehmen fehlt noch die Datenschutz-Adresse (${noContact.slice(0, 5).map((c) => c.name).join(', ')}${noContact.length > 5 ? ' …' : ''}). Du kannst sie im Entwurf ergänzen oder vorher „Kontakte suchen“.`) : null,
    !app.profileComplete ? h('div', { class: 'notice bad small' }, 'Dein Name fehlt noch im Profil – bitte vor dem Versand ergänzen.') : null),
  'Entwürfe anlegen');
  if (!ok) return;
  const r = await api('POST', '/cases', { companyIds: todo.map((c) => c.id), accountId: currentAccount() });
  ui.selection.clear();
  ui.caseFilter = 'entwuerfe';
  toast(`${r.created.length} Entwürfe angelegt${r.skipped.length ? ` · ${r.skipped.length} übersprungen (Vorgang läuft bereits)` : ''}`, 'ok');
  location.hash = '#/cases';
}

function lookupBatch(sel) {
  const list = sel.filter((c) => !c.contact_email);
  if (!list.length) return toast('Alle ausgewählten Unternehmen haben bereits einen Kontakt');
  return runJob(`Kontakte suchen (${list.length})`, () => api('POST', '/companies/lookup-batch', { ids: list.map((c) => c.id) }),
    (r) => h('div', { class: 'notice ok' }, `${r.found} von ${r.total} Adressen gefunden. Unklare Fälle bitte im Unternehmen einzeln prüfen.`),
    { after: rerender });
}

function mergeDialog(sel) {
  let target = sel.slice().sort((a, b) => b.mail_count - a.mail_count)[0].id;
  modal({
    title: 'Unternehmen zusammenführen',
    body: [h('p', { class: 'muted' }, 'Gehören mehrere Einträge zum selben Unternehmen (z. B. verschiedene Domains)? Wähle den Haupteintrag:'),
      sel.map((c) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'target', checked: c.id === target, onChange: () => { target = c.id; } }), `${c.name} (${c.domains.join(', ')})`))],
    actions: [{ label: 'Zusammenführen', primary: true, onClick: async (close) => {
      await api('POST', '/companies/merge', { targetId: target, sourceIds: sel.map((c) => c.id).filter((id) => id !== target) });
      ui.selection.clear(); close(); toast('Zusammengeführt', 'ok'); rerender();
    } }],
  });
}

async function companyDialog(id) {
  const c = await api('GET', `/companies/${id}`);
  const name = h('input', { type: 'text', value: c.name });
  const email = h('input', { type: 'email', value: c.contact_email || '', placeholder: 'datenschutz@…' });
  const webform = h('input', { type: 'text', value: c.webform_url || '', placeholder: 'https://… (optional)' });
  const note = h('input', { type: 'text', value: c.note || '' });
  const candBox = h('div');
  let chosenSource = c.contact_source;
  let chosenUrl = c.contact_url;
  // Nur das gewählte Postfach zeigen – andere Postfächer sind eigene Identitäten
  const acc = currentAccount();
  const openCase = c.cases.find((k) => !k.closed_at && (!acc || k.account_id === acc));
  const senders = acc ? c.senders.filter((s) => s.account_id === acc) : c.senders;
  c.violations = acc ? c.violations.filter((v) => v.account_id === acc) : c.violations;
  const otherMailboxes = acc ? [...new Set(c.senders.filter((s) => s.account_id !== acc).map((s) => s.account_email))] : [];

  const cand = (x) => h('div', { class: 'cand' },
    h('div', {}, h('div', { class: 'mono' }, x.email), h('div', { class: 'src' }, x.label)),
    h('button', { class: 'small', onClick: () => { email.value = x.email; chosenSource = x.source; chosenUrl = x.url; toast('Übernommen – zum Speichern „Speichern“ klicken'); } }, 'Übernehmen'));
  const showCands = (list, extra) => candBox.replaceChildren(...(extra ? [extra] : []), ...list.map(cand));
  showCands(c.heuristics, h('p', { class: 'small muted' }, 'Vorschläge (geraten, nicht geprüft):'));

  // Vorschlag aus einer Antwort des Unternehmens
  const suggestionBox = c.contact_suggestion ? h('div', { class: 'cand suggest-cand' },
    h('div', {}, h('div', { class: 'mono' }, c.contact_suggestion), h('div', { class: 'src' }, '💡 Das Unternehmen hat von dieser Adresse geantwortet')),
    h('div', { class: 'row' },
      h('button', { class: 'small primary', onClick: () => { email.value = c.contact_suggestion; chosenSource = 'antwort'; chosenUrl = null; toast('Übernommen – zum Speichern „Speichern“ klicken'); } }, 'Übernehmen'),
      h('button', { class: 'small', onClick: async (e) => {
        await api('PATCH', `/companies/${id}`, { dismiss_suggestion: true });
        e.currentTarget.closest('.cand').remove();
      } }, 'Verwerfen'))) : null;

  const violationBox = c.violations.length ? h('div', { class: 'notice bad small' },
    h('b', {}, `⚠ ${c.violations.length} Mail(s) trotz bestätigter Löschung`),
    h('ul', { class: 'violations' }, c.violations.slice(0, 6).map((v) => h('li', {}, `${fmtDate(v.date)} · ${v.subject || '(ohne Betreff)'} `, h('span', { class: 'muted' }, v.from_addr))))) : null;

  // Gemeldete Datenschutzvorfälle dieses Unternehmens (im gewählten Postfach)
  const incidents = acc ? c.incidents.filter((i) => i.account_id === acc) : c.incidents;
  const incidentBox = incidents.length ? h('div', { class: 'incident-mini' },
    h('b', {}, `📛 ${incidents.length === 1 ? 'Gemeldeter Datenschutzvorfall' : `${incidents.length} gemeldete Datenschutzvorfälle`}`),
    h('ul', {}, incidents.map((i) => h('li', {},
      h('span', { class: 'mono small' }, fmtDate(i.incident_date || i.notified_at)), ' ', i.title, ' ',
      typeChips(i.data_types, true), accountTag(i.account_email)))),
    h('a', { href: '#/incidents', class: 'small' }, 'Zur Zeitleiste →')) : null;

  const sendersSection = senders.length ? [
    h('h3', {}, acc ? `Absender in ${accountById(acc)?.email || 'diesem Postfach'}` : 'Absender in deinen Postfächern'),
    otherMailboxes.length ? h('p', { class: 'small muted' }, `Schreibt auch an ${otherMailboxes.join(', ')} – dort ist es eine eigene Identität mit eigener Anfrage. Zum Wechseln links oben das Postfach wählen.`) : null,
    h('div', { class: 'table-wrap' }, h('table', { class: 'small' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Absender'), h('th', {}, 'Postfach'), h('th', { class: 'num' }, 'Mails'), h('th', {}, 'Zeitraum'), h('th', {}, 'Letzter Betreff'))),
      h('tbody', {}, senders.map((s) => h('tr', {},
        h('td', {}, h('div', {}, s.display_name || ''), h('div', { class: 'mono muted' }, s.address)),
        h('td', { class: 'mono' }, s.account_email), h('td', { class: 'num' }, s.count),
        h('td', {}, `${fmtDate(s.first_seen)} – ${fmtDate(s.last_seen)}`), h('td', {}, s.last_subject || ''))))))]
    : [h('p', { class: 'small muted' }, c.kind === 'broker'
      ? 'Datensammler schreiben dir in der Regel nicht. Sie erkennen dich über Name, Geburtsdatum und Anschrift – diese Angaben fügt DataWipe nur in Schreiben an Datensammler ein.'
      : 'Keine Absender in deinen Postfächern.')];

  const doLookup = async (btn) => {
    btn.disabled = true;
    candBox.replaceChildren(h('p', { class: 'muted' }, `Durchsuche öffentliche Seiten von ${c.domains[0]} …`));
    try {
      const r = await api('POST', `/companies/${id}/lookup`);
      const head = h('p', { class: 'small muted' }, r.candidates.length ? `Gefunden auf ${r.pages.length} Seite(n):` : `Keine Adresse gefunden${r.errors.length ? ` (${r.errors[0]})` : ''}. Prüfe die Datenschutzerklärung manuell.`);
      showCands([...r.candidates, ...r.heuristics], head);
    } catch (e) { candBox.replaceChildren(h('div', { class: 'notice bad' }, e.message)); }
    btn.disabled = false;
  };

  modal({
    title: c.name,
    wide: true,
    body: [
      kindBadge(c) ? h('p', {}, kindBadge(c)) : null,
      violationBox,
      incidentBox,
      h('div', { class: 'grid grid-2' },
        h('div', {},
          h('div', { class: 'field' }, h('label', {}, 'Name'), name),
          h('div', { class: 'field' }, h('label', {}, 'Datenschutz-Kontakt (E-Mail)'), email,
            h('div', { class: 'hint' }, c.contact_url ? h('span', {}, 'Quelle: ', h('a', { href: c.contact_url, target: '_blank', rel: 'noopener noreferrer' }, c.contact_url)) : 'Die Adresse findest du meist in der Datenschutzerklärung oder im Impressum.')),
          h('div', { class: 'field' }, h('label', {}, 'Webformular (falls das Unternehmen eines verlangt)'), webform),
          h('div', { class: 'field' }, h('label', {}, 'Notiz'), note),
          h('dl', { class: 'kv small' },
            h('dt', {}, 'Domains'), h('dd', {}, c.domains.join(', ')),
            h('dt', {}, 'Sprache'), h('dd', {}, c.language === 'de' ? 'Deutsch' : 'Englisch'))),
        h('div', {},
          h('div', { class: 'row' }, h('h3', { class: 'grow' }, 'Kontakt ermitteln'),
            app.settings.webLookup ? h('button', { class: 'small', onClick: (e) => doLookup(e.currentTarget) }, '🔍 Web-Suche') : h('span', { class: 'small muted' }, 'Web-Suche deaktiviert')),
          app.settings.webLookup ? h('p', { class: 'small muted' }, `Ruft nur öffentliche Seiten von ${c.domains[0] || 'der Domain'} ab – ohne persönliche Daten.`) : null,
          suggestionBox,
          candBox)),
      h('hr'),
      sendersSection,
    ],
    actions: [
      { label: c.status === 'ignoriert' ? 'Wieder aktivieren' : 'Ignorieren', onClick: async (close) => {
        await api('PATCH', `/companies/${id}`, { status: c.status === 'ignoriert' ? 'aktiv' : 'ignoriert' }); close(); rerender();
      } },
      { label: '📛 Vorfall erfassen', onClick: (close) => { close(); incidentForm(null, { companyId: id, companyName: c.name }); } },
      openCase
        ? { label: 'Vorgang öffnen', onClick: (close) => { close(); location.hash = `#/cases/${openCase.id}`; } }
        : { label: 'Auskunft anfordern', onClick: async (close) => {
          await save(); close();
          const r = await api('POST', '/cases', { companyIds: [id], accountId: acc });
          if (r.created.length === 1) location.hash = `#/cases/${r.created[0]}`;
          else if (r.created.length > 1) { ui.caseFilter = 'entwuerfe'; toast(`${r.created.length} Entwürfe angelegt – je Postfach einer`, 'ok'); location.hash = '#/cases'; }
          else toast(r.skipped[0]?.reason || 'Nicht möglich', 'bad');
        } },
      { label: 'Speichern', primary: true, onClick: async (close) => { await save(); toast('Gespeichert', 'ok'); close(); rerender(); } },
    ],
  });

  async function save() {
    const changedEmail = email.value.trim().toLowerCase() !== (c.contact_email || '');
    await api('PATCH', `/companies/${id}`, {
      name: name.value, note: note.value, webform_url: webform.value.trim() || null,
      ...(changedEmail ? { contact_email: email.value, contact_source: chosenSource && chosenSource !== c.contact_source ? chosenSource : 'manuell', contact_url: chosenUrl } : {}),
    });
  }
}

// ---------------------------------------------------------------- Datenschutzvorfälle
const TYPE_META = {
  email: ['✉', 'E-Mail-Adresse'], password: ['🔑', 'Passwort'], name: ['👤', 'Name'], address: ['🏠', 'Anschrift'],
  phone: ['📞', 'Telefonnummer'], birthdate: ['🎂', 'Geburtsdatum'], payment: ['💳', 'Zahlungsdaten'],
  bank: ['🏦', 'Bankverbindung'], id_document: ['🪪', 'Ausweisdaten'], health: ['🩺', 'Gesundheitsdaten'], other: ['•', 'Sonstiges'],
};
// besonders heikle Datenarten hervorheben
const SENSITIVE = new Set(['password', 'payment', 'bank', 'id_document', 'health']);

function typeChips(types = [], small = false) {
  if (!types.length) return small ? null : h('span', { class: 'muted small' }, 'Betroffene Daten unbekannt');
  return h('span', { class: `type-chips ${small ? 'small' : ''}` }, types.map((t) => h('span', {
    class: `type-chip ${SENSITIVE.has(t) ? 'sensitive' : ''}`, title: TYPE_META[t]?.[1] || t,
  }, `${TYPE_META[t]?.[0] || '•'} ${TYPE_META[t]?.[1] || t}`)));
}

function incidentBadge(c) {
  if (!c.incident_count) return null;
  return h('span', { class: 'badge incident', title: `Zuletzt gemeldet: ${fmtDate(c.last_incident_at)}` },
    `📛 ${c.incident_count > 1 ? `${c.incident_count} Vorfälle` : 'Datenschutzvorfall'}`);
}

/** Formular zum Erfassen, Bearbeiten oder Bestätigen eines Vorfalls */
async function incidentForm(existing, { companyId = null, companyName = '', confirm = false } = {}) {
  const acc = accountById(currentAccount());
  if (!existing && !acc && multiAccount()) return toast('Bitte links oben ein Postfach wählen – der Vorfall gehört zu dieser Identität.', 'bad');
  const companies = (await api('GET', `/companies${acctQ()}`)).filter((c) => c.status !== 'alias')
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const preset = existing?.company_id ?? companyId;
  const companySel = h('select', {},
    h('option', { value: '' }, '– Unternehmen wählen –'),
    companies.map((c) => h('option', { value: String(c.id), selected: c.id === preset }, `${c.name} (${c.domains[0] || ''})`)),
    preset && !companies.some((c) => c.id === preset) ? h('option', { value: String(preset), selected: true }, existing?.company_name || companyName) : null,
    h('option', { value: 'new' }, '＋ Anderes Unternehmen (Absender-Adresse oder Website) …'));
  const domain = h('input', { type: 'text', placeholder: 'info@firma.de oder firma.de', hidden: true });
  companySel.addEventListener('change', () => { domain.hidden = companySel.value !== 'new'; if (!domain.hidden) domain.focus(); });
  const title = h('input', { type: 'text', value: existing?.title || '', placeholder: 'z. B. Hackerangriff auf Kundendatenbank' });
  const toDate = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : '');
  const notified = h('input', { type: 'date', value: toDate(existing?.notified_at) || new Date().toISOString().slice(0, 10) });
  const happened = h('input', { type: 'date', value: toDate(existing?.incident_date) });
  const chosen = new Set(existing?.data_types || []);
  const chipBox = h('div', { class: 'type-picker' }, Object.entries(TYPE_META).map(([key, [icon, label]]) => {
    const cb = h('input', { type: 'checkbox', checked: chosen.has(key), onChange: (e) => (e.target.checked ? chosen.add(key) : chosen.delete(key)) });
    return h('label', { class: `pick ${SENSITIVE.has(key) ? 'sensitive' : ''}` }, cb, `${icon} ${label}`);
  }));
  const desc = h('textarea', { class: 'short', rows: 5, value: existing?.description || (confirm ? (existing?.excerpt || '') : ''),
    placeholder: 'Was ist passiert? Was hat das Unternehmen mitgeteilt? Welche Maßnahmen wurden empfohlen?' });
  const field = (lbl, el, hint) => h('div', { class: 'field' }, h('label', {}, lbl), el, hint ? h('div', { class: 'hint' }, hint) : null);
  const ownerEmail = existing?.account_email || acc?.email || app.accounts?.[0]?.email;

  modal({
    title: confirm ? 'Vorfall übernehmen' : existing ? 'Vorfall bearbeiten' : 'Datenschutzvorfall erfassen',
    wide: true,
    body: [
      confirm ? h('div', { class: 'notice info small' }, 'DataWipe hat diese Mail als mögliche Vorfallsmeldung erkannt. Prüfe die Angaben – besonders die betroffenen Daten – und übernimm sie in deine Zeitleiste.') : null,
      ownerEmail && multiAccount() ? h('p', { class: 'small muted' }, 'Postfach (Identität): ', h('b', { class: 'mono' }, ownerEmail)) : null,
      h('div', { class: 'grid grid-2' },
        h('div', {},
          field('Unternehmen', companySel), domain,
          field('Kurzbeschreibung', title),
          h('div', { class: 'grid grid-2' },
            field('Gemeldet am', notified),
            field('Vorfall am (falls bekannt)', happened))),
        h('div', {},
          field('Betroffene Daten', chipBox, 'Rot markiert: besonders heikle Daten.'))),
      field('Details', desc),
    ],
    actions: [
      { label: confirm ? 'Übernehmen' : 'Speichern', primary: true, onClick: async (close) => {
        const body = {
          title: title.value, notified_at: notified.value || null, incident_date: happened.value || null,
          data_types: [...chosen], description: desc.value,
          ...(companySel.value === 'new' ? { domain: domain.value } : companySel.value ? { companyId: Number(companySel.value) } : {}),
        };
        if (!existing && !body.companyId && !body.domain) return toast('Bitte ein Unternehmen wählen oder Absender-Adresse bzw. Website angeben', 'bad');
        if (existing) await api('PATCH', `/incidents/${existing.id}`, { ...body, ...(confirm ? { status: 'bestaetigt' } : {}) });
        else await api('POST', '/incidents', { ...body, accountId: currentAccount() });
        toast(confirm ? 'In die Zeitleiste übernommen' : 'Gespeichert', 'ok');
        close();
        if (location.hash === '#/incidents') rerender(); else location.hash = '#/incidents';
      } },
    ],
  });
}

async function viewIncidents() {
  const { incidents } = await api('GET', `/incidents${acctQ()}`);
  const suggestions = incidents.filter((i) => i.status === 'vorschlag');
  const confirmed = incidents.filter((i) => i.status === 'bestaetigt');
  const acc = accountById(currentAccount());
  const canCreate = acc || !multiAccount();

  // Zusammenfassung: wie oft war welche Datenart betroffen?
  const byType = {};
  for (const i of confirmed) for (const t of i.data_types) byType[t] = (byType[t] || 0) + 1;
  const companiesAffected = new Set(confirmed.map((i) => i.company_id)).size;

  const when = (i) => i.incident_date || i.notified_at || i.created_at;
  const years = [...new Set(confirmed.map((i) => new Date(when(i)).getFullYear()))].sort((a, b) => b - a);

  const suggestionCard = (i) => h('div', { class: 'incident-card suggestion' },
    h('div', { class: 'row' },
      h('div', { class: 'grow' },
        h('b', {}, i.title), h('div', { class: 'small muted' }, `${fmtDate(i.notified_at)} · von ${i.from_addr || '–'} · ${i.company_name || ''}`, ' ', accountTag(i.account_email))),
      h('button', { class: 'primary small', onClick: () => incidentForm(i, { confirm: true }) }, '✓ Als Vorfall übernehmen'),
      h('button', { class: 'small', onClick: async () => { await api('PATCH', `/incidents/${i.id}`, { status: 'verworfen' }); toast('Verworfen'); rerender(); } }, 'Kein Vorfall')),
    i.data_types.length ? h('div', { class: 'small' }, 'Erkannt: ', typeChips(i.data_types, true)) : null,
    i.excerpt ? h('details', {}, h('summary', { class: 'small' }, 'Text der Mail anzeigen'), h('pre', { class: 'excerpt' }, i.excerpt)) : null);

  const timelineItem = (i) => h('div', { class: 'incident-card' },
    h('div', { class: 'inc-date' }, h('b', {}, new Date(when(i)).toLocaleDateString('de-DE', { day: '2-digit', month: 'short' })),
      h('span', { class: 'small muted' }, i.incident_date ? 'Vorfall' : 'gemeldet')),
    h('div', { class: 'inc-body' },
      h('div', { class: 'row' },
        h('button', { class: 'link inc-company', onClick: () => i.company_id && companyDialog(i.company_id) }, i.company_name || 'Unbekanntes Unternehmen'),
        accountTag(i.account_email),
        h('span', { class: 'badge' }, i.source === 'postfach' ? '✉ aus dem Postfach' : '✎ manuell'),
        h('span', { class: 'grow' }),
        i.claim_phase ? h('a', { href: `#/cases/${i.claim_case_id}` }, phaseBadge(i.claim_phase, ['claim_paid', 'claim_rejected'].includes(i.claim_phase))) : null,
        h('a', { class: 'btn small', href: `#/incidents/${i.id}` }, '⚖ Anspruch prüfen'),
        h('button', { class: 'small', onClick: () => incidentForm(i) }, 'Bearbeiten'),
        h('button', { class: 'small danger', onClick: async () => {
          if (!(await confirmDialog('Vorfall löschen?', 'Der Eintrag wird aus deiner Zeitleiste entfernt. Die Mail in deinem Postfach bleibt unberührt.', 'Löschen', { danger: true }))) return;
          await api('DELETE', `/incidents/${i.id}`); rerender();
        } }, 'Löschen')),
      h('div', {}, h('b', {}, i.title)),
      h('div', { class: 'small muted' }, [i.incident_date ? `Vorfall am ${fmtDate(i.incident_date)}` : null, `gemeldet am ${fmtDate(i.notified_at)}`].filter(Boolean).join(' · ')),
      typeChips(i.data_types),
      i.description ? h('details', { open: i.description.length < 220 }, h('summary', { class: 'small' }, 'Details'), h('p', { class: 'small pre' }, i.description)) : null));

  return h('div', {},
    pageHead(['Datenschutzvorfälle ', scopeChip()], 'Meldungen von Unternehmen nach Art. 34 DSGVO – wann wurden welche deiner Daten offengelegt?',
      h('button', { class: 'primary', onClick: () => incidentForm(null) }, '＋ Vorfall erfassen'),
      h('button', { onClick: () => runJob('Nach Vorfallsmeldungen suchen', () => api('POST', `/incidents/scan${acctQ()}`), (r) => h('div', { class: `notice ${r.errors?.length ? 'warn' : 'ok'}` },
        h('p', {}, r.note || `${r.found} neue mögliche Meldung(en) gefunden.`),
        r.errors?.length ? h('ul', {}, r.errors.map((e) => h('li', {}, e))) : null), { after: rerender }) }, '🔍 Postfach durchsuchen'),
      h('button', { onClick: () => downloadFile(`/incidents.csv${acctQ()}`, 'datawipe-vorfaelle') }, 'CSV'),
      h('button', { onClick: () => window.open(`/incidents-report?t=${encodeURIComponent(TOKEN)}${acctQ('&')}`, '_blank', 'noopener') }, 'Zeitleiste drucken')),
    !canCreate ? h('div', { class: 'notice info small' }, 'Du siehst alle Postfächer. Zum Erfassen eines Vorfalls links oben das betroffene Postfach wählen.') : null,
    suggestions.length ? h('section', { class: 'card suggestions' },
      h('h2', {}, `🔎 ${suggestions.length} mögliche Meldung(en) im Postfach`),
      h('p', { class: 'small muted' }, 'Gefunden über typische Begriffe wie „Datenschutzvorfall“, „Sicherheitsvorfall“ oder „Art. 34 DSGVO“. Bitte prüfen – nicht jede Mail ist eine echte Meldung.'),
      suggestions.map(suggestionCard)) : null,
    confirmed.length ? h('div', { class: 'card incident-summary' },
      h('div', { class: 'row' },
        h('div', { class: 'sum-num' }, h('b', {}, confirmed.length), h('span', { class: 'small muted' }, confirmed.length === 1 ? 'Vorfall' : 'Vorfälle')),
        h('div', { class: 'sum-num' }, h('b', {}, companiesAffected), h('span', { class: 'small muted' }, companiesAffected === 1 ? 'Unternehmen' : 'Unternehmen')),
        h('div', { class: 'grow' },
          h('div', { class: 'small muted' }, 'So oft waren deine Daten betroffen:'),
          h('div', { class: 'type-chips' }, Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([t, n]) => h('span', { class: `type-chip ${SENSITIVE.has(t) ? 'sensitive' : ''}` }, `${TYPE_META[t]?.[0] || '•'} ${TYPE_META[t]?.[1] || t} · ${n}×`)))))) : null,
    confirmed.length
      ? years.map((y) => h('section', { class: 'inc-year' }, h('h2', { class: 'year' }, String(y)),
        confirmed.filter((i) => new Date(when(i)).getFullYear() === y).map(timelineItem)))
      : h('div', { class: 'card' }, h('p', { class: 'empty' }, suggestions.length
        ? 'Noch keine bestätigten Vorfälle – prüfe die Vorschläge oben.'
        : 'Noch keine Vorfälle erfasst. „Postfach durchsuchen“ findet Meldungen automatisch, oder erfasse einen Vorfall von Hand (z. B. wenn du per Brief informiert wurdest).')),
    h('p', { class: 'small muted' }, '🔒 Die Suche läuft auf deinem Mailserver; nur gefundene Mails werden lokal gelesen. Nichts davon verlässt deinen Rechner.'),
  );
}

// ---------------------------------------------------------------- Schadensersatz prüfen (Art. 82 DSGVO)
function spamChart(spam) {
  if (!spam) return null;
  if (!spam.scanned) return h('p', { class: 'small muted' }, 'Für dieses Postfach liegt noch kein Scan vor – scanne es, um zu sehen, ob seit dem Vorfall mehr unbekannte Absender schreiben.');
  const max = Math.max(1, ...spam.buckets.map((b) => b.count));
  const bars = h('div', { class: 'spam-chart', role: 'img', 'aria-label': `Neue Absender pro Monat, vorher im Schnitt ${spam.avgBefore}, nachher ${spam.avgAfter}` },
    spam.buckets.map((b, idx) => {
      const bar = h('div', { class: `bar ${b.after ? 'after' : ''}`, title: `${b.month}: ${b.count} neue Absender` });
      bar.style.height = `${Math.max(2, Math.round((b.count / max) * 100))}%`;
      return h('div', { class: `col ${idx === spam.buckets.length / 2 ? 'marker' : ''}` }, bar, h('span', {}, b.month.slice(5)));
    }));
  return h('div', {},
    h('div', { class: 'row' }, h('b', { class: 'grow' }, 'Indiz: neue Absender pro Monat'),
      h('span', { class: 'small muted' }, `vorher Ø ${spam.avgBefore} · nachher Ø ${spam.avgAfter}${spam.factor ? ` (${spam.factor}×)` : ''}`)),
    bars,
    h('p', { class: `small ${spam.notable ? '' : 'muted'}` }, spam.notable
      ? '📈 Seit dem Vorfall schreiben dir deutlich mehr unbekannte Absender. Das ist kein Beweis, aber ein Indiz für mehr Spam/Phishing – wenn du das auch so erlebst, setze unten den Haken.'
      : 'Kein auffälliger Anstieg neuer Absender seit dem Vorfall erkennbar.'));
}

async function viewClaim(id) {
  const d = await api('GET', `/incidents/${id}/claim`);
  const { incident: inc, assessment: a, spam, cases, consequences, claimDays } = d;
  const levelCls = { gut: 'ok', mittel: 'warn', schwach: 'bad', verjaehrt: 'bad' }[a.level];
  const confirmed = inc.status === 'bestaetigt';

  // Folgen erfassen
  const chosen = new Set(inc.consequences || []);
  const consBox = h('div', { class: 'cons-list' }, consequences.map((c) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked: chosen.has(c.key), onChange: (e) => (e.target.checked ? chosen.add(c.key) : chosen.delete(c.key)) }), c.label)));
  const costs = h('input', { type: 'number', min: 0, step: '0.01', value: inc.costs ?? '', placeholder: '0,00' });
  const notes = h('textarea', { class: 'short', rows: 3, value: inc.consequence_notes || '', placeholder: 'Beschreibe kurz und sachlich, was passiert ist – z. B. „Am 12.03. kam eine gefälschte Rechnung im Namen des Shops mit meiner Anschrift.“' });
  const saveCons = async () => {
    await api('PATCH', `/incidents/${inc.id}`, { consequences: [...chosen], costs: costs.value, consequence_notes: notes.value });
    toast('Gespeichert – Einschätzung aktualisiert', 'ok');
    rerender();
  };

  // Forderung
  const amount = h('input', { type: 'number', min: 1, step: '1', value: a.suggested.total });
  const caseLink = (c, label) => h('div', { class: 'row' }, phaseBadge(c.phase, c.closed_at), h('a', { href: `#/cases/${c.id}` }, label));

  return h('div', {},
    h('p', {}, h('a', { href: '#/incidents' }, '← Alle Datenschutzvorfälle')),
    pageHead(['Schadensersatz prüfen ', scopeChip()], `${inc.company_name || 'Unternehmen'} · ${inc.title}`),
    !confirmed ? h('div', { class: 'notice warn' }, 'Dieser Eintrag ist noch ein Vorschlag. Übernimm ihn zuerst in die Zeitleiste.') : null,
    h('div', { class: 'notice small legal' }, '⚖ ', h('b', {}, 'Keine Rechtsberatung. '),
      'Die Einschätzung ordnet deinen Fall nur grob in die bisherige Rechtsprechung ein (EuGH, BGH). Ob und in welcher Höhe ein Anspruch besteht, entscheidet im Streitfall ein Gericht.'),

    // 1. Einschätzung
    h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h2', { class: 'grow' }, '1. Einschätzung'), h('span', { class: `badge big ${levelCls}` }, a.label)),
      h('dl', { class: 'kv small' },
        h('dt', {}, 'Gemeldet am'), h('dd', {}, fmtDate(inc.notified_at), inc.incident_date ? ` (Vorfall am ${fmtDate(inc.incident_date)})` : ''),
        h('dt', {}, 'Betroffene Daten'), h('dd', {}, typeChips(inc.data_types)),
        h('dt', {}, 'Verjährung'), h('dd', {}, a.limitation ? `${fmtDate(a.limitation.deadline)}${a.limitation.expired ? ' – abgelaufen' : ` (noch ${a.limitation.daysLeft} Tage)`}` : '–'),
        h('dt', {}, 'Postfach'), h('dd', { class: 'mono' }, inc.account_email || '–')),
      a.reasons.length ? h('div', {}, h('h3', {}, 'Spricht dafür'), h('ul', { class: 'pro' }, a.reasons.map((r) => h('li', {}, r)))) : null,
      a.warnings.length ? h('div', {}, h('h3', {}, 'Zu beachten'), h('ul', { class: 'con' }, a.warnings.map((w) => h('li', {}, w)))) : null),

    // 2. Folgen & Beweise
    h('div', { class: 'card' },
      h('h2', {}, '2. Folgen & Beweise'),
      h('div', { class: 'grid grid-2' },
        h('div', {},
          h('h3', {}, 'Welche Folgen hatte der Vorfall für dich?'),
          consBox,
          h('div', { class: 'grid grid-2' },
            h('div', { class: 'field' }, h('label', {}, 'Entstandene Kosten (€)'), costs,
              h('div', { class: 'hint' }, 'Nur tatsächliche Ausgaben, am besten mit Beleg.'))),
          h('div', { class: 'field' }, h('label', {}, 'Was ist passiert? (optional, fließt ins Schreiben ein)'), notes),
          h('button', { class: 'primary', disabled: !confirmed, onClick: saveCons }, 'Speichern & neu einschätzen')),
        h('div', {},
          spamChart(spam),
          h('hr'),
          h('h3', {}, 'Auskunft zum Vorfall (Art. 15 + 34)'),
          h('p', { class: 'small muted' }, 'Fragt gezielt, welche deiner Daten betroffen sind, ob Dritte sie erlangt haben und was das Unternehmen unternommen hat. Die Antwort ist oft der beste Beleg für deine Forderung.'),
          cases.access
            ? caseLink(cases.access, cases.access.incident_id === inc.id ? 'Auskunft zum Vorfall öffnen →' : 'Laufenden Vorgang öffnen →')
            : h('button', { disabled: !confirmed, onClick: async () => {
              const r = await api('POST', `/incidents/${inc.id}/access`);
              location.hash = `#/cases/${r.caseId}`;
            } }, '✉ Auskunft zum Vorfall anfordern')))),

    // 3. Forderung
    h('div', { class: 'card' },
      h('h2', {}, '3. Schadensersatz fordern'),
      cases.claim
        ? h('div', {}, h('p', {}, `Forderung über ${euro(cases.claim.claim_amount)}${cases.claim.paid_amount != null ? ` · erhalten: ${euro(cases.claim.paid_amount)}` : ''}`),
          caseLink(cases.claim, 'Forderungs-Vorgang öffnen →'))
        : h('div', {},
          h('div', { class: 'claim-calc' },
            h('div', {}, h('span', { class: 'small muted' }, 'Immaterieller Schaden (Orientierung)'), h('b', {}, euro(a.suggested.immaterial))),
            h('div', {}, h('span', { class: 'small muted' }, '+ Kosten'), h('b', {}, euro(a.suggested.material))),
            h('div', {}, h('span', { class: 'small muted' }, '= Vorschlag'), h('b', { class: 'total' }, euro(a.suggested.total)))),
          h('p', { class: 'small muted' }, 'Gerichte haben für den bloßen Kontrollverlust zuletzt rund 100 € zugesprochen; mehr ist bei heiklen Daten oder konkreten Folgen begründbar. Überhöhte Forderungen schwächen deine Position.'),
          h('div', { class: 'row' },
            h('div', { class: 'field' }, h('label', {}, 'Deine Forderung in €'), amount),
            h('button', { class: 'primary', disabled: !confirmed || a.level === 'verjaehrt', onClick: async () => {
              const r = await api('POST', `/incidents/${inc.id}/claim`, { amount: amount.value });
              toast('Entwurf angelegt – bitte prüfen', 'ok');
              location.hash = `#/cases/${r.caseId}`;
            } }, '⚖ Forderungsschreiben erstellen')),
          h('p', { class: 'small muted' }, `Das Schreiben setzt eine Frist von ${claimDays} Tagen und landet zuerst als Entwurf bei den Anfragen. Erst nach deiner Prüfung wird es versendet.`))),
  );
}

// ---------------------------------------------------------------- Datensammler
ui.brokerSelection = new Set();

async function viewBrokers() {
  const [{ categories, brokers }, { profile }] = await Promise.all([api('GET', `/brokers${acctQ()}`), api('GET', '/profile')]);
  const sel = ui.brokerSelection;
  // Datensammler haben dir nie geschrieben: Das sendende Postfach (die Identität) muss gewählt sein
  const acc = accountById(currentAccount());
  const needsAccount = !acc && multiAccount();
  if (needsAccount) sel.clear();
  for (const key of [...sel]) if (!brokers.some((b) => b.key === key && !(b.caseId && !b.closed_at))) sel.delete(key);
  const missing = [!profile.name && 'Name', !profile.birthdate && 'Geburtsdatum', !(profile.street && profile.city) && 'Anschrift'].filter(Boolean);
  const selbar = h('div');

  const drawSelbar = () => {
    if (!sel.size) return selbar.replaceChildren();
    selbar.replaceChildren(h('div', { class: 'selbar' },
      h('span', { class: 'count' }, `${sel.size} ausgewählt`),
      h('button', { class: 'primary', onClick: () => requestBrokers([...sel]) }, '✉ Auskunft anfordern'),
      app.settings.webLookup ? h('button', { onClick: () => lookupBrokers([...sel]) }, '🔍 Kontakte suchen') : null,
      h('button', { onClick: () => { sel.clear(); rerender(); } }, 'Auswahl aufheben')));
  };

  const tile = (b) => {
    const running = b.caseId && !b.closed_at;
    const selected = sel.has(b.key);
    const selectable = !running && !needsAccount;
    const toggle = () => {
      if (running) { location.hash = `#/cases/${b.caseId}`; return; }
      if (!selectable) return toast('Bitte links oben zuerst ein Postfach wählen');
      selected ? sel.delete(b.key) : sel.add(b.key);
      rerender();
    };
    return h('div', {
      class: `broker-tile ${selected ? 'selected' : ''} ${running ? 'running' : ''} ${needsAccount && !running ? 'locked' : ''}`, role: 'button', tabindex: 0,
      'aria-pressed': selectable ? String(selected) : null, onClick: toggle,
      onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } },
    },
    h('div', { class: 'broker-top' },
      selectable ? h('span', { class: `tick ${selected ? 'on' : ''}`, 'aria-hidden': 'true' }, selected ? '✓' : '') : null,
      h('b', { class: 'grow' }, b.name)),
    h('p', { class: 'small muted' }, b.note),
    h('div', { class: 'small mono muted' }, b.domains.join(' · ')),
    h('div', { class: 'broker-foot' },
      b.phase ? h('div', { class: 'row' }, phaseBadge(b.phase, b.closed_at), running ? h('span', { class: 'small link-like' }, 'Vorgang öffnen →') : null)
        : b.contact_email ? h('span', { class: 'small' }, '✉ ', h('span', { class: 'mono' }, b.contact_email))
          : h('span', { class: 'small muted' }, 'Kontakt wird per Web-Suche ermittelt')));
  };

  const node = h('div', {},
    pageHead(['Datensammler ', scopeChip()], 'Unternehmen, die Daten über dich haben können – auch wenn sie dir nie eine Mail geschrieben haben.'),
    needsAccount ? h('div', { class: 'notice info' },
      h('b', {}, 'Von welchem Postfach soll angefragt werden? '),
      'Die Anfrage geht von diesem Postfach aus und nennt nur dessen Adresse. ',
      h('div', { class: 'row', style: { marginTop: '8px' } }, app.accounts.map((a) => h('button', { class: 'small', onClick: () => selectAccount(a.id) }, `📬 ${a.email}`)))) : null,
    acc && multiAccount() ? h('p', { class: 'small muted' }, 'Anfragen werden von ', h('b', { class: 'mono' }, acc.email), ' gesendet. Der Status gilt für dieses Postfach.') : null,
    missing.length ? h('div', { class: 'notice warn' },
      h('b', {}, 'Profil ergänzen: '), `Datensammler identifizieren dich über Name, Geburtsdatum und Anschrift. Es fehlt: ${missing.join(', ')}. `,
      h('a', { href: '#/settings' }, 'Zum Profil →'),
      h('div', { class: 'small' }, 'Diese Angaben gehen nur an die Datensammler, die du hier auswählst.')) : null,
    Object.entries(categories).map(([catKey, cat]) => h('section', { class: 'card broker-cat' },
      h('div', { class: 'row' }, h('h2', { class: 'grow' }, cat.label), h('span', { class: 'badge broker' }, `${brokers.filter((b) => b.category === catKey).length} Anbieter`)),
      h('p', {}, cat.description),
      h('div', { class: 'hint-box small' }, h('b', {}, 'Was bringt eine Löschung? '), cat.erasure),
      h('div', { class: 'broker-grid' }, brokers.filter((b) => b.category === catKey).map(tile)))),
    h('p', { class: 'small muted' }, 'Die Liste ist ein Startpunkt und nicht vollständig. Die Kontaktadressen ermittelt DataWipe per Web-Suche auf der Website des jeweiligen Anbieters – bitte vor dem Versand prüfen.'),
    selbar);
  drawSelbar();
  return node;
}

async function lookupBrokers(keys) {
  const { companyIds } = await api('POST', '/brokers/ensure', { keys });
  return runJob(`Kontakte suchen (${keys.length})`, () => api('POST', '/companies/lookup-batch', { ids: companyIds }),
    (r) => h('div', { class: 'notice ok' }, `${r.found} von ${r.total} Adressen gefunden. Fehlende kannst du im Entwurf ergänzen.`),
    { after: rerender });
}

async function requestBrokers(keys) {
  const ok = await confirmDialog('Auskunft bei Datensammlern anfordern', h('div', {},
    h('p', {}, `Für ${keys.length} Datensammler wird ein Auskunftsersuchen als `, h('b', {}, 'Entwurf'), ' angelegt – mit Geburtsdatum und Anschrift(en) zur Identifikation. Du prüfst jeden Entwurf vor dem Versand.'),
    multiAccount() ? h('p', {}, 'Gesendet von: ', h('b', { class: 'mono' }, accountById(currentAccount())?.email || '')) : null,
    h('p', { class: 'small muted' }, 'Fehlt eine Kontaktadresse, kannst du sie im Entwurf ergänzen oder vorher „Kontakte suchen“.')), 'Entwürfe anlegen');
  if (!ok) return;
  const r = await api('POST', '/brokers/request', { keys, accountId: currentAccount() });
  ui.brokerSelection.clear();
  ui.caseFilter = 'entwuerfe';
  toast(`${r.created.length} Entwürfe angelegt${r.skipped.length ? `, ${r.skipped.length} übersprungen` : ''}`, 'ok');
  location.hash = '#/cases';
}

// ---------------------------------------------------------------- Anfragen
const CASE_FILTERS = {
  handlung: ['Handlungsbedarf', (k) => k.violations > 0 || (!k.closed_at && (k.overdue || k.unreviewed || k.bounced || k.phase === 'access_answered'))],
  entwuerfe: ['Entwürfe', (k) => k.draftIds.length > 0],
  laufend: ['Warten auf Antwort', (k) => !k.closed_at && ['access_sent', 'erasure_sent'].includes(k.phase) && !k.overdue],
  ueberwacht: ['Überwacht', (k) => k.watched],
  forderungen: ['Forderungen', (k) => k.kind === 'claim'],
  abgeschlossen: ['Abgeschlossen', (k) => Boolean(k.closed_at)],
  alle: ['Alle', () => true],
};

async function viewCases() {
  const cases = await api('GET', `/cases${acctQ()}`);
  const counts = Object.fromEntries(Object.entries(CASE_FILTERS).map(([k, [, fn]]) => [k, cases.filter(fn).length]));
  if (!counts[ui.caseFilter] && ui.caseFilter !== 'alle') {
    ui.caseFilter = ['handlung', 'entwuerfe', 'laufend', 'abgeschlossen'].find((k) => counts[k]) || 'alle';
  }
  const rows = cases.filter(CASE_FILTERS[ui.caseFilter][1]);
  const isDrafts = ui.caseFilter === 'entwuerfe';
  for (const id of [...ui.caseSelection]) if (!rows.some((k) => k.id === id)) ui.caseSelection.delete(id);

  const tabs = h('div', { class: 'toolbar' }, Object.entries(CASE_FILTERS).map(([k, [lbl]]) => h('button', {
    class: k === ui.caseFilter ? 'primary small' : 'small', onClick: () => { ui.caseFilter = k; ui.caseSelection.clear(); rerender(); },
  }, `${lbl} (${counts[k]})`)));

  const sendSelected = async () => {
    const msgIds = rows.filter((k) => ui.caseSelection.has(k.id)).flatMap((k) => k.draftIds);
    await sendFlow(msgIds);
  };

  return h('div', {},
    pageHead(['Anfragen ', scopeChip()], 'Stufe 1: Auskunft (Art. 15) · Stufe 2: Löschung (Art. 17) · Frist jeweils 1 Monat',
      h('button', { onClick: () => syncReplies(rerender) }, '↻ Auf Antworten prüfen'),
      h('button', { onClick: downloadCsv }, 'CSV-Export'),
      h('button', { onClick: () => openReport() }, 'Nachweis (PDF)')),
    tabs,
    isDrafts && rows.length ? h('div', { class: 'notice info small' }, 'Prüfe die Entwürfe (Klick auf die Zeile), wähle sie aus und sende sie gesammelt. Nichts wird ohne deine Freigabe versendet.') : null,
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {},
        h('th', {}, isDrafts ? h('input', { type: 'checkbox', 'aria-label': 'Alle auswählen', checked: rows.length > 0 && rows.every((k) => ui.caseSelection.has(k.id)),
          onClick: (e) => { rows.forEach((k) => (e.target.checked ? ui.caseSelection.add(k.id) : ui.caseSelection.delete(k.id))); rerender(); } }) : ''),
        h('th', {}, 'Unternehmen'), h('th', {}, 'Status'), h('th', {}, 'Empfänger'), h('th', {}, 'Frist'), h('th', {}, 'Hinweise'))),
      h('tbody', {}, rows.length ? rows.map((k) => h('tr', { class: 'clickable', onClick: () => { location.hash = `#/cases/${k.id}`; } },
        h('td', { onClick: (e) => { if (!isDrafts) return; e.stopPropagation(); if (e.target.tagName !== 'INPUT') e.currentTarget.querySelector('input')?.click(); } },
          isDrafts ? h('input', { type: 'checkbox', checked: ui.caseSelection.has(k.id), 'aria-label': `${k.company_name} auswählen`, onClick: (e) => {
            e.stopPropagation(); e.target.checked ? ui.caseSelection.add(k.id) : ui.caseSelection.delete(k.id); rerender();
          } }) : ''),
        h('td', {}, h('b', {}, k.company_name), multiAccount() && !currentAccount()
          ? h('div', {}, accountTag(k.account_email)) : h('div', { class: 'small muted' }, k.account_email || '')),
        h('td', {}, phaseBadge(k.phase, k.closed_at), phaseTrack(k.phase, k.closed_at)),
        h('td', { class: 'mono small' }, k.contact_email || h('span', { class: 'badge bad' }, 'fehlt')),
        h('td', {}, deadlineBadge(k)),
        h('td', {}, h('div', { class: 'row' },
          watchBadge(k),
          k.unreviewed ? h('span', { class: 'badge warn' }, `${k.unreviewed} neue Antwort`) : null,
          k.bounced ? h('span', { class: 'badge bad' }, 'Unzustellbar') : null,
          k.reminder_count ? h('span', { class: 'badge' }, `${k.reminder_count}× erinnert`) : null,
          k.complained_at ? h('span', { class: 'badge' }, 'Beschwerde') : null,
          k.phase === 'access_answered' && !k.closed_at ? h('span', { class: 'badge info' }, 'Löschung beantragen') : null))))
        : h('tr', {}, h('td', { colspan: 6, class: 'empty' }, cases.length ? 'Keine Vorgänge in dieser Ansicht.' : h('span', {}, 'Noch keine Anfragen. ', h('a', { href: '#/companies' }, 'Unternehmen auswählen →'))))))),
    isDrafts && ui.caseSelection.size ? h('div', { class: 'selbar' },
      h('span', { class: 'count' }, `${ui.caseSelection.size} ausgewählt`),
      h('button', { class: 'primary', onClick: sendSelected }, '✉ Prüfen & senden'),
      h('button', { onClick: () => { ui.caseSelection.clear(); rerender(); } }, 'Auswahl aufheben')) : null,
  );
}

async function sendFlow(msgIds, after = rerender) {
  if (!msgIds.length) return toast('Keine sendebereiten Entwürfe ausgewählt');
  const { problems } = await api('POST', '/send/check', { ids: msgIds });
  if (problems.length) {
    return modal({
      title: 'Bitte zuerst ergänzen',
      body: h('div', { class: 'notice warn' }, h('ul', {}, problems.map((p) => h('li', {}, `${p.company ? `${p.company}: ` : ''}${p.problem}`)))),
      actions: [{ label: 'OK', primary: true, onClick: (c) => c() }],
    });
  }
  const delay = app.settings.sendDelaySec;
  const ok = await confirmDialog('Jetzt versenden?', h('div', {},
    h('p', {}, `${msgIds.length} E-Mail(s) werden über dein Postfach versendet und im Gesendet-Ordner abgelegt.`),
    msgIds.length > 1 && delay && !app.settings.demo ? h('p', { class: 'small muted' }, `Zwischen den Mails wartet DataWipe ${delay} Sekunden (Schutz vor Versandlimits des Anbieters). Dauer ca. ${Math.ceil((msgIds.length - 1) * delay / 60)} Min.`) : null,
    app.settings.demo ? h('div', { class: 'notice warn small' }, 'Demo-Modus: Der Versand wird nur simuliert.') : null,
    h('p', { class: 'small muted' }, 'Ab dem Versand läuft die Monatsfrist nach Art. 12 Abs. 3 DSGVO.')), 'Senden');
  if (!ok) return;
  ui.caseSelection.clear();
  await runJob('Versand', () => api('POST', '/send', { ids: msgIds }), (r) => h('div', { class: `notice ${r.failed ? 'warn' : 'ok'}` },
    `${r.sent} gesendet${r.failed ? `, ${r.failed} fehlgeschlagen – Details im Protokoll oben und im jeweiligen Vorgang.` : '.'}`), { after });
}

// ---------------------------------------------------------------- Vorgang
const ACTION_LABEL = {
  start_erasure: ['🗑 Löschung beantragen (Stufe 2)', 'primary'],
  mark_answered: ['✓ Auskunft als erhalten markieren', ''],
  confirm_erasure: ['✓ Löschung als bestätigt markieren', 'primary'],
  reminder: ['⏰ Erinnerung mit Nachfrist erstellen', 'primary'],
  complaint: ['⚖ Beschwerde vorbereiten', ''],
  resend: ['✉ Erneut senden (neue Adresse)', 'primary'],
  violation_notice: ['✉ Widerspruch senden', 'primary'],
  dismiss_violations: ['Verstöße ignorieren', ''],
  claim_paid: ['✓ Zahlung erhalten', 'primary'],
  claim_rejected: ['Forderung abgelehnt', ''],
  close: ['Vorgang schließen', ''],
  reopen: ['Wieder öffnen', ''],
};

// Wege, wenn ein Unternehmen nicht zahlt (keine Rechtsberatung)
const NEXT_STEPS = [
  ['Verbraucherzentrale', 'Beratung zu deinem Fall, oft günstig oder kostenlos.', 'https://www.verbraucherzentrale.de'],
  ['Rechtsschutzversicherung', 'Prüfe, ob deine Versicherung Datenschutz-Streitigkeiten abdeckt, und hole eine Deckungszusage ein.', null],
  ['Anwalt für Datenschutzrecht', 'Lässt Erfolgsaussichten und Kostenrisiko einer Klage einschätzen.', null],
  ['Verbandsklage / Sammelklage', 'Läuft bereits eine Verbandsklage zu diesem Vorfall, kannst du dich im Verbandsklageregister kostenlos anmelden.', 'https://www.bundesjustizamt.de'],
  ['Aufsichtsbehörde', 'Eine Beschwerde lässt den Vorfall prüfen. Schadensersatz spricht die Behörde aber nicht zu.', null],
];

function claimNotices(k) {
  const out = [];
  if (k.linkedIncident) out.push(h('div', { class: 'incident-mini' },
    h('b', {}, '⚖ Schadensersatz nach Art. 82 DSGVO'),
    h('div', { class: 'small' }, `Zum Vorfall „${k.linkedIncident.title}“ vom ${fmtDate(k.linkedIncident.notified_at)}. `,
      h('a', { href: `#/incidents/${k.linkedIncident.id}` }, 'Einschätzung & Beweise →'))));
  if (k.phase === 'claim_draft') out.push(h('div', { class: 'notice info small' },
    'Prüfe das Schreiben in Ruhe und passe es an deinen Fall an. Die Bankverbindung nennst du erst, wenn das Unternehmen zahlen will. ',
    h('b', {}, 'DataWipe ersetzt keine Rechtsberatung.')));
  if (k.unreviewed && k.phase === 'claim_sent') out.push(h('div', { class: 'notice info' }, h('b', {}, 'Antwort auf deine Forderung. '),
    'Sagt das Unternehmen eine Zahlung zu oder hat gezahlt? Dann „Zahlung erhalten“. Lehnt es ab, markiere die Forderung als abgelehnt – ein Vergleichsangebot kannst du auch annehmen und den gezahlten Betrag eintragen.'));
  if (k.overdue && !k.reminder_count) out.push(h('div', { class: 'notice warn' }, h('b', {}, 'Frist abgelaufen '), `(${fmtDate(k.due_at)}). Sende eine Erinnerung mit letzter Frist.`));
  if (k.phase === 'claim_paid') out.push(h('div', { class: 'notice ok' }, `✓ Zahlung erhalten: ${euro(k.paid_amount)}.`));
  if (k.nextSteps) {
    out.push(h('div', { class: 'card next-steps' },
      h('h2', {}, k.phase === 'claim_rejected' ? 'Forderung abgelehnt – deine Möglichkeiten' : 'Keine Reaktion – deine Möglichkeiten'),
      h('p', { class: 'small muted' }, 'DataWipe klagt nicht für dich. Ob sich ein gerichtliches Vorgehen lohnt, hängt vom Einzelfall und vom Kostenrisiko ab.'),
      h('ul', { class: 'list' }, NEXT_STEPS.map(([title, text, url]) => h('li', {},
        h('div', {}, h('b', {}, title), h('div', { class: 'small muted' }, text)),
        url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'small' }, 'Website →') : null))),
      h('p', { class: 'small' }, 'Tipp: Der Nachweis (PDF) dieses Vorgangs und die Zeitleiste der Vorfälle sind gute Unterlagen für ein Beratungsgespräch.')));
  }
  return out;
}

function claimPaidDialog(k) {
  const amount = h('input', { type: 'number', min: 0, step: '0.01', value: k.claim_amount ?? '' });
  modal({
    title: 'Zahlung erhalten',
    body: [h('p', {}, 'Welchen Betrag hast du erhalten? (Auch ein Vergleichsbetrag unter deiner Forderung.)'),
      h('div', { class: 'field' }, h('label', {}, 'Erhaltener Betrag in €'), amount)],
    actions: [{ label: 'Speichern', primary: true, onClick: async (close) => {
      await api('POST', `/cases/${k.id}/action`, { action: 'claim_paid', amount: amount.value });
      close(); toast('Vorgang abgeschlossen', 'ok'); rerender();
    } }],
  });
}

async function viewCase(id) {
  const k = await api('GET', `/cases/${id}`);
  const isClaim = k.kind === 'claim';
  const phaseIndex = (isClaim
    ? { claim_draft: -1, claim_sent: 0, claim_rejected: 1, claim_paid: 2 }
    : { access_draft: -1, access_sent: 0, access_answered: 1, erasure_draft: 1, erasure_sent: 2, erasure_confirmed: 3 })[k.phase] ?? -1;
  const stepLabels = isClaim
    ? ['Forderung gestellt', 'Antwort erhalten', 'Zahlung erhalten']
    : ['Auskunft angefragt', 'Auskunft erhalten', 'Löschung beantragt', 'Löschung bestätigt'];
  const lastStep = stepLabels.length - 1;

  const doAction = async (action) => {
    if (action === 'claim_paid') return claimPaidDialog(k);
    if (action === 'claim_rejected' && !(await confirmDialog('Forderung abgelehnt?', 'Der Vorgang wird geschlossen. DataWipe zeigt dir anschließend, welche Wege dir noch offenstehen.', 'Als abgelehnt markieren'))) return;
    if (action === 'close' && !(await confirmDialog('Vorgang schließen?', 'Offene Entwürfe werden verworfen. Fristen werden nicht mehr überwacht. Du kannst den Vorgang später wieder öffnen.', 'Schließen'))) return;
    if (action === 'start_erasure' && k.phase === 'access_sent' && !(await confirmDialog('Löschung ohne Auskunft beantragen?', 'Die Frist für die Auskunft ist abgelaufen, ohne dass du sie als erhalten markiert hast. Du kannst trotzdem direkt die Löschung beantragen – oder zuerst eine Erinnerung senden.', 'Löschung beantragen'))) return;
    if (action === 'dismiss_violations' && !(await confirmDialog('Verstöße ignorieren?', 'Nutze das, wenn es sich um erlaubte Mails handelt (z. B. eine Rechnung oder die Löschbestätigung selbst). Neue Mails meldet der Wächter weiterhin.', 'Ignorieren'))) return;
    const r = await api('POST', `/cases/${id}/action`, { action });
    if (r.complaint) return complaintDialog(r.complaint);
    rerender();
  };

  const notices = [];
  if (k.bounced) notices.push(h('div', { class: 'notice bad' }, h('b', {}, 'Unzustellbar: '), 'Die letzte Nachricht kam zurück. Prüfe die Kontaktadresse (', h('button', { class: 'link', onClick: () => companyDialog(k.company.id).then(() => {}) }, 'Unternehmen bearbeiten'), ') und sende erneut.'));
  if (isClaim) {
    notices.push(...claimNotices(k));
  } else if (k.overdue) notices.push(h('div', { class: 'notice warn' }, h('b', {}, 'Frist abgelaufen '), `(${fmtDate(k.due_at)}). `,
    k.reminder_count ? 'Auch die Nachfrist ist verstrichen – du kannst Beschwerde bei der Aufsichtsbehörde einlegen.' : 'Sende eine Erinnerung mit Nachfrist. Danach kannst du dich bei der Aufsichtsbehörde beschweren.'));
  if (k.linkedIncident && !isClaim) notices.push(h('div', { class: 'incident-mini' },
    h('b', {}, '📛 Auskunft zum Datenschutzvorfall'), h('div', { class: 'small' },
      `Dieses Schreiben fragt gezielt nach dem Vorfall „${k.linkedIncident.title}“: welche Daten betroffen sind, ob Dritte sie erlangt haben und was das Unternehmen unternommen hat. `,
      h('a', { href: `#/incidents/${k.linkedIncident.id}` }, 'Zur Anspruchsprüfung →'))));
  if (k.unreviewed && !isClaim) notices.push(h('div', { class: 'notice info' }, h('b', {}, 'Neue Antwort eingegangen. '),
    k.phase === 'access_sent' ? 'Ist die Auskunft vollständig? Dann markiere sie als erhalten und beantrage die Löschung. Eine reine Eingangsbestätigung stoppt die Frist nicht.' : 'Bestätigt das Unternehmen die Löschung? Dann markiere den Vorgang als abgeschlossen.'));
  if (k.phase === 'access_answered' && !k.closed_at) notices.push(h('div', { class: 'notice ok' }, 'Auskunft erhalten. Nächster Schritt: Löschung beantragen.'));
  // Wächter nach der Löschung
  if (k.violations) {
    notices.push(h('div', { class: 'watch-panel bad' },
      h('div', { class: 'watch-head' }, h('span', { class: 'watch-icon' }, '⚠'),
        h('div', {}, h('b', {}, `${k.company.name} schreibt dir trotz bestätigter Löschung`),
          h('div', { class: 'small' }, `${k.violations} Mail(s) seit dem ${fmtDate(k.watchSince)}. Das deutet darauf hin, dass deine Daten weiter verarbeitet werden.`))),
      h('ul', { class: 'violations' }, k.violationList.filter((v) => v.status === 'neu').map((v) => h('li', {},
        h('span', { class: 'mono small' }, fmtDate(v.date)), ' ', h('b', {}, v.subject || '(ohne Betreff)'), ' ',
        h('span', { class: 'muted small' }, v.from_addr), v.newsletter ? h('span', { class: 'badge' }, 'Newsletter') : null))),
      h('p', { class: 'small' }, 'Empfohlen: Widerspruch mit Nachfrist senden. Reagiert das Unternehmen nicht, kannst du dich mit diesen Belegen bei der Aufsichtsbehörde beschweren – das geht auch sofort.')));
  } else if (k.watched) {
    const reported = k.violationList.filter((v) => v.status === 'gemeldet').length;
    notices.push(h('div', { class: 'watch-panel ok' },
      h('div', { class: 'watch-head' }, h('span', { class: 'watch-icon' }, '🛡'),
        h('div', {}, h('b', {}, 'Wächter aktiv'),
          h('div', { class: 'small' }, `Löschung bestätigt am ${fmtDate(k.erased_at)}. Schreibt ${k.company.name} dir ab dem ${fmtDate(k.watchSince)} trotzdem, meldet DataWipe das beim nächsten Scan oder Antwort-Abgleich.`,
            reported ? ` Bisher ${reported} Verstoß/Verstöße gemeldet.` : '')))));
  }
  if (k.incidents?.length && !isClaim && !k.linkedIncident) {
    const last = k.incidents[0];
    notices.push(h('div', { class: 'incident-mini' },
      h('b', {}, `📛 ${k.company.name} hat dir ${k.incidents.length > 1 ? `${k.incidents.length} Datenschutzvorfälle` : 'einen Datenschutzvorfall'} gemeldet`),
      h('div', { class: 'small' }, `Zuletzt am ${fmtDate(last.incident_date || last.notified_at)}: ${last.title} `, typeChips(last.data_types, true)),
      !k.closed_at && ['access_draft', 'access_sent', 'access_answered'].includes(k.phase)
        ? h('div', { class: 'small muted' }, 'Ein guter Grund, nach der Auskunft auch die Löschung zu beantragen – je weniger Daten das Unternehmen hat, desto weniger kann beim nächsten Vorfall offengelegt werden.') : null));
  }
  if (k.company.contact_suggestion) notices.push(h('div', { class: 'notice info' },
    '💡 Das Unternehmen hat von ', h('span', { class: 'mono' }, k.company.contact_suggestion), ' geantwortet. Als Datenschutz-Kontakt übernehmen? ',
    h('button', { class: 'small primary', onClick: async () => {
      await api('PATCH', `/companies/${k.company.id}`, { contact_email: k.company.contact_suggestion, contact_source: 'antwort' });
      toast('Kontakt übernommen', 'ok'); rerender();
    } }, 'Übernehmen'), ' ',
    h('button', { class: 'small', onClick: async () => { await api('PATCH', `/companies/${k.company.id}`, { dismiss_suggestion: true }); rerender(); } }, 'Verwerfen')));
  if (k.company.webform_url && k.draftIds.length) notices.push(h('div', { class: 'notice info' },
    'Dieses Unternehmen nimmt Datenschutzanfragen bevorzugt über ein ', h('a', { href: k.company.webform_url, target: '_blank', rel: 'noopener noreferrer' }, 'Webformular'),
    ' entgegen. Kopiere den Text, reiche ihn dort ein und markiere den Entwurf anschließend als „manuell gesendet“ – so wird die Frist trotzdem überwacht.'));

  return h('div', {},
    h('p', {}, h('a', { href: '#/cases' }, '← Alle Anfragen')),
    pageHead(k.company.name, null, ...k.actions.map((a) => h('button', { class: ACTION_LABEL[a]?.[1] || '', onClick: () => doAction(a) }, ACTION_LABEL[a]?.[0] || a))),
    h('div', { class: 'card' },
      h('div', { class: 'row' },
        phaseBadge(k.phase, k.closed_at), kindBadge(k.company),
        k.due_at && ['access_sent', 'erasure_sent', 'claim_sent'].includes(k.phase) && !k.closed_at ? h('span', {}, 'Frist: ', h('b', {}, fmtDate(k.due_at)), ' ', daysUntil(k.due_at) <= 7 ? deadlineBadge(k) : null) : null,
        isClaim ? h('span', { class: 'badge claim' }, `Forderung: ${euro(k.claim_amount)}${k.paid_amount != null ? ` · erhalten: ${euro(k.paid_amount)}` : ''}`) : null,
        h('span', { class: 'muted small grow' }, `Postfach: ${k.account_email || '–'} · Kontakt: ${k.company.contact_email || 'fehlt'}`),
        h('button', { class: 'small', onClick: () => companyDialog(k.company.id) }, 'Unternehmen'),
        h('button', { class: 'small', onClick: () => openReport([k.id]) }, 'Nachweis')),
      h('div', { class: 'stepper' }, stepLabels.map((lbl, i) => h('div', { class: `st ${i < phaseIndex || (i === phaseIndex && i === lastStep) ? 'done' : i === phaseIndex ? 'current' : ''}` }, lbl))),
      k.closed_at ? h('p', { class: 'small muted' }, `Abgeschlossen am ${fmtDate(k.closed_at)}: ${k.close_reason || ''}`) : null),
    notices,
    h('div', { class: 'timeline' }, k.messages.map((m) => messageCard(k, m))),
  );
}

function messageCard(k, m) {
  const KIND = { access: 'Auskunftsersuchen (Art. 15)', erasure: 'Löschantrag (Art. 17)', reminder: 'Erinnerung', violation: 'Widerspruch nach Löschung', claim: 'Schadensersatzforderung (Art. 82)', reply: 'Antwort', bounce: 'Unzustellbar' };
  if (m.direction === 'out' && ['draft', 'failed'].includes(m.status)) return draftEditor(k, m, KIND[m.kind]);
  if (m.direction === 'out') {
    return h('details', { class: `msg out ${m.status === 'bounced' ? 'bounce' : ''}` },
      h('summary', { class: 'msg-head' },
        h('div', {}, h('b', {}, `↑ ${KIND[m.kind]}`), ' ', h('span', { class: 'muted small' }, `an ${m.to_addr} · ${fmtDateTime(m.date)}`)),
        h('div', { class: 'row' },
          m.status === 'queued' ? h('span', { class: 'badge warn' }, 'In Warteschlange') : null,
          m.status === 'sent' ? h('span', { class: 'badge ok' }, m.manual ? 'Manuell gesendet' : 'Gesendet') : null,
          m.status === 'bounced' ? h('span', { class: 'badge bad' }, 'Unzustellbar') : null,
          h('span', { class: 'small muted' }, 'Details ▾'))),
      h('div', { class: 'msg-body' }, h('p', {}, h('b', {}, m.subject)), h('pre', {}, m.body),
        m.message_id ? h('p', { class: 'small muted mono' }, `Message-ID: ${m.message_id}`) : null));
  }
  const isBounce = m.kind === 'bounce';
  return h('details', { class: `msg in ${isBounce ? 'bounce' : ''}`, open: !m.reviewed },
    h('summary', { class: 'msg-head' },
      h('div', {}, h('b', {}, `↓ ${KIND[m.kind]}`), ' ', h('span', { class: 'muted small' }, `von ${m.from_addr} · ${fmtDateTime(m.date)}`)),
      h('div', { class: 'row' },
        !m.reviewed ? h('span', { class: 'badge warn' }, 'Neu') : null,
        m.auto_reply ? h('span', { class: 'badge', title: 'Automatische Antwort – stoppt die Frist nicht' }, 'Automatische Antwort') : null,
        m.filed_folder ? h('span', { class: 'badge folder', title: 'In deinem Postfach in diesen Ordner verschoben' }, `📁 ${m.filed_folder}`) : null)),
    h('div', { class: 'msg-body' },
      h('p', {}, h('b', {}, m.subject)),
      h('pre', {}, m.body || '(kein Textinhalt)'),
      m.attachments.length ? h('p', { class: 'small' }, '📎 Anhänge: ', m.attachments.join(', '),
        h('span', { class: 'muted' }, m.filed_folder ? ` – zu finden in deinem Mailprogramm im Ordner „${m.filed_folder}“.` : ' – öffne sie in deinem Mailprogramm.')) : null,
      h('div', { class: 'row' },
        !m.reviewed ? h('button', { class: 'small', onClick: async () => { await api('PATCH', `/messages/${m.id}`, { reviewed: true }); rerender(); } }, 'Als gelesen markieren') : null,
        h('button', { class: 'small', onClick: () => copyText(m.body || '') }, 'Text kopieren'))));
}

/**
 * Datenschutz-Adresse direkt im Entwurf finden: Vorschläge (Antwort, Liste, geraten) und Web-Suche
 * auf der Website des Unternehmens. „Übernehmen“ speichert die Adresse als Kontakt des Unternehmens
 * und trägt sie in alle offenen Entwürfe ein.
 */
function contactFinder(k, toInput, saveDraft) {
  const c = k.company;
  const domain = c.domains?.[0];
  const missing = !toInput.value.trim();
  const box = h('div', { class: `contact-finder ${missing ? 'missing' : ''}` });
  const list = h('div');

  const apply = async (email, source, url = null) => {
    toInput.value = email;
    await saveDraft();
    await api('PATCH', `/companies/${c.id}`, { contact_email: email, contact_source: source, contact_url: url });
    toast(`${email} als Datenschutz-Kontakt von ${c.name} übernommen`, 'ok');
    rerender();
  };
  const SRC = { web: 'Web-Suche', heuristik: 'Geraten – nicht geprüft', antwort: 'Aus einer Antwort', liste: 'Aus der Liste' };
  const cand = (x) => h('div', { class: 'cand' },
    h('div', {}, h('div', { class: 'mono' }, x.email), h('div', { class: 'src' }, x.url ? h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, x.label || SRC[x.source]) : (x.label || SRC[x.source]))),
    h('button', { class: `small ${x.source === 'web' || x.source === 'antwort' ? 'primary' : ''}`, onClick: () => apply(x.email, x.source, x.url) }, 'Übernehmen'));

  // sofort verfügbare Vorschläge
  const quick = [];
  if (c.contact_suggestion) quick.push({ email: c.contact_suggestion, source: 'antwort' });
  if (domain) for (const l of k.language === 'de' ? ['datenschutz', 'privacy'] : ['privacy', 'datenschutz']) quick.push({ email: `${l}@${domain}`, source: 'heuristik' });

  const runLookup = async (btn) => {
    btn.disabled = true;
    list.replaceChildren(h('p', { class: 'small muted' }, `Durchsuche öffentliche Seiten von ${domain} …`));
    try {
      const r = await api('POST', `/companies/${c.id}/lookup`);
      list.replaceChildren(
        h('p', { class: 'small muted' }, r.candidates.length
          ? `Gefunden auf ${r.pages.length} Seite(n) – die oberste ist am wahrscheinlichsten:`
          : r.errors.length
            ? `Die Website ${domain} war nicht erreichbar${/HTTP \d+/.test(r.errors[0]) ? ` (${r.errors[0].match(/HTTP \d+/)[0]})` : ''}. Prüfe die Adresse in der Mail oder nimm einen Vorschlag.`
            : 'Auf der Website nichts Eindeutiges gefunden. Schau in die Datenschutzerklärung oder nimm einen Vorschlag.'),
        ...r.candidates.slice(0, 5).map(cand),
        ...(r.candidates.length ? [] : quick.map(cand)));
    } catch (e) {
      list.replaceChildren(h('div', { class: 'notice bad small' }, e.message));
    }
    btn.disabled = false;
  };

  const open = () => {
    box.replaceChildren(...[
      h('div', { class: 'row' },
        missing ? h('b', { class: 'small grow' }, 'Datenschutz-Adresse fehlt') : h('span', { class: 'small grow muted' }, 'Andere Adresse suchen'),
        domain && app.settings.webLookup
          ? h('button', { class: 'small primary', onClick: (e) => runLookup(e.currentTarget) }, `🔍 Auf ${domain} suchen`)
          : null),
      !domain ? h('p', { class: 'small muted' }, 'Für dieses Unternehmen ist keine Website bekannt – trag die Adresse aus der Mail oder der Datenschutzerklärung von Hand ein.') : null,
      domain && !app.settings.webLookup ? h('p', { class: 'small muted' }, 'Web-Suche ist in den Einstellungen ausgeschaltet. Vorschläge:') : null,
      list].filter(Boolean));
    list.replaceChildren(...quick.map(cand));
  };
  if (missing) open();
  else box.append(h('button', { class: 'link small', onClick: open }, '🔍 Andere Datenschutz-Adresse suchen'));
  return box;
}

function draftEditor(k, m, kindLabel) {
  const to = h('input', { type: 'email', value: m.to_addr || '', placeholder: 'datenschutz@…' });
  const subject = h('input', { type: 'text', value: m.subject || '' });
  const body = h('textarea', { value: m.body || '', rows: 22 });
  const dirty = () => to.value !== (m.to_addr || '') || subject.value !== m.subject || body.value !== m.body;
  const save = async () => {
    if (dirty()) await api('PATCH', `/messages/${m.id}`, { to_addr: to.value, subject: subject.value, body: body.value });
  };
  const regenerate = async (lang) => {
    if (dirty() && !(await confirmDialog('Text neu erzeugen?', 'Deine Änderungen am Text gehen dabei verloren.', 'Neu erzeugen'))) return;
    if (to.value !== (m.to_addr || '')) await api('PATCH', `/messages/${m.id}`, { to_addr: to.value });
    await api('POST', `/messages/${m.id}/regenerate`, { lang });
    rerender();
  };
  const manual = () => {
    const date = h('input', { type: 'date', value: new Date().toISOString().slice(0, 10) });
    modal({
      title: 'Als manuell gesendet markieren',
      body: [h('p', {}, 'Du hast die Anfrage selbst eingereicht (Webformular, Post oder anderes Mailprogramm)? Gib das Datum an – ab dann läuft die Frist.'),
        h('div', { class: 'field' }, h('label', {}, 'Gesendet am'), date)],
      actions: [{ label: 'Markieren', primary: true, onClick: async (close) => {
        await save();
        await api('POST', `/messages/${m.id}/manual-sent`, { date: new Date(`${date.value}T12:00:00`).toISOString() });
        close(); toast('Als gesendet markiert', 'ok'); rerender();
      } }],
    });
  };
  return h('div', { class: 'msg draft' },
    h('div', { class: 'msg-head' },
      h('div', {}, h('b', {}, `✎ Entwurf: ${kindLabel}`), ' ', m.status === 'failed' ? h('span', { class: 'badge bad' }, 'Versand fehlgeschlagen') : null),
      h('div', { class: 'row' },
        h('span', { class: 'small muted' }, 'Sprache:'),
        h('button', { class: `small ${k.language === 'de' ? 'primary' : ''}`, onClick: () => regenerate('de') }, 'DE'),
        h('button', { class: `small ${k.language === 'en' ? 'primary' : ''}`, onClick: () => regenerate('en') }, 'EN'))),
    h('div', { class: 'msg-body' },
      m.error ? h('div', { class: 'notice bad small' }, m.error) : null,
      h('div', { class: 'grid grid-2' },
        h('div', { class: 'field' }, h('label', {}, 'An'), to, contactFinder(k, to, save)),
        h('div', { class: 'field' }, h('label', {}, 'Betreff'), subject)),
      h('div', { class: 'field' }, h('label', {}, 'Text'), body),
      h('div', { class: 'row' },
        h('button', { class: 'primary', onClick: async () => { await save(); await sendFlow([m.id]); } }, '✉ Senden …'),
        h('button', { onClick: async () => { await save(); toast('Gespeichert', 'ok'); rerender(); } }, 'Speichern'),
        h('button', { onClick: () => copyText(`${subject.value}\n\n${body.value}`) }, 'Text kopieren'),
        h('button', { onClick: manual }, 'Als manuell gesendet markieren'),
        h('span', { class: 'grow' }),
        h('button', { class: 'danger', onClick: async () => {
          if (!(await confirmDialog('Entwurf verwerfen?', 'Der Entwurf wird gelöscht.', 'Verwerfen', { danger: true }))) return;
          await api('DELETE', `/messages/${m.id}`);
          if (k.messages.length === 1) location.hash = '#/cases'; else rerender();
        } }, 'Verwerfen'))));
}

function complaintDialog(c) {
  const text = h('textarea', { value: c.text, rows: 20 });
  modal({
    title: 'Beschwerde bei der Aufsichtsbehörde (Art. 77 DSGVO)',
    wide: true,
    body: [
      c.authority
        ? h('div', { class: 'notice info' }, 'Zuständig für deinen Wohnsitz: ', h('b', {}, c.authority.name), ' – ', h('a', { href: c.authority.url, target: '_blank', rel: 'noopener noreferrer' }, c.authority.url),
          h('div', { class: 'small' }, 'Die meisten Behörden bieten ein Online-Beschwerdeformular. Füge den Text dort ein und hänge den Nachweis (PDF) an.'))
        : h('div', { class: 'notice warn' }, 'Hinterlege dein Bundesland im Profil, damit DataWipe die zuständige Behörde anzeigen kann.'),
      h('div', { class: 'field' }, h('label', {}, 'Beschwerdetext (anpassbar)'), text),
    ],
    actions: [
      { label: 'Nachweis (PDF) öffnen', onClick: () => openReport() },
      { label: 'Text kopieren', primary: true, onClick: () => copyText(text.value) },
    ],
    onClose: rerender,
  });
}

// ---------------------------------------------------------------- Postfach aufräumen
const FOLDER_HINT = {
  'Auskünfte': 'Antworten auf deine Auskunftsersuchen',
  'Löschungen': 'Antworten auf Löschanträge und Widersprüche',
  'Automatische Antworten': 'Eingangsbestätigungen, Ticket-Mails, Abwesenheitsnotizen',
  'Unzustellbar': 'Rückläufer, wenn eine Adresse nicht existiert',
};

function filingCard(settings, state, filing, field) {
  const enabled = h('input', { type: 'checkbox', checked: settings.fileReplies });
  const root = h('input', { type: 'text', value: settings.fileRoot || 'DataWipe', maxlength: 40 });
  const markSeen = h('input', { type: 'checkbox', checked: settings.fileMarkAutoSeen });
  const tree = h('div', { class: 'folder-tree' });
  const drawTree = () => tree.replaceChildren(
    h('div', { class: 'ft-root' }, '📁 ', h('b', {}, root.value.trim() || 'DataWipe')),
    ...filing.subfolders.map((s) => h('div', { class: 'ft-sub' }, h('span', {}, `📁 ${s}`), h('span', { class: 'muted small' }, FOLDER_HINT[s] || ''))));
  root.addEventListener('input', drawTree);
  drawTree();
  const options = h('div', { class: 'filing-options' },
    field('Name des Hauptordners', root, 'Wird bei Bedarf in deinem Postfach angelegt – nur Buchstaben, Ziffern, Leerzeichen, - und _.'),
    tree,
    h('label', { class: 'check' }, markSeen, 'Automatische Antworten dabei als gelesen markieren'));
  const sync = () => options.classList.toggle('disabled', !enabled.checked);
  enabled.addEventListener('change', sync);
  sync();

  const save = async () => {
    app.settings = await api('PUT', '/settings', { fileReplies: enabled.checked, fileRoot: root.value, fileMarkAutoSeen: markSeen.checked });
    root.value = app.settings.fileRoot;
    drawTree();
  };
  const unfiled = state.counts.unfiled;
  return h('div', { class: 'card' },
    h('h2', {}, '📁 Postfach aufräumen'),
    h('p', { class: 'small muted' }, 'Antworten der Unternehmen werden nach dem Zuordnen in eigene Ordner in deinem Postfach verschoben – so bleibt dein Posteingang übersichtlich. Es wird nichts gelöscht, und DataWipe zeigt die Mails weiterhin im jeweiligen Vorgang.'),
    h('div', { class: 'field' }, h('label', { class: 'check' }, enabled, h('b', {}, 'Antworten automatisch einsortieren')),
      h('div', { class: 'hint' }, 'Passiert bei jedem „Auf Antworten prüfen“. Newsletter und sonstige Mails bleiben, wo sie sind.')),
    options,
    h('div', { class: 'row' },
      h('button', { class: 'primary', onClick: async () => { await save(); toast('Gespeichert', 'ok'); } }, 'Speichern'),
      unfiled ? h('button', { onClick: async () => {
        if (!(await confirmDialog('Jetzt einsortieren?', `${unfiled} bereits zugeordnete Antwort(en) werden in deinem Postfach in die Ordner unter „${root.value.trim() || 'DataWipe'}“ verschoben.`, 'Einsortieren'))) return;
        await save();
        await runJob('Antworten einsortieren', () => api('POST', '/file-replies'), (r) => h('div', { class: `notice ${r.errors?.length ? 'warn' : 'ok'}` },
          h('p', {}, `📁 ${r.filed} Mail(s) einsortiert.`),
          r.missing ? h('p', { class: 'small' }, `${r.missing} Mail(s) waren nicht mehr im ursprünglichen Ordner (gelöscht oder bereits verschoben).`) : null,
          r.errors?.length ? h('ul', {}, r.errors.map((e) => h('li', {}, e))) : null), { after: rerender });
      } }, `Jetzt einsortieren (${unfiled})`) : h('span', { class: 'small muted' }, state.counts.filed ? `✓ ${state.counts.filed} Antwort(en) einsortiert` : 'Noch keine Antworten zum Einsortieren')));
}

// ---------------------------------------------------------------- Einstellungen
async function viewSettings() {
  const [{ profile, authorities }, settings, state, filing] = await Promise.all([
    api('GET', '/profile'), api('GET', '/settings'), api('GET', '/state'), api('GET', '/filing')]);
  const p = {};
  const inp = (k, attrs = {}) => (p[k] = h('input', { type: 'text', value: profile[k] || '', ...attrs }));
  const stateSel = h('select', {}, h('option', { value: '' }, '– bitte wählen –'), authorities.map((a) => h('option', { value: a, selected: a === profile.state }, a)));
  const web = h('input', { type: 'checkbox', checked: settings.webLookup });
  const delay = h('input', { type: 'number', min: 0, max: 300, value: settings.sendDelaySec });
  const remind = h('input', { type: 'number', min: 7, max: 60, value: settings.reminderDays });
  const grace = h('input', { type: 'number', min: 0, max: 60, value: settings.watchGraceDays ?? 7 });
  const claimDaysInput = h('input', { type: 'number', min: 7, max: 60, value: settings.claimDays ?? 14 });
  p.birthdate = h('input', { type: 'date', value: profile.birthdate || '' });
  p.previousAddresses = h('textarea', { class: 'short', rows: 3, value: profile.previousAddresses || '', placeholder: 'Eine Anschrift pro Zeile, z. B. Altstraße 5, 12345 Altstadt' });
  const wipeInput = h('input', { type: 'text', placeholder: 'ALLES LÖSCHEN' });
  const field = (lbl, el, hint) => h('div', { class: 'field' }, h('label', {}, lbl), el, hint ? h('div', { class: 'hint' }, hint) : null);

  return h('div', {},
    pageHead('Profil & Einstellungen'),
    h('div', { class: 'grid grid-2' },
      h('div', { class: 'card' },
        h('h2', {}, 'Dein Profil'),
        h('p', { class: 'small muted' }, 'Wird nur in deine DSGVO-Schreiben eingefügt. Gib möglichst wenig an – das Unternehmen soll dich identifizieren können, aber keine neuen Daten erhalten.'),
        field('Name *', inp('name', { placeholder: 'Vor- und Nachname' })),
        field('Straße und Hausnummer', inp('street'), 'Optional – nur angeben, wenn das Unternehmen deine Anschrift kennt (z. B. Lieferadresse).'),
        h('div', { class: 'grid grid-2' }, field('PLZ', inp('zip')), field('Ort', inp('city'))),
        field('Land', inp('country')),
        field('Bundesland (für die Aufsichtsbehörde)', stateSel),
        h('div', { class: 'subsection' },
          h('h3', {}, '🗂 Nur für Datensammler'),
          h('p', { class: 'small muted' }, 'Auskunfteien und Adresshändler kennen dich nicht per E-Mail, sondern über Geburtsdatum und Anschriften. Diese Angaben fügt DataWipe ausschließlich in Schreiben an Datensammler ein – nie an andere Unternehmen.'),
          field('Geburtsdatum', p.birthdate),
          field('Frühere Anschriften (letzte 5 Jahre)', p.previousAddresses, 'Hilft bei der Zuordnung, wenn du umgezogen bist.')),
        h('button', { class: 'primary', onClick: async () => {
          const body = Object.fromEntries(Object.entries(p).map(([k, el]) => [k, el.value]));
          body.state = stateSel.value;
          if (!body.name.trim()) return toast('Bitte einen Namen angeben', 'bad');
          await api('PUT', '/profile', body);
          toast('Profil gespeichert', 'ok');
          refreshGlobal();
        } }, 'Profil speichern')),
      h('div', {},
        h('div', { class: 'card' },
          h('h2', {}, 'Einstellungen'),
          h('div', { class: 'field' }, h('label', { class: 'check' }, web, 'Web-Suche nach Datenschutz-Kontakten erlauben'),
            h('div', { class: 'hint' }, 'Ruft auf Klick nur öffentliche Webseiten des Unternehmens ab. Es werden keine persönlichen Daten übertragen. Deaktiviert: DataWipe verbindet sich ausschließlich mit deinem Mailserver.')),
          field('Pause zwischen E-Mails beim Versand (Sekunden)', delay, 'Schützt vor Versandlimits und Spam-Sperren deines Anbieters. Empfohlen: 15–30.'),
          field('Nachfrist in Erinnerungen (Tage)', remind),
          field('Wächter: Karenzzeit nach Löschbestätigung (Tage)', grace, 'Mails in diesen ersten Tagen zählen noch nicht als Verstoß – z. B. bereits geplante Newsletter.'),
          field('Frist in Schadensersatz-Forderungen (Tage)', claimDaysInput, 'Üblich sind 14 Tage.'),
          h('button', { class: 'primary', onClick: async () => {
            app.settings = await api('PUT', '/settings', { webLookup: web.checked, sendDelaySec: Number(delay.value), reminderDays: Number(remind.value), watchGraceDays: Number(grace.value), claimDays: Number(claimDaysInput.value) });
            toast('Einstellungen gespeichert', 'ok');
          } }, 'Einstellungen speichern')),
        filingCard(settings, state, filing, field),
        h('div', { class: 'card' },
          h('h2', {}, 'Export & Nachweis'),
          h('p', { class: 'small muted' }, 'Für deine Unterlagen oder eine Beschwerde bei der Aufsichtsbehörde.'),
          h('div', { class: 'row' }, h('button', { onClick: downloadCsv }, 'CSV-Export (Excel)'), h('button', { onClick: () => openReport() }, 'Nachweis als PDF drucken'))),
        h('div', { class: 'card' },
          h('h2', {}, 'Lokale Daten'),
          h('p', { class: 'small' }, 'Datenbank: ', h('span', { class: 'mono' }, state.dataFile)),
          h('p', { class: 'small muted' }, 'Löscht alle Postfach-Zugänge, Scan-Ergebnisse, Vorgänge und dein Profil aus DataWipe. Deine Mails beim Anbieter bleiben unberührt. Tippe zur Bestätigung „ALLES LÖSCHEN“.'),
          h('div', { class: 'row' }, h('div', { class: 'grow' }, wipeInput), h('button', { class: 'danger solid', onClick: async () => {
            if (wipeInput.value !== 'ALLES LÖSCHEN') return toast('Bitte „ALLES LÖSCHEN“ eintippen', 'bad');
            await api('POST', '/wipe', { confirm: 'ALLES LÖSCHEN' });
            toast('Alle lokalen Daten gelöscht', 'ok');
            location.hash = '#/';
          } }, 'Alles löschen'))))),
  );
}

render();
