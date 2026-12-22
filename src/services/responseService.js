import { logger } from '../utils/logger.js';
import { isKnownContact, registerNewContact, recordIncomingData } from './contactService.js';
import {
  getOrCreateConversation,
  setState,
  appendHistory,
  STATES
} from './conversationService.js';
import { detectIntent, mentionsIntent, INTENTS } from './intentService.js';
import { sendHybridMenu, extractInteractiveRowId } from './interactiveMenuService.js';
import { isHumanModeActive, activateHumanMode } from './humanModeService.js';
import { parseLeadData } from './leadCaptureService.js';
import { sendMessage } from '../bot/sendMessage.js';
import { withLock } from '../utils/mutex.js';

const LEAD_STATES = new Set([STATES.WORK_LEAD, STATES.PROJECT_LEAD, STATES.TECH_SUPPORT]);
import {
  getWorkMenu,
  getProjectMenu,
  getSupportMenu,
  getPersonalMenu,
  getOtherMenu
} from '../templates/menuTemplates.js';

const INTENT_TO_STATE = {
  [INTENTS.WORK]: STATES.WORK_LEAD,
  [INTENTS.PROJECT]: STATES.PROJECT_LEAD,
  [INTENTS.SUPPORT]: STATES.TECH_SUPPORT,
  [INTENTS.PERSONAL]: STATES.PERSONAL,
  [INTENTS.OTHER]: STATES.OTHER
};

const LEAD_STATE_TO_INTENT = {
  [STATES.WORK_LEAD]: INTENTS.WORK,
  [STATES.PROJECT_LEAD]: INTENTS.PROJECT,
  [STATES.TECH_SUPPORT]: INTENTS.SUPPORT
};

const STATE_TO_REPLY = {
  [STATES.WORK_LEAD]: getWorkMenu,
  [STATES.PROJECT_LEAD]: getProjectMenu,
  [STATES.TECH_SUPPORT]: getSupportMenu,
  [STATES.PERSONAL]: getPersonalMenu,
  [STATES.OTHER]: getOtherMenu
};

/**
 * Orquesta el flujo completo para un mensaje entrante ya normalizado
 * (ver bot/messageHandler.js para la extraccion desde Baileys).
 *
 * incomingMessage: {
 *   jid, phone, name, text, rawMessage, timestamp
 * }
 */
export async function handleIncomingMessage(sock, incomingMessage) {
  return withLock(`incoming:${incomingMessage.phone}`, () => processIncomingMessage(sock, incomingMessage));
}

async function processIncomingMessage(sock, incomingMessage) {
  const { jid, phone, name, text, rawMessage } = incomingMessage;

  if (await isHumanModeActive(phone)) {
    logger.info('Modo humano activo: se ignora el mensaje para respuesta automática');
    await appendHistory(phone, 'contact', text);
    return;
  }

  const known = await isKnownContact(phone);
  const recorded = await recordIncomingData(phone, text, parseLeadData);
  if (recorded.captured) logger.info({ state: recorded.state, captured: Object.keys(recorded.captured) }, 'Datos de lead capturados');

  if (!known) {
    await handleUnknownContact(sock, { jid, phone, name, text, rawMessage });
    return;
  }

  await handleKnownContact(sock, { jid, phone, name, text, rawMessage });
}

async function handleUnknownContact(sock, { jid, phone, name, text, rawMessage }) {
  await registerNewContact({ phone, name, firstMessage: text });

  const conversation = await getOrCreateConversation(phone);

  if (conversation.state === STATES.NEW_CONTACT) {
    const result = await sendHybridMenu(sock, jid, 'main', phone);
    await setState(phone, STATES.WAITING_REASON);
    logger.info({ mode: result.mode }, 'Menú principal enviado a contacto nuevo');
    return;
  }

  await processIntentDrivenReply(sock, { jid, phone, text, rawMessage });
}

async function handleKnownContact(sock, { jid, phone, text, rawMessage }) {
  const conversation = await getOrCreateConversation(phone);

  if (conversation.state === STATES.NEW_CONTACT) {
    await sendHybridMenu(sock, jid, 'main', phone);
    await setState(phone, STATES.WAITING_REASON);
    return;
  }

  await processIntentDrivenReply(sock, { jid, phone, text, rawMessage });
}

async function processIntentDrivenReply(sock, { jid, phone, text, rawMessage }) {
  const interactiveRowId = extractInteractiveRowId(rawMessage);
  const intent = detectIntent({ interactiveRowId, text });
  const { state: currentState } = await getOrCreateConversation(phone);

  // Los detalles suelen repetir palabras del tema elegido ("la aplicación da
  // error"): no reenvían la plantilla ni cambian de categoría.
  const givesDetails = LEAD_STATES.has(currentState) && !interactiveRowId && intent !== INTENTS.HUMAN &&
    (intent === INTENTS.UNKNOWN || mentionsIntent(text, LEAD_STATE_TO_INTENT[currentState]));
  if (givesDetails) {
    await sendAndLog(sock, jid, phone, 'Gracias por la información. La revisaré y te responderé personalmente.');
    return;
  }

  if (intent === INTENTS.UNKNOWN || intent === INTENTS.GREETING) {
    await sendHybridMenu(sock, jid, 'main', phone);
    return;
  }

  if (intent === INTENTS.HUMAN) {
    await activateHumanMode(phone);
    await sendAndLog(sock, jid, phone, 'Te conectaré con una persona en breve.');
    return;
  }

  const state = INTENT_TO_STATE[intent];
  if (!state) {
    await sendHybridMenu(sock, jid, 'main', phone);
    return;
  }

  await setState(phone, state);

  const replyBuilder = STATE_TO_REPLY[state];
  const reply = replyBuilder ? replyBuilder() : null;
  if (reply) {
    await sendAndLog(sock, jid, phone, reply);
  }
}

async function sendAndLog(sock, jid, phone, text) {
  await sendMessage(sock, jid, { text });
  await appendHistory(phone, 'bot', text);
}
