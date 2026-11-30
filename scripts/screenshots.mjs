// Erzeugt die Screenshots für die README aus dem Demo-Modus (helles und dunkles Design).
//
//   npm i --no-save playwright && npx playwright install chromium
//   node scripts/screenshots.mjs
//
// Die Demo läuft dabei in einem temporären Ordner auf einem eigenen Port. Es wird nichts versendet.
// Außerdem entstehen docs/banner.jpg und docs/social-preview.jpg aus docs/banner.html.
// Die Screenshot-PNGs im Repository sind danach zusätzlich verkleinert (256 Farben, z. B. mit pngquant).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs', 'screenshots');
const port = Number(process.env.SCREENSHOT_PORT || 4791);
const base = `http://127.0.0.1:${port}/`;
const WIDTH = 1440; // breit genug für vier Kacheln je Reihe
const MIN_HEIGHT = 800;

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('Playwright fehlt: npm i --no-save playwright && npx playwright install chromium');
  process.exit(1);
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'datawipe-screens-'));
const server = spawn(process.execPath, [
  '--disable-warning=ExperimentalWarning', 'server/demo.js', '--no-open', '--reset', `--dir=${dataDir}`, `--port=${port}`,
], { cwd: root, stdio: 'ignore' });

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(base)).ok) return; } catch { /* startet noch */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Demo-Server auf Port ${port} antwortet nicht`);
}

/** Bereitet den Demo-Stand vor: Geburtsdatum im Profil und zwei offene Entwürfe. */
async function prepare(browser) {
  const page = await browser.newPage();
  await page.goto(base);
  const ids = await page.evaluate(async () => {
    const token = document.querySelector('meta[name="datawipe-token"]').content;
    const call = async (method, url, body) => {
      const res = await fetch(`/api${url}`, {
        method,
        headers: { 'x-datawipe-token': token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw new Error(`${method} ${url}: ${res.status}`);
      return res.json();
    };
    const { profile } = await call('GET', '/profile');
    await call('PUT', '/profile', { ...profile, birthdate: '1985-04-12' });
    const [{ id: account }] = await call('GET', '/accounts');
    const companies = await call('GET', `/companies?account=${account}`);
    const byName = (name) => companies.find((c) => c.name === name).id;
    await call('POST', '/cases', { companyIds: [byName('OTTO'), byName('Zalando')], accountId: account });
    const cases = await call('GET', `/cases?account=${account}`);
    const caseId = (name) => cases.find((k) => k.company_name === name).id;
    return { draft: caseId('OTTO'), reply: caseId('Möbelhaus Beispiel'), watcher: caseId('Beispiel App') };
  });
  await page.close();
  return ids;
}

/** Zeigt Brieftexte vollständig statt mit Scrollbalken. */
async function expandTextareas(page) {
  await page.evaluate(() => {
    document.activeElement?.blur();
    for (const t of document.querySelectorAll('textarea')) {
      t.scrollTop = 0;
      t.style.height = `${t.scrollHeight + 4}px`;
    }
  });
}

/** Höhe, bei der die ganze Ansicht ohne Scrollen sichtbar ist. */
const contentHeight = () => {
  const main = document.querySelector('main');
  const bottom = Math.max(...[...main.children].map((c) => c.getBoundingClientRect().bottom + window.scrollY));
  return Math.ceil(bottom + parseFloat(getComputedStyle(main).paddingBottom));
};
const modalHeight = () => Math.ceil(document.querySelector('.modal').scrollHeight + 64);

const shots = (ids) => [
  { name: 'uebersicht', hash: '#/', prep: async (page) => {
    // Statt des temporären Demo-Ordners den Standardpfad zeigen
    await page.evaluate(() => {
      const el = [...document.querySelectorAll('.mono')].find((e) => e.textContent.endsWith('datawipe.db'));
      if (el) el.textContent = '%APPDATA%\\DataWipe\\datawipe.db';
    });
  } },
  { name: 'unternehmen', hash: '#/companies', prep: async (page) => {
    for (const name of ['Booking.com', 'Deutsche Telekom']) {
      await page.locator('tbody tr', { hasText: name }).locator('input[type=checkbox]').check();
    }
  } },
  { name: 'entwurf', hash: `#/cases/${ids.draft}`, prep: expandTextareas },
  { name: 'antwort', hash: `#/cases/${ids.reply}` },
  { name: 'waechter', hash: `#/cases/${ids.watcher}` },
  { name: 'beschwerde', hash: `#/cases/${ids.watcher}`, height: modalHeight, prep: async (page) => {
    await page.getByRole('button', { name: /Beschwerde vorbereiten/ }).click();
    await page.waitForSelector('.modal-body', { state: 'visible' });
    await expandTextareas(page);
  } },
  { name: 'datensammler', hash: '#/brokers', prep: async (page) => {
    for (const name of ['SCHUFA Holding AG', 'AZ Direct GmbH']) {
      await page.locator('.broker-tile', { hasText: name }).click();
    }
  } },
];

async function capture(browser, theme, ids) {
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: MIN_HEIGHT }, deviceScaleFactor: 2, colorScheme: theme, locale: 'de-DE',
  });
  const page = await context.newPage();
  for (const shot of shots(ids)) {
    await page.setViewportSize({ width: WIDTH, height: MIN_HEIGHT });
    await page.goto('about:blank'); // Hash-Wechsel allein lädt nicht neu (offene Dialoge, Auswahl)
    await page.goto(base + shot.hash);
    await page.waitForLoadState('networkidle');
    await page.waitForSelector('main > *');
    await shot.prep?.(page);
    const height = await page.evaluate(shot.height || contentHeight);
    await page.setViewportSize({ width: WIDTH, height: Math.max(MIN_HEIGHT, height) });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(250);
    const file = path.join(outDir, `${shot.name}-${theme}.png`);
    await page.screenshot({ path: file });
    console.log(`  ${path.relative(root, file)}`);
  }
  await context.close();
}

async function banners(browser) {
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  const src = pathToFileURL(path.join(root, 'docs', 'banner.html')).href;
  for (const [file, height, query] of [['banner.jpg', 400, ''], ['social-preview.jpg', 640, '?social']]) {
    await page.setViewportSize({ width: 1280, height });
    await page.goto(src + query);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(root, 'docs', file), type: 'jpeg', quality: 88 });
    console.log(`  docs/${file}`);
  }
  await page.close();
}

try {
  await waitForServer();
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  await banners(browser);
  const ids = await prepare(browser);
  for (const theme of ['light', 'dark']) await capture(browser, theme, ids);
  await browser.close();
} finally {
  server.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
