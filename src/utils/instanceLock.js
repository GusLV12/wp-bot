import { mkdir, open, readFile, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

// Shared by bot and offline tools. A stale lock is never removed automatically.
export async function acquireInstanceLock(path) {
  await mkdir(dirname(path), { recursive: true });
  const token = randomUUID();
  let handle;
  try {
    handle = await open(path, 'wx', 0o600);
    await handle.writeFile(JSON.stringify({ pid: process.pid, token, createdAt: new Date().toISOString() }));
    await handle.close();
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => {});
      await unlink(path).catch(() => {});
    }
    if (error.code === 'EEXIST') throw new Error('El bloqueo existe: detén el bot y verifica si hay un proceso activo');
    throw error;
  }
  return async () => {
    const saved = JSON.parse(await readFile(path, 'utf8'));
    if (saved.token !== token) throw new Error('El bloqueo ya no pertenece a este proceso');
    await unlink(path);
  };
}
