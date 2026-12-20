import { readFile } from 'node:fs/promises';
import { dirname, join, basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { assertOperationalDataset } from '../config/operationalData.js';
import { acquireInstanceLock } from '../utils/instanceLock.js';
import { writeExistingJson, writeNewFileSynced } from '../utils/fileUtils.js';
import { createEchoStore, listEchoRecords, isEchoDescriptor } from '../services/echoFileStore.js';

export async function migrateEchoIds(config = env, hooks = {}) {
  const release = await acquireInstanceLock(config.instanceLockFile);
  try {
    const current = { ...config };
    await assertOperationalDataset(current);
    const path = current.botSentFile;
    const original = await readFile(path, 'utf8');
    const ids = JSON.parse(original);
    if (isEchoDescriptor(ids)) throw new Error('El registro ya fue migrado');
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !id)) throw new Error('Registro de ecos inválido');
    const backup = join(dirname(path), `${basename(path)}.antes-${randomUUID()}.json`);
    await writeNewFileSynced(backup, original);
    const descriptor = await createEchoStore(path, ids);
    const expected = [...new Set(ids)].sort();
    const actual = await listEchoRecords(path, descriptor);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error('La migración no conserva todos los IDs');
    if (hooks.beforeCommit) await hooks.beforeCommit();
    if (await readFile(path, 'utf8') !== original) throw new Error('El registro original cambió durante la migración');
    await writeExistingJson(path, descriptor);
    if (hooks.afterCommit) await hooks.afterCommit();
    return { backup, count: expected.length };
  } finally { await release(); }
}

async function main() {
  if (process.argv.length !== 2) throw new Error('Uso: pnpm migrate-ids');
  const result = await migrateEchoIds();
  console.log(`Migración preparada y activada para ${result.count} IDs. Copia original: ${result.backup}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(`Migración no completada: ${error.message}`); process.exitCode = 1; });
}
