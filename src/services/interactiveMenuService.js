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
 * WhatsApp) con fallback automatico a texto plano.
 *
 * Baileys puede enviar mensajes de tipo "list message", pero el
 * soporte real depende de la version de WhatsApp del receptor: en
 * algunos dispositivos el mensaje llega vacio, no se renderiza, o el
 * envio falla directamente. Por eso este servicio NUNCA asume que el
 * menu interactivo funciono: lo intenta, y si algo falla (excepcion,
 * flag deshabilitado, o el cliente no soporta listas) cae al texto
 * plano de menuTemplates.js, que es compatible con cualquier cliente.
 */

const MENU_BUILDERS = {
  main: { interactive: getMainInteractiveMenu, fallback: getMainMenu },
  work: { interactive: getWorkInteractiveMenu, fallback: getWorkMenu },
  project: { interactive: getProjectInteractiveMenu, fallback: getProjectMenu },
  support: { interactive: getSupportInteractiveMenu, fallback: getSupportMenu }
};

/**
 * Envia un menu hibrido: intenta primero la version interactiva
 * (lista clickeable) y, si falla o esta deshabilitada, envia el
 * fallback de texto plano. Retorna { mode: 'interactive' | 'fallback' }.
 */
export async function sendHybridMenu(sock, jid, menuKey, identity = jidToPhone(jid)) {
  const builder = MENU_BUILDERS[menuKey];
  if (!builder) {
    throw new Error(`Menu desconocido: ${menuKey}`);
  }

  if (env.enableInteractiveMenu) {
    try {
      const interactivePayload = builder.interactive();
      await sendMessage(sock, jid, interactivePayload);
      await markInteractiveMenuSent(identity);
      logger.info({ menuKey }, 'Menú interactivo enviado correctamente');
      return { mode: 'interactive' };
    } catch (error) {
      logger.warn(
        { menuKey, ...safeErrorFields(error) },
        'Falló el envío del menú interactivo, usando fallback de texto'
      );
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
