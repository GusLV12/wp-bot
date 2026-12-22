import { readExistingJson, writeExistingJson, existingFileFingerprint } from './fileUtils.js';
import { validateDatasetFile } from './dataSchemas.js';

// El servicio serializa todas las operaciones sobre cada caché.
export function createOperationalCache(field, pathFor, { compact = false, onSize = () => {} } = {}) {
  let cache = null;
  return {
    invalidate() { cache = null; },
    async load() {
      try {
        const path = pathFor();
        const before = await existingFileFingerprint(path);
        onSize(path, BigInt(before.split(':')[2]));
        if (cache?.path === path && cache.fingerprint === before) return cache.data;
        const data = await readExistingJson(path);
        if (!validateDatasetFile(field, data)) throw new Error(`Archivo operativo inválido: ${field}`);
        const after = await existingFileFingerprint(path);
        if (before !== after) throw new Error('El archivo operativo cambió durante la lectura');
        cache = { path, data, fingerprint: after };
        return data;
      } catch (error) { cache = null; throw error; }
    },
    async persist() {
      try {
        if (!cache || cache.path !== pathFor()) throw new Error('Caché operativa inválida');
        await writeExistingJson(cache.path, cache.data, { expectedFingerprint: cache.fingerprint, compact });
        cache = null;
      } catch (error) { cache = null; throw error; }
    }
  };
}
