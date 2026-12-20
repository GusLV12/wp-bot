import { env } from '../config/env.js';
import { logger, safeErrorFields } from '../utils/logger.js';
import { sendMessage } from '../bot/sendMessage.js';
import { markInteractiveMenuSent } from './conversationService.js';
import { jidToPhone } from '../utils/phoneUtils.js';
import {
  getMainInteractiveMenu,
  getWorkInteractiveMenu,
  getProjectInteractiveMenu,
  getSupportInteractiveMenu
} from '../templates/interactiveMenuTemplates.js';
import {
  getMainMenu,
  getWorkMenu,
  getProjectMenu,
  getSupportMenu
} from '../templates/menuTemplates.js';

/**
 * Servicio dedicado a los menus interactivos clickeables (listas de
 * WhatsApp) con alternativa de texto plano.
 *
 * Baileys puede enviar mensajes de tipo "list message", pero el
 * soporte real depende de la version de WhatsApp del receptor: en
 * algunos dispositivos el mensaje llega vacio, no se renderiza, o el
 * envio falla directamente. Un error de envío no confirma si hubo entrega,
 * por lo que no se reenvía automáticamente una alternativa de texto.
 */

const MENU_BUILDERS = {
  main: { interactive: getMainInteractiveMenu, fallback: getMainMenu },
  work: { interactive: getWorkInteractiveMenu, fallback: getWorkMenu },
  project: { interactive: getProjectInteractiveMenu, fallback: getProjectMenu },
  support: { interactive: getSupportInteractiveMenu, fallback: getSupportMenu }
};

/**
 * Envia un menu hibrido: intenta primero la version interactiva
 * (lista clickeable) y, si no se puede construir o esta deshabilitada, envia el
 * fallback de texto plano. Retorna { mode: 'interactive' | 'fallback' }.
 */
export async function sendHybridMenu(sock, jid, menuKey, identity = jidToPhone(jid)) {
  const builder = MENU_BUILDERS[menuKey];
  if (!builder) {
    throw new Error(`Menu desconocido: ${menuKey}`);
  }

  if (env.enableInteractiveMenu) {
    let interactivePayload;
    try {
      interactivePayload = builder.interactive();
    } catch (error) {
      logger.warn({ menuKey, ...safeErrorFields(error) }, 'No se pudo preparar el menú interactivo; usando texto');
    }
    if (interactivePayload) {
      await sendMessage(sock, jid, interactivePayload);
      await markInteractiveMenuSent(identity);
      logger.info({ menuKey }, 'Menú interactivo enviado correctamente');
      return { mode: 'interactive' };
    }
  } else {
    logger.debug({ menuKey }, 'Menú interactivo deshabilitado por configuración, usando fallback de texto');
  }

  await sendMessage(sock, jid, { text: builder.fallback() });
  logger.info({ menuKey }, 'Menú fallback (texto) enviado correctamente');
  return { mode: 'fallback' };
}

/**
 * Extrae el rowId de una respuesta de lista interactiva, si el
 * mensaje recibido corresponde a una de ese tipo. Retorna null si el
 * mensaje no es una respuesta interactiva (es decir, fue texto plano).
 */
export function extractInteractiveRowId(message) {
  const listResponse = message?.message?.listResponseMessage;
  if (listResponse?.singleSelectReply?.selectedRowId) {
    return listResponse.singleSelectReply.selectedRowId;
  }

  const buttonResponse = message?.message?.buttonsResponseMessage;
  if (buttonResponse?.selectedButtonId) {
    return buttonResponse.selectedButtonId;
  }

  const templateButtonResponse = message?.message?.templateButtonReplyMessage;
  if (templateButtonResponse?.selectedId) {
    return templateButtonResponse.selectedId;
  }

  return null;
}
