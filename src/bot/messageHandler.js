import { logger, safeErrorFields } from '../utils/logger.js';
import { isGroupJid, isStatusJid, isNewsletterJid, isBroadcastJid } from '../utils/phoneUtils.js';
import { handleIncomingMessage } from '../services/responseService.js';
import { wasSentByBot } from '../services/botSentTracker.js';
import { activateHumanMode } from '../services/humanModeService.js';
import { appendHistory } from '../services/conversationService.js';
import { withLock } from '../utils/mutex.js';
import { associateIdentities, resolveIdentity } from '../services/identityService.js';
import { checkOperationalGuard } from '../config/operationalData.js';

/**
 * Extrae el texto plano de un mensaje de Baileys, soportando los
 * tipos mas comunes (texto simple, extendido, y respuestas de
 * lista/botones, cuyo texto util se ignora porque se procesan via
 * interactiveMenuService.extractInteractiveRowId en su lugar).
 */
function extractText(message) {
  const m = message.message;
  if (!m) return '';

  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.listResponseMessage?.title ||
    m.buttonsResponseMessage?.selectedDisplayText ||
    ''
  );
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
 */
export function registerMessageHandler(sock) {
  let active = true;
  const onMapping = ({ lid, pn }) => {
    return withLock('identity:dispatch', async () => { if (!active) return; await checkOperationalGuard(); return associateIdentities(lid, pn); })
      .catch((error) => logger.error(safeErrorFields(error), 'Error asociando identidad LID/PN'));
  };
  const onMessages = async ({ messages, type }) => {
    if (!active || type !== 'notify') return;

    for (const rawMessage of messages) {
      try {
        await withLock('identity:dispatch', () => active ? processMessage(sock, rawMessage) : undefined);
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

async function processMessage(sock, rawMessage) {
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
    const messageId = rawMessage.key.id;
    if (await wasSentByBot(messageId)) return;
    const phone = await resolveIdentity(sock, rawMessage.key);
    const text = extractText(rawMessage).trim();
    await withLock(`incoming:${phone}`, async () => {
      await activateHumanMode(phone);
      if (text) await appendHistory(phone, 'owner', text);
    });
    return;
  }

  const text = extractText(rawMessage).trim();
  if (!text) return; // ignorar mensajes vacios (ej. multimedia sin caption)

  const phone = await resolveIdentity(sock, rawMessage.key);
  const name = rawMessage.pushName || phone;
  const timestamp = new Date(Number(rawMessage.messageTimestamp) * 1000 || Date.now());

  logger.info({ timestamp: timestamp.toISOString() }, 'Mensaje entrante recibido');

  await handleIncomingMessage(sock, {
    jid,
    phone,
    name,
    text,
    rawMessage,
    timestamp
  });
}
