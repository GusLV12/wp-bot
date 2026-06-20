import { readFile, writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import { dirname } from 'path';
import { logger } from './logger.js';
import { withLock } from './mutex.js';

/**
 * Lee un archivo JSON. Si no existe, lo crea con el valor por defecto
 * y lo retorna. Pensado como capa de persistencia simple que en el
 * futuro puede sustituirse por SQLite/PostgreSQL sin cambiar el
 * contrato de los servicios que la consumen (ver README).
 */
export function readJson(filePath, defaultValue) {
  return withLock(filePath, async () => {
    try {
      if (!existsSync(filePath)) {
        await writeJsonUnlocked(filePath, defaultValue);
        return defaultValue;
      }
      const raw = await readFile(filePath, 'utf-8');
      if (!raw.trim()) return defaultValue;
      return JSON.parse(raw);
    } catch (error) {
      logger.error({ error: error.message, filePath }, 'Error leyendo archivo JSON');
      return defaultValue;
    }
  });
}

export function writeJson(filePath, data) {
  return withLock(filePath, () => writeJsonUnlocked(filePath, data));
}

async function writeJsonUnlocked(filePath, data) {
  try {
    const dir = dirname(filePath);
    if (!existsSync(dir)) {
      await mkdir(dir, { recursive: true });
    }
    await writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
  } catch (error) {
    logger.error({ error: error.message, filePath }, 'Error escribiendo archivo JSON');
  }
}
