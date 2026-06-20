import { env } from '../config/env.js';
import { minutesBetween, nowIso } from '../utils/dateUtils.js';
import { logger } from '../utils/logger.js';

/**
 * Modo humano: cuando el propietario responde manualmente a un
 * contacto desde su propio WhatsApp, el bot debe suspender respuestas
 * automaticas para ese contacto durante un periodo configurable
 * (HUMAN_MODE_MINUTES, por defecto 30 minutos).
 *
 * Implementado en memoria porque es estado efimero por naturaleza;
 * si el proceso se reinicia, el modo humano se reinicia tambien,
 * lo cual es aceptable para este caso de uso.
 */

const humanModeMap = new Map(); // phone -> ISOString de activacion

export function activateHumanMode(phone) {
  humanModeMap.set(phone, nowIso());
  logger.info({ phone }, 'Modo humano activado: respuestas automáticas suspendidas');
}

export function isHumanModeActive(phone) {
  const activatedAt = humanModeMap.get(phone);
  if (!activatedAt) return false;

  const elapsed = minutesBetween(activatedAt);
  if (elapsed >= env.humanModeMinutes) {
    humanModeMap.delete(phone);
    logger.info({ phone }, 'Modo humano expirado: respuestas automáticas reactivadas');
    return false;
  }

  return true;
}

export function deactivateHumanMode(phone) {
  humanModeMap.delete(phone);
}
