import { env } from '../config/env.js';
import { logger, safeErrorFields } from '../utils/logger.js';
import { sendMessage } from '../bot/sendMessage.js';

/** OWNER_PHONE o, si esta vacio, el chat propio de la cuenta vinculada. */
export function getOwnerJid(sock) {
  if (env.ownerPhone) return `${env.ownerPhone.replace(/\D/g, '')}@s.whatsapp.net`;
  return sock.user?.id?.replace(/:\d+/, '') || null;
}

/** Avisa al propietario. Un fallo aqui no debe interrumpir la conversacion. */
export async function notifyOwner(sock, { title, name, phone, detail = '' }) {
  const ownerJid = getOwnerJid(sock);
  if (!ownerJid) {
    logger.warn('Aviso omitido: no se pudo determinar el JID del propietario');
    return false;
  }
  // Un identificador @lid no es un telefono: no sirve para abrir el chat.
  const contact = /^\d+$/.test(phone) ? `Responder: https://wa.me/${phone}` : 'Búscalo por su nombre en tus chats.';
  const text = [`🔔 *${title}*\nDe: ${name && name !== phone ? name : 'Contacto sin nombre'}`, detail, contact].filter(Boolean).join('\n\n');
  try {
    await sendMessage(sock, ownerJid, { text });
    logger.info('Aviso enviado al propietario');
    return true;
  } catch (error) {
    logger.error(safeErrorFields(error), 'No se pudo confirmar el aviso al propietario');
    return false;
  }
}
