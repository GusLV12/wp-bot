import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { env } from '../config/env.js';
import { assertOperationalDataset } from '../config/operationalData.js';
import { acquireInstanceLock } from '../utils/instanceLock.js';
import { recoverContactTransaction } from '../services/contactTransaction.js';

async function main() {
  if (process.argv.length !== 2) throw new Error('Uso: pnpm recover-operation');
  const release = await acquireInstanceLock(env.instanceLockFile);
  try {
    await assertOperationalDataset(env, { allowPending: true });
    const recovered = await recoverContactTransaction(env);
    await assertOperationalDataset(env);
    console.log(recovered ? 'Transacción operativa recuperada.' : 'No hay transacciones operativas pendientes.');
  } finally { await release(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(`Recuperación no completada: ${error.message}`); process.exitCode = 1; });
}
