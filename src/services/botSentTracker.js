/**
 * Registra los IDs de mensajes que el bot acaba de enviar para que,
 * cuando Baileys emita el eco como `fromMe`, podamos distinguirlo
 * de una respuesta manual del propietario desde otro dispositivo
 * vinculado.
 *
 * Bounded para no crecer indefinidamente.
 */

const MAX_TRACKED = 500;
const sent = new Set();

export function trackBotSent(messageId) {
  if (!messageId) return;
  sent.add(messageId);
  if (sent.size > MAX_TRACKED) {
    const oldest = sent.values().next().value;
    sent.delete(oldest);
  }
}

export function wasSentByBot(messageId) {
  if (!messageId) return false;
  if (sent.has(messageId)) {
    sent.delete(messageId);
    return true;
  }
  return false;
}
