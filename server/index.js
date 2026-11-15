import crypto from 'node:crypto';
import { exec } from 'node:child_process';
import { resolveDataDir, HOST, PORT } from './config.js';
import { Store } from './db.js';
import { createApp } from './app.js';

export function start({ dataDir = resolveDataDir(), port = PORT, open = !process.argv.includes('--no-open'), onStore } = {}) {
  const store = Store.open(dataDir);
  onStore?.(store);
  const token = crypto.randomBytes(24).toString('hex');
  const app = createApp(store, { token, port });
  const server = app.listen(port, HOST, () => {
    const url = `http://${HOST}:${port}/`;
    console.log('');
    console.log('  DataWipe läuft lokal – keine Daten verlassen diesen Rechner (außer zu deinem Mailserver).');
    console.log(`  Oberfläche:   ${url}`);
    console.log(`  Datenordner:  ${dataDir}`);
    console.log('  Beenden mit Strg+C');
    console.log('');
    if (open) {
      const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
      exec(cmd, () => {});
    }
  });
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.error(`Port ${port} ist belegt. Läuft DataWipe schon? Sonst mit DATAWIPE_PORT=<port> einen anderen wählen.`);
      process.exit(1);
    }
    throw e;
  });
  const shutdown = () => { server.close(); store.close(); process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return { server, store };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('index.js')) {
  start();
}
