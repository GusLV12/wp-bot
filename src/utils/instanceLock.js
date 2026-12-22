import { mkdir, open, readFile, rename, stat, unlink, utimes } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * Bloqueo compartido por el bot y las herramientas. Quien lo tiene renueva su
 * fecha de modificacion; si no puede hacerlo a tiempo o descubre que ya no es
 * suyo, avisa con onLost para detenerse antes de que otro lo reemplace.
 *
 * Solo el bot retira bloqueos abandonados (recoverStale), y solo los de otro
 * bot: una herramienta interrumpida puede dejar datos que conviene revisar.
 */
export const LOCK_TIMING = {
  renewMs: 30_000,
  loseMs: 3 * 60_000, // Menor que staleMs: el dueño se detiene antes del relevo.
  staleMs: 5 * 60_000,
  observeMs: 45_000 // Mayor que renewMs: un equipo que sale de suspension alcanza a renovar.
};

function lockedError() {
  return Object.assign(new Error('El bloqueo existe: detén el bot y verifica si hay un proceso activo'), { code: 'INSTANCE_LOCKED' });
}

async function writeLock(path, content) {
  const handle = await open(path, 'wx', 0o600);
  try {
    await handle.writeFile(JSON.stringify(content));
    await handle.sync();
    await handle.close();
  } catch (error) {
    await handle.close().catch(() => {});
    await unlink(path).catch(() => {});
    throw error;
  }
}

async function inspect(path) {
  try {
    const { mtimeMs } = await stat(path);
    const { token, role } = JSON.parse(await readFile(path, 'utf8'));
    return { token, role, mtimeMs };
  } catch { return null; }
}

const isSame = (a, b) => Boolean(a && b) && a.token === b.token && a.mtimeMs === b.mtimeMs;

/** Reemplaza un bloqueo abandonado; lanza INSTANCE_LOCKED si no lo esta. */
async function replaceStaleLock(path, content, { staleMs, observeMs }, onStale) {
  const found = await inspect(path);
  if (found?.role !== 'bot' || !/^[0-9a-f-]{36}$/.test(found.token) || Date.now() - found.mtimeMs < staleMs) throw lockedError();
  onStale(observeMs);
  await sleep(observeMs);

  // Un solo proceso puede reclamar cada bloqueo abandonado.
  const claim = `${path}.${found.token}.relevo`;
  try { await writeLock(claim, content); }
  catch (error) { throw error.code === 'EEXIST' ? lockedError() : error; }
  try {
    if (!isSame(found, await inspect(path))) throw lockedError();
    await rename(claim, path);
  } catch (error) {
    await unlink(claim).catch(() => {});
    throw error;
  }
}

export async function acquireInstanceLock(path, {
  role = 'tool', recoverStale = false, timing = LOCK_TIMING, onStale = () => {},
  onLost = () => { console.error('Se perdió el bloqueo de instancia; el proceso se detiene'); process.exit(1); }
} = {}) {
  await mkdir(dirname(path), { recursive: true });
  const token = randomUUID();
  const content = { pid: process.pid, token, role, createdAt: new Date().toISOString() };
  try { await writeLock(path, content); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (!recoverStale) throw lockedError();
    await replaceStaleLock(path, content, timing, onStale);
  }

  let active = true;
  let renewing = false;
  let renewedAt = Date.now();
  const lose = () => {
    if (!active) return;
    active = false;
    clearInterval(timer);
    onLost();
  };
  const renew = async () => {
    if (renewing) {
      if (Date.now() - renewedAt >= timing.loseMs) lose();
      return;
    }
    renewing = true;
    try {
      const saved = JSON.parse(await readFile(path, 'utf8'));
      if (saved.token !== token) return lose();
      const now = new Date();
      if (active) await utimes(path, now, now);
      renewedAt = now.getTime();
    } catch {
      // Un fallo pasajero del almacenamiento no detiene el proceso de inmediato.
      if (Date.now() - renewedAt >= timing.loseMs) lose();
    } finally { renewing = false; }
  };
  const timer = setInterval(renew, timing.renewMs);
  timer.unref();

  return async () => {
    const saved = JSON.parse(await readFile(path, 'utf8'));
    if (saved.token !== token) throw new Error('El bloqueo ya no pertenece a este proceso');
    active = false;
    clearInterval(timer);
    await unlink(path);
  };
}
