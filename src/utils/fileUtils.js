import { readFile, open, mkdir, rename, unlink, stat } from 'node:fs/promises';
import { dirname, basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { logger, safeErrorFields } from './logger.js';
import { withLock } from './mutex.js';

/** Leer JSON nunca crea archivos; la inicialización es explícita. */
export function readJson(filePath) {
  return readExistingJson(filePath);
}

export function writeJson(filePath, data) {
  return withLock(filePath, () => writeJsonUnlocked(filePath, data));
}

export async function writeNewFileSynced(filePath, content) {
  const handle = await open(filePath, 'wx', 0o600);
  try {
    await handle.writeFile(content, 'utf8');
    await handle.sync();
  } finally { await handle.close(); }
}

// La creación exclusiva no reemplaza otra referencia; una interrupción puede dejarla incompleta.
export function writeNewJson(filePath, data) {
  return withLock(filePath, async () => {
    await mkdir(dirname(filePath), { recursive: true });
    await writeNewFileSynced(filePath, JSON.stringify(data, null, 2));
  });
}

export function readExistingJson(filePath) {
  return withLock(filePath, async () => {
    const raw = await readFile(filePath, 'utf8');
    if (!raw.trim()) throw new Error(`El archivo JSON está vacío: ${filePath}`);
    return JSON.parse(raw);
  });
}

async function requireFile(filePath) {
  const info = await stat(filePath, { bigint: true });
  if (!info.isFile()) throw new Error(`No es un archivo regular: ${filePath}`);
  return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
}

export function existingFileFingerprint(filePath) {
  return requireFile(filePath);
}

export function writeExistingJson(filePath, data, { expectedFingerprint, compact = false } = {}) {
  return withLock(filePath, () => writeJsonUnlocked(filePath, data, true, expectedFingerprint, compact));
}

async function writeJsonUnlocked(filePath, data, requireExisting = false, expectedFingerprint, compact = false) {
  const dir = dirname(filePath);
  const temporaryPath = join(dir, `.${basename(filePath)}.${randomUUID()}.tmp`);
  try {
    if (requireExisting) {
      const actual = await requireFile(filePath);
      if (expectedFingerprint !== undefined && actual !== expectedFingerprint) throw new Error('El archivo operativo cambió antes de escribir');
    }
    await mkdir(dir, { recursive: true });
    await writeNewFileSynced(temporaryPath, JSON.stringify(data, null, compact ? 0 : 2));
    if (requireExisting) {
      const actual = await requireFile(filePath);
      if (expectedFingerprint !== undefined && actual !== expectedFingerprint) throw new Error('El archivo operativo cambió antes de escribir');
    }
    await rename(temporaryPath, filePath);
  } catch (error) {
    await unlink(temporaryPath).catch(() => {});
    logger.error(safeErrorFields(error), 'Error escribiendo archivo JSON');
    throw error;
  }
}
