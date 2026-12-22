import { getInteractiveResponse } from 'baileys';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { sendMessage } from '../bot/sendMessage.js';
import { markInteractiveMenuSent } from './conversationService.js';
import { jidToPhone } from '../utils/phoneUtils.js';
import { getMainMenu } from '../templates/menuTemplates.js';

/**
 * Envia un mensaje con opciones: como botones que se tocan o, si estan
 * deshabilitados o no hay opciones, como texto. El cuerpo siempre incluye las
 * opciones numeradas, por si el telefono del receptor no muestra los botones.
 *
 * Un error de envio no confirma si hubo entrega: no se reintenta de otra forma.
 * Devuelve { mode: 'interactive' | 'fallback', text }.
 */
export async function sendOptions(sock, jid, { body, footer, options = [] }) {
  if (env.enableInteractiveMenu && options.length) {
    await sendMessage(sock, jid, { replyButtons: { body, footer, buttons: options } });
    return { mode: 'interactive', text: body };
  }
  const text = footer ? `${body}\n\n_${footer.replace('Toca una opción o responde', 'Responde')}_` : body;
  await sendMessage(sock, jid, { text });
  return { mode: 'fallback', text };
}

export async function sendMainMenu(sock, jid, { identity = jidToPhone(jid), name } = {}) {
  const result = await sendOptions(sock, jid, getMainMenu(name));
  if (result.mode === 'interactive') {
    await markInteractiveMenuSent(identity);
    logger.info('Menú interactivo enviado correctamente');
  } else {
    logger.info('Menú de texto enviado correctamente');
  }
  return result;
}

/** Id de la opcion tocada (boton, lista o plantilla), o null si fue texto. */
export function extractInteractiveRowId(message) {
  return getInteractiveResponse(message)?.id || null;
}
