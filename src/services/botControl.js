import { readFile } from 'node:fs/promises';
import { env } from '../config/env.js';
import { writeJson } from '../utils/fileUtils.js';
import { nowIso } from '../utils/dateUtils.js';
import { logger, safeErrorFields } from '../utils/logger.js';

/**
 * Pausa general del bot. Se guarda en disco para que un reinicio no vuelva a
 * activar las respuestas. Sin archivo, el bot esta activo; si el archivo no se
 * puede leer, se considera en pausa: es preferible callar a responder de mas.
 */
let paused = null;

export async function isBotPaused() {
  if (paused !== null) return paused;
  try {
    const data = JSON.parse(await readFile(env.botControlFile, 'utf8'));
    if (typeof data?.paused !== 'boolean') throw new Error('Formato inválido');
    paused = data.paused;
  } catch (error) {
    paused = error.code !== 'ENOENT';
    if (paused) logger.error(safeErrorFields(error), 'No se pudo leer el estado de pausa: el bot queda en pausa');
  }
  return paused;
}

export async function setBotPaused(value) {
  await writeJson(env.botControlFile, { paused: value, updatedAt: nowIso() });
  paused = value;
  logger.info(value ? 'Bot en pausa por el propietario' : 'Bot activado por el propietario');
}
