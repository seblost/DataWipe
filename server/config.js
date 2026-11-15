import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// Alle Nutzdaten liegen ausschließlich lokal auf diesem Rechner.
// Standard: %APPDATA%\DataWipe (Windows) bzw. ~/.datawipe
export function resolveDataDir() {
  const fromEnv = process.env.DATAWIPE_DATA_DIR;
  const dir = fromEnv
    ? path.resolve(fromEnv)
    : process.env.APPDATA
      ? path.join(process.env.APPDATA, 'DataWipe')
      : path.join(os.homedir(), '.datawipe');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export const HOST = '127.0.0.1';
export const PORT = Number(process.env.DATAWIPE_PORT || 4747);
