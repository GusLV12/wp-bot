import { generateMessageIDV2 } from 'baileys';
import { trackBotSent } from '../services/botSentTracker.js';
import { checkOperationalGuard } from '../config/operationalData.js';

/**
 * Wrapper unico para enviar mensajes con Baileys. Reserva el ID
 * antes de enviarlo para que el handler de
 * mensajes entrantes pueda diferenciar un eco del bot de una
 * respuesta manual del propietario.
 */
export async function sendMessage(sock, jid, payload) {
  await checkOperationalGuard();
  const messageId = generateMessageIDV2(sock.user?.id);
  await trackBotSent(messageId);
  return sock.sendMessage(jid, payload, { messageId });
}
