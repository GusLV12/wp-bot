import { logger } from '../utils/logger.js';
import { jidToPhone, isGroupJid, isStatusJid, isNewsletterJid, isBroadcastJid } from '../utils/phoneUtils.js';
import { handleIncomingMessage } from '../services/responseService.js';
import { wasSentByBot } from '../services/botSentTracker.js';
import { activateHumanMode } from '../services/humanModeService.js';
import { appendHistory } from '../services/conversationService.js';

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
const BOT_STARTED_AT = Date.now();

/**
 * Registra el listener principal de mensajes entrantes. Aplica todos
 * los filtros obligatorios (grupos, canales, estados, mensajes propios,
 * mensajes vacios, backlog historico) antes de delegar al responseService.
 */
export function registerMessageHandler(sock) {
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const rawMessage of messages) {
      try {
        await processMessage(sock, rawMessage);
      } catch (error) {
        logger.error({ error: error.message }, 'Error procesando mensaje entrante');
      }
    }
  });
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

  if (rawMessage.key?.fromMe) {
    const messageId = rawMessage.key.id;
    if (wasSentByBot(messageId)) return; // eco de un mensaje enviado por el bot
    const phone = jidToPhone(jid);
    const text = extractText(rawMessage).trim();
    activateHumanMode(phone);
    if (text) await appendHistory(phone, 'owner', text);
    return;
  }

  const text = extractText(rawMessage).trim();
  if (!text) return; // ignorar mensajes vacios (ej. multimedia sin caption)

  const phone = jidToPhone(jid);
  const name = rawMessage.pushName || phone;
  const timestamp = new Date(Number(rawMessage.messageTimestamp) * 1000 || Date.now());

  logger.info({ phone, name, text, timestamp: timestamp.toISOString() }, 'Mensaje entrante recibido');

  await handleIncomingMessage(sock, {
    jid,
    phone,
    name,
    text,
    rawMessage,
    timestamp
  });
}
