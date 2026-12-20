import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { env } from '../config/env.js';
import { acquireInstanceLock } from '../utils/instanceLock.js';
import { initializeOperationalData } from '../config/operationalData.js';

async function main() {
  const args = process.argv.slice(2);
  const mode = args.includes('--new') ? 'new' : args.includes('--adopt') ? 'adopt' : null;
  if (!mode || args.some((arg) => !['--new', '--adopt', '--create-missing'].includes(arg)) || new Set(args).size !== args.length ||
      (args.includes('--new') && args.includes('--adopt')) || (mode === 'new' && args.includes('--create-missing'))) {
    throw new Error('Uso: pnpm init-data --new | --adopt [--create-missing]');
  }
  const release = await acquireInstanceLock(env.instanceLockFile);
  try {
    await initializeOperationalData(env, { mode, createMissing: args.includes('--create-missing') });
    console.log('Datos inicializados. Conserva juntos el marcador, la referencia y los archivos activos.');
  } finally { await release(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(`Inicialización no completada: ${error.message}`); process.exitCode = 1; });
}
