import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Placeholder de integracion de IA.
 *
 * Esta version del asistente NO usa IA: la deteccion de intenciones
 * es 100% basada en reglas (ver intentService.js). Este servicio existe
 * para que, en una version futura, sea el unico punto de cambio.
 *
 * Integraciones previstas (ver .env.example -> AI_PROVIDER):
 * - "ollama": modelo local via OLLAMA_BASE_URL
 * - "openai": OPENAI_API_KEY
 * - "azure-openai": AZURE_OPENAI_KEY + AZURE_OPENAI_ENDPOINT
 * - "gemini": GEMINI_API_KEY
 *
 * Para activarla en el futuro:
 * 1. Implementar generateReply()/classifyIntent() abajo, llamando al
 *    proveedor configurado en AI_PROVIDER.
 * 2. Llamar a estas funciones desde responseService.js o intentService.js
 *    como una capa adicional, sin romper el flujo basado en reglas
 *    (por ejemplo, usarla solo cuando intentService devuelva UNKNOWN).
 */

export async function isAiEnabled() {
  return env.aiProvider !== 'none';
}

export async function classifyIntent(_messageText) {
  logger.debug('aiService.classifyIntent llamado, pero la IA no esta habilitada en esta version');
  return null;
}

export async function generateReply(_context) {
  logger.debug('aiService.generateReply llamado, pero la IA no esta habilitada en esta version');
  return null;
}
