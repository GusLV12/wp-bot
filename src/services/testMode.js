import { handleIncomingMessage } from './responseService.js';
import { removeContact } from './contactService.js';
import { removeConversation, markAnswered } from './conversationService.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Prueba desde el chat propio: lo que escribe el propietario se atiende como
 * si lo enviara un contacto nuevo. Usa el flujo real con un contacto ficticio,
 * que se borra al empezar y al terminar. Funciona aunque el bot este en pausa.
 */

const TEST_CONTACT = { phone: 'prueba', name: 'Prueba' };
const IDLE_MS = 30 * 60_000; // Despues, ese chat vuelve a servir para notas.
let lastUsedAt = null;

async function reset() {
  await removeContact(TEST_CONTACT.phone);
  await removeConversation(TEST_CONTACT.phone);
}

export async function startTest(now = Date.now()) {
  await reset();
  lastUsedAt = now;
  logger.info('Modo de prueba iniciado');
}

export async function stopTest() {
  lastUsedAt = null;
  await reset();
  logger.info('Modo de prueba terminado');
}

export async function isTestActive(now = Date.now()) {
  if (lastUsedAt === null) return false;
  if (now - lastUsedAt >= IDLE_MS) await stopTest();
  return lastUsedAt !== null;
}

export async function sendAsContact(sock, jid, message) {
  lastUsedAt = Date.now();
  await handleIncomingMessage(sock, { ...message, ...TEST_CONTACT, jid, simulated: true });
}

/** Equivale a que el propietario conteste a mano a ese contacto. */
export async function answerAsOwner() {
  lastUsedAt = Date.now();
  await markAnswered(TEST_CONTACT.phone, new Date(Date.now() + env.humanModeMinutes * 60_000).toISOString());
}
