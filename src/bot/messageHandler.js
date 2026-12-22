import { logger, safeErrorFields } from '../utils/logger.js';
import { isGroupJid, isStatusJid, isNewsletterJid, isBroadcastJid } from '../utils/phoneUtils.js';
import { handleIncomingMessage } from '../services/responseService.js';
import { wasSentByBot } from '../services/botSentTracker.js';
import { reserveMessage, completeMessage, getConversation, appendHistory } from '../services/conversationService.js';
import { createMessageGrouper, joinTexts } from '../services/messageGrouper.js';
import { isFlowOption, belongsToStep } from '../services/flowService.js';
import { extractInteractiveRowId } from '../services/interactiveMenuService.js';
import { env } from '../config/env.js';
import { withLock } from '../utils/mutex.js';
import { associateIdentities, resolveIdentity, getLinkedPhone } from '../services/identityService.js';
import { handleOwnerMessage, isOwnChat } from '../services/ownerCommands.js';
import { isIgnoredContact, isOwnerPhone } from '../services/ignoredContacts.js';
import { isSavedContact } from '../services/savedContacts.js';
import { checkOperationalGuard } from '../config/operationalData.js';
import { normalizeMessageContent, getInteractiveResponse } from 'baileys';

const NON_MANUAL_CONTENT = new Set([
  'protocolMessage', 'reactionMessage', 'encReactionMessage', 'pollUpdateMessage',
  'senderKeyDistributionMessage', 'messageContextInfo', 'deviceSentMessage'
]);

function unwrapManualContent(message) {
  let content = message;
  for (let i = 0; i < 5; i++) {
    content = normalizeMessageContent(content);
    if (!content || typeof content !== 'object' || Array.isArray(content)) return null;
    if (!content.deviceSentMessage?.message) return content;
    content = content.deviceSentMessage.message;
  }
  return null;
}

function hasManualContent(content) {
  if (!content) return false;
  return Object.entries(content).some(([key, value]) => {
    if (value == null || NON_MANUAL_CONTENT.has(key)) return false;
    if (key === 'conversation') return typeof value === 'string' && value.trim().length > 0;
    return key.endsWith('Message') && typeof value === 'object' && !Array.isArray(value);
  });
}

/**
 * Extrae el texto plano de un mensaje de Baileys, soportando los
 * tipos mas comunes: texto simple, extendido, pies de foto y el texto
 * del boton u opcion que toco el contacto.
 */
function extractText(message) {
  const m = message.message;
  if (!m) return '';

  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.listResponseMessage?.title ||
    getInteractiveResponse(message)?.text ||
    ''
  );
}

const MEDIA_LABELS = {
  imageMessage: '[Imagen]', videoMessage: '[Video]', ptvMessage: '[Video]', audioMessage: '[Audio]',
  documentMessage: '[Documento]', locationMessage: '[Ubicación]', contactMessage: '[Contacto]', contactsArrayMessage: '[Contactos]'
};

/** Etiqueta de un archivo sin texto. El archivo no se descarga: queda en el chat. */
function getMediaLabel(content) {
  const type = Object.keys(MEDIA_LABELS).find((key) => content?.[key]);
  return type ? MEDIA_LABELS[type] : '';
}

/**
 * Marca temporal del arranque del proceso. Cualquier mensaje cuyo
 * messageTimestamp sea anterior a esto es backlog/history sync que
 * Baileys entrega al conectar (mensajes que el propietario envio o
 * recibio antes de que el bot estuviera vivo). Procesar ese backlog
 * como si fuera nuevo causaria:
 *   - activar modo humano para cada mensaje fromMe del pasado
 *   - reenviar el menu a contactos viejos
 *   - responder con horas/dias de retraso
 * Por eso lo descartamos.
 */
const BOT_STARTED_AT = Math.floor(Date.now() / 1000) * 1000;

/**
 * Registra el listener principal de mensajes entrantes. Aplica todos
 * los filtros obligatorios (grupos, canales, estados, mensajes propios,
 * mensajes vacios, backlog historico) antes de delegar al responseService.
 * `groupMs` es la espera para juntar mensajes seguidos; 0 atiende cada uno.
 */
export function registerMessageHandler(sock, { groupMs = 0 } = {}) {
  let active = true;
  latestSock = sock;
  const onMapping = ({ lid, pn }) => {
    return withLock('identity:dispatch', async () => { if (!active) return; await checkOperationalGuard(); return associateIdentities(lid, pn); })
      .catch((error) => logger.error(safeErrorFields(error), 'Error asociando identidad LID/PN'));
  };
  const onMessages = async ({ messages, type }) => {
    if (!active || type !== 'notify') return;

    for (const rawMessage of messages) {
      try {
        await withLock('identity:dispatch', () => active ? processMessage(sock, rawMessage, groupMs) : undefined);
      } catch (error) {
        logger.error(safeErrorFields(error), 'Error procesando mensaje entrante');
      }
    }
  };
  sock.ev.on('lid-mapping.update', onMapping);
  sock.ev.on('messages.upsert', onMessages);
  return () => {
    active = false;
    sock.ev.off('lid-mapping.update', onMapping);
    sock.ev.off('messages.upsert', onMessages);
  };
}

async function getIdentifiers(key, phone) {
  return [phone, key.remoteJid, key.remoteJidAlt, await getLinkedPhone(phone)];
}

// Una reconexion durante la espera cambia el socket: se responde por el vigente.
let latestSock = null;
let grouper = null;

function getGrouper(waitMs) {
  grouper ||= createMessageGrouper({
    waitMs,
    onReady: (_, items) => withLock('identity:dispatch', async () => {
      await checkOperationalGuard();
      await respond(latestSock, items);
    }).catch((error) => logger.error(safeErrorFields(error), 'Error procesando mensajes seguidos'))
  });
  return grouper;
}

/** Atiende lo que aun esperaba mas mensajes; se usa al cerrar el bot. */
export async function flushGroupedMessages() {
  await grouper?.flushAll();
}

async function respond(sock, items) {
  const { message } = items.at(-1);
  const text = items.length > 1 ? joinTexts(items.map((item) => item.message.text)) : message.text;
  await handleIncomingMessage(sock, { ...message, text });
  await completeAll(items);
}

async function completeAll(items) {
  for (const { message, receipt } of items) await completeMessage(message.phone, receipt.key, receipt.fingerprint);
}

/** Un boton o un archivo se atiende al momento, despues de lo que ya esperaba. */
async function respondNow(sock, item, waiting, rowId) {
  if (waiting.length) {
    try {
      const { phone } = item.message;
      const { state, flow } = await getConversation(phone);
      // "mmm" y enseguida el boton: la respuesta a la pregunta es el boton.
      if (Number.isInteger(flow?.step) && isFlowOption(rowId) && belongsToStep(state, flow, rowId)) {
        await appendHistory(phone, 'contact', joinTexts(waiting.map(({ message }) => message.text)));
        await completeAll(waiting);
      } else {
        await respond(sock, waiting);
      }
    } catch (error) {
      logger.error(safeErrorFields(error), 'Error procesando mensajes seguidos');
    }
  }
  await respond(sock, [item]);
}

async function processMessage(sock, rawMessage, groupMs) {
  const jid = rawMessage.key?.remoteJid;

  if (!jid) return;
  if (isGroupJid(jid)) return;
  if (isStatusJid(jid)) return;
  if (isNewsletterJid(jid)) return;
  if (isBroadcastJid(jid)) return;

  const messageTimestampMs = Number(rawMessage.messageTimestamp) * 1000;
  if (messageTimestampMs && messageTimestampMs < BOT_STARTED_AT) {
    return;
  }
  await checkOperationalGuard();

  if (rawMessage.key?.fromMe) {
    const content = unwrapManualContent(rawMessage.message);
    if (!hasManualContent(content)) return;
    const messageId = rawMessage.key.id;
    if (await wasSentByBot(messageId)) return;
    if (isOwnChat(sock, rawMessage.key)) return handleOwnerMessage(sock, jid, extractText({ message: content }).trim(), { mediaLabel: getMediaLabel(content), message: content });
    const phone = await resolveIdentity(sock, rawMessage.key);
    const identifiers = await getIdentifiers(rawMessage.key, phone);
    if (isIgnoredContact(identifiers)) return;
    // Si lo guardaste despues de atenderlo, contestarle aun debe quitarlo de pendientes.
    if (await isSavedContact(identifiers) && !await getConversation(phone)) return;
    const extracted = extractText({ message: content });
    const text = typeof extracted === 'string' ? extracted.trim() : '';
    await withLock(`incoming:${phone}`, async () => {
      const result = await reserveMessage(phone, { id: messageId, kind: 'manual', text,
        selection: Object.keys(content).sort().join(','), until: new Date(Date.now() + env.humanModeMinutes * 60_000).toISOString() });
      if (result.status === 'conflict' || result.status === 'missing-id') logger.warn('Intervención manual requiere revisión por ID ambiguo o ausente');
    });
    return;
  }

  // Los chats con mensajes temporales envuelven el contenido.
  const message = { ...rawMessage, message: normalizeMessageContent(rawMessage.message) };
  const written = extractText(message).trim();
  const text = written || getMediaLabel(message.message);
  if (!text) return; // stickers, reacciones y avisos del sistema

  const phone = await resolveIdentity(sock, rawMessage.key);
  // Antes de guardar nada: de un contacto ignorado no se conserva el mensaje.
  const identifiers = await getIdentifiers(rawMessage.key, phone);
  if (isOwnerPhone(identifiers)) return handleOwnerMessage(sock, jid, written, { mediaLabel: getMediaLabel(message.message), message: message.message });
  if (isIgnoredContact(identifiers) || await isSavedContact(identifiers)) return;
  const name = rawMessage.pushName || phone;
  const timestamp = new Date(Number(rawMessage.messageTimestamp) * 1000 || Date.now());

  logger.info({ timestamp: timestamp.toISOString() }, 'Mensaje entrante recibido');

  const rowId = extractInteractiveRowId(message);
  const receipt = await reserveMessage(phone, { id: rawMessage.key.id, kind: 'incoming', text, selection: rowId });
  if (receipt.status !== 'reserved') {
    if (receipt.status !== 'duplicate') logger.warn('Mensaje requiere revisión por ID ambiguo o ausente');
    return;
  }

  const item = { message: { jid, phone, name, text, media: !written, rawMessage: message, timestamp }, receipt };
  if (!groupMs) return respond(sock, [item]);
  if (rowId || !written) return respondNow(sock, item, getGrouper(groupMs).take(phone), rowId);
  getGrouper(groupMs).add(phone, item);
}
