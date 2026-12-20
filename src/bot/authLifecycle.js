import { withLock } from '../utils/mutex.js';

// Coordina la carga de una sesión y los guardados explícitos de sus credenciales.
export function createAuthLifecycle(createClient) {
  let generation = 0;
  const lock = 'service:whatsapp-auth-lifecycle';
  return () => withLock(lock, async () => {
    const current = ++generation;
    const client = await createClient();
    return {
      ...client,
      saveCreds: () => withLock(lock, async () => {
        if (current !== generation) throw new Error('Actualización tardía de sesión de un socket anterior');
        await client.saveCreds();
      })
    };
  });
}
