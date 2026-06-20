import { logger } from '../utils/logger.js';
import { isKnownContact, addKnownContact, getOrCreateUnknownContact } from './contactService.js';
import {
  getOrCreateConversation,
  setState,
  appendHistory,
  STATES
} from './conversationService.js';
import { detectIntent, INTENTS } from './intentService.js';
import { sendHybridMenu, extractInteractiveRowId } from './interactiveMenuService.js';
import { isHumanModeActive } from './humanModeService.js';
import { captureLeadData } from './leadCaptureService.js';
import { sendMessage } from '../bot/sendMessage.js';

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
  const { jid, phone, name, text, rawMessage } = incomingMessage;

  if (isHumanModeActive(phone)) {
    logger.info({ phone }, 'Modo humano activo: se ignora el mensaje para respuesta automática');
    await appendHistory(phone, 'contact', text);
    return;
  }

  const known = await isKnownContact(phone);
  await appendHistory(phone, 'contact', text);

  const conversationBefore = await getOrCreateConversation(phone);
  if (LEAD_STATES.has(conversationBefore.state)) {
    await captureLeadData(phone, conversationBefore.state, text);
  }

  if (!known) {
    await handleUnknownContact(sock, { jid, phone, name, text, rawMessage });
    return;
  }

  await handleKnownContact(sock, { jid, phone, name, text, rawMessage });
}

async function handleUnknownContact(sock, { jid, phone, name, text, rawMessage }) {
  await getOrCreateUnknownContact({ phone, name, firstMessage: text });
  await addKnownContact({ phone, name });

  const conversation = await getOrCreateConversation(phone);

  if (conversation.state === STATES.NEW_CONTACT) {
    await setState(phone, STATES.WAITING_REASON);
    const result = await sendHybridMenu(sock, jid, 'main');
    logger.info({ phone, mode: result.mode }, 'Menú principal enviado a contacto nuevo');
    return;
  }

  await processIntentDrivenReply(sock, { jid, phone, text, rawMessage });
}

async function handleKnownContact(sock, { jid, phone, text, rawMessage }) {
  const conversation = await getOrCreateConversation(phone);

  if (conversation.state === STATES.NEW_CONTACT) {
    await setState(phone, STATES.WAITING_REASON);
    await sendHybridMenu(sock, jid, 'main');
    return;
  }

  await processIntentDrivenReply(sock, { jid, phone, text, rawMessage });
}

async function processIntentDrivenReply(sock, { jid, phone, text, rawMessage }) {
  const interactiveRowId = extractInteractiveRowId(rawMessage);
  const intent = detectIntent({ interactiveRowId, text });

  if (intent === INTENTS.UNKNOWN || intent === INTENTS.GREETING) {
    await sendHybridMenu(sock, jid, 'main');
    return;
  }

  if (intent === INTENTS.HUMAN) {
    await setState(phone, STATES.HUMAN_MODE);
    await sendAndLog(sock, jid, phone, 'Te conectaré con una persona en breve.');
    return;
  }

  const state = INTENT_TO_STATE[intent];
  if (!state) {
    await sendHybridMenu(sock, jid, 'main');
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
