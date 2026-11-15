import crypto from 'node:crypto';

/** Einfache Hintergrund-Aufgaben (Scan, Versand, Abgleich) mit Fortschritt für die Oberfläche. */
const jobs = new Map();

export function startJob(type, fn) {
  const job = {
    id: crypto.randomUUID(),
    type,
    status: 'running',
    progress: 0,
    message: 'Gestartet …',
    log: [],
    result: null,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };
  const ctx = {
    update(message, progress) {
      job.message = message;
      if (typeof progress === 'number') job.progress = Math.max(0, Math.min(1, progress));
    },
    log(line) { job.log.push(line); if (job.log.length > 200) job.log.shift(); },
  };
  jobs.set(job.id, job);
  Promise.resolve()
    .then(() => fn(ctx))
    .then((result) => { job.status = 'done'; job.result = result ?? null; job.progress = 1; })
    .catch((err) => { job.status = 'error'; job.error = friendlyError(err); })
    .finally(() => {
      job.finishedAt = new Date().toISOString();
      setTimeout(() => jobs.delete(job.id), 60 * 60 * 1000).unref();
    });
  return job;
}

export function getJob(id) { return jobs.get(id) || null; }

export function runningJobs() { return [...jobs.values()].filter((j) => j.status === 'running'); }

export function friendlyError(err) {
  const msg = err?.responseText || err?.response || err?.message || String(err);
  if (err?.authenticationFailed || /auth|login|credentials|535|invalid user/i.test(msg)) {
    return `Anmeldung fehlgeschlagen – Benutzername/Passwort prüfen und ob IMAP/SMTP beim Anbieter aktiviert ist. (${msg})`;
  }
  if (/ENOTFOUND|EAI_AGAIN/i.test(msg)) return `Server nicht gefunden – Hostname prüfen. (${msg})`;
  if (/ETIMEDOUT|timeout/i.test(msg)) return `Zeitüberschreitung – Server/Port prüfen oder später erneut versuchen. (${msg})`;
  if (/ECONNREFUSED/i.test(msg)) return `Verbindung abgelehnt – Port und Verschlüsselung prüfen. (${msg})`;
  if (/certificate|self.signed|SSL|TLS/i.test(msg)) return `TLS/Zertifikatsproblem – Port/Verschlüsselung prüfen. (${msg})`;
  return msg;
}
