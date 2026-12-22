import { logger } from '../utils/logger.js';
import { isKnownContact, registerNewContact, recordIncomingData, updateContactLeadData } from './contactService.js';
import { getOrCreateConversation, setFlow, appendHistory, STATES } from './conversationService.js';
import { detectIntent, mentionsIntent, isPlainGreeting, INTENTS } from './intentService.js';
import { sendMainMenu, sendOptions, extractInteractiveRowId } from './interactiveMenuService.js';
import { isHumanModeActive, activateHumanMode } from './humanModeService.js';
import { parseLeadData } from './leadCaptureService.js';
import { notifyOwner } from './ownerNotifier.js';
import {
  hasFlow, isExpired, startFlow, closeFlow, answerFlow, buildQuestion, isFlowOption, belongsToStep, summaryLines
} from './flowService.js';
import { FLOWS } from '../templates/flowTemplates.js';
import { getFlowIntro, getClosing, getExtraInfoReply, getHumanReply } from '../templates/menuTemplates.js';
import { sendMessage } from '../bot/sendMessage.js';
import { withLock } from '../utils/mutex.js';
import { normalizeText } from '../utils/normalizeText.js';

const INTENT_TO_STATE = {
  [INTENTS.WORK]: STATES.WORK_LEAD,
  [INTENTS.PROJECT]: STATES.PROJECT_LEAD,
  [INTENTS.SUPPORT]: STATES.TECH_SUPPORT,
  [INTENTS.PERSONAL]: STATES.PERSONAL,
  [INTENTS.OTHER]: STATES.OTHER
};

const STATE_TO_INTENT = Object.fromEntries(Object.entries(INTENT_TO_STATE).map(([intent, state]) => [state, intent]));
const MENU_COMMANDS = new Set(['menu', 'inicio', 'volver', 'cancelar']);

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

async function processIncomingMessage(sock, message) {
  const { phone, name, text, rawMessage } = message;

  if (await isHumanModeActive(phone)) {
    logger.info('Modo humano activo: se ignora el mensaje para respuesta automática');
    await appendHistory(phone, 'contact', text);
    return;
  }

  const known = await isKnownContact(phone);
  const recorded = await recordIncomingData(phone, text, parseLeadData);
  if (recorded.captured) logger.info({ state: recorded.state, captured: Object.keys(recorded.captured) }, 'Datos de lead capturados');
  if (!known) await registerNewContact({ phone, name, firstMessage: text });

  const context = { ...message, sock, rowId: extractInteractiveRowId(rawMessage) };
  const { state, flow = null } = await getOrCreateConversation(phone);

  if (state === STATES.NEW_CONTACT) return showMenu(context);

  const command = normalizeText(text);
  if (!context.rowId && MENU_COMMANDS.has(command)) return showMenu(context);

  const intent = detectIntent({ interactiveRowId: context.rowId, text });
  const asking = Boolean(flow) && flow.step !== 'done' && !isExpired(flow);
  // En medio de una pregunta, un "5" es una respuesta y no la opcion del menu.
  const wantsHuman = intent === INTENTS.HUMAN && (!asking || context.rowId || mentionsIntent(text, INTENTS.HUMAN));
  if (wantsHuman) return requestHuman(context, state, flow);

  if (asking) return continueFlow(context, state, flow, intent);
  // Un boton de preguntas ya cerradas no aporta nada nuevo.
  if (flow && isFlowOption(context.rowId)) return;

  if (givesExtraInfo(context, state, flow, intent)) {
    // Se agradece una sola vez: despues basta con guardar los mensajes.
    if (flow?.acked) return logger.info('Información adicional guardada sin responder');
    await reply(context, getExtraInfoReply());
    return setFlow(phone, state, closeFlow(flow));
  }

  if (INTENT_TO_STATE[intent]) return beginFlow(context, INTENT_TO_STATE[intent]);
  return showMenu(context);
}

function givesExtraInfo({ rowId, text }, state, flow, intent) {
  if (!hasFlow(state) || rowId || (flow && isExpired(flow))) return false;
  return intent === INTENTS.UNKNOWN || mentionsIntent(text, STATE_TO_INTENT[state]);
}

// En todos los casos se envia antes de guardar: si el envio falla, el
// siguiente mensaje repite el mismo paso en lugar de saltarselo.

async function showMenu({ sock, jid, phone, name }) {
  const { text } = await sendMainMenu(sock, jid, { identity: phone, name });
  await setFlow(phone, STATES.WAITING_REASON, null);
  await appendHistory(phone, 'bot', text);
}

async function beginFlow(context, state) {
  const flow = startFlow();
  await ask(context, state, flow, `${getFlowIntro(state)}\n\n`);
}

async function continueFlow(context, state, flow, intent) {
  const { rowId, text } = context;
  if (rowId && !isFlowOption(rowId) && INTENT_TO_STATE[intent]) return beginFlow(context, INTENT_TO_STATE[intent]);
  if ((rowId && !belongsToStep(state, flow, rowId)) || (!rowId && isPlainGreeting(text))) return ask(context, state, flow);

  const next = answerFlow(state, flow, { text, rowId });
  if (next.step === 'done') return finishFlow(context, state, next);
  return ask(context, state, next);
}

async function finishFlow(context, state, flow) {
  const { sock, phone, name } = context;
  await reply(context, getClosing(state));
  await setFlow(phone, state, flow);
  await updateContactLeadData(phone, { ...flow.answers, category: state });
  await notifyOwner(sock, { title: `Nueva solicitud: ${FLOWS[state].title}`, name, phone, detail: summaryLines(state, flow.answers) });
}

async function requestHuman(context, state, flow) {
  const { sock, phone, name } = context;
  await activateHumanMode(phone);
  await reply(context, getHumanReply());
  const pending = hasFlow(state) && flow && flow.step !== 'done' ? summaryLines(state, flow.answers) : '';
  await notifyOwner(sock, { title: 'Quieren hablar contigo', name, phone, detail: pending });
}

async function ask({ sock, jid, phone }, state, flow, intro = '') {
  const question = buildQuestion(state, flow);
  const { text } = await sendOptions(sock, jid, { ...question, body: intro + question.body });
  await setFlow(phone, state, flow);
  await appendHistory(phone, 'bot', text);
}

async function reply({ sock, jid, phone }, text) {
  await sendMessage(sock, jid, { text });
  await appendHistory(phone, 'bot', text);
}
