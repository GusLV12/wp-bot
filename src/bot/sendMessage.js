import { trackBotSent } from '../services/botSentTracker.js';

/**
 * Wrapper unico para enviar mensajes con Baileys. Registra el ID
 * del mensaje emitido en el botSentTracker para que el handler de
 * mensajes entrantes pueda diferenciar un eco del bot de una
 * respuesta manual del propietario.
 */
export async function sendMessage(sock, jid, payload) {
  const result = await sock.sendMessage(jid, payload);
  trackBotSent(result?.key?.id);
  return result;
}
