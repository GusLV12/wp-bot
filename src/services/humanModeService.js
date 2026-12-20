import { env } from '../config/env.js';
import { setHumanMode, getHumanModeActive, clearHumanMode } from './conversationService.js';
import { logger } from '../utils/logger.js';

// La fecha de expiración se guarda con la conversación para sobrevivir reinicios.
export async function activateHumanMode(phone) {
  const until = new Date(Date.now() + env.humanModeMinutes * 60_000).toISOString();
  await setHumanMode(phone, until);
  logger.info('Modo humano activado');
}

export function isHumanModeActive(phone) {
  return getHumanModeActive(phone);
}

export function deactivateHumanMode(phone) {
  return clearHumanMode(phone);
}
