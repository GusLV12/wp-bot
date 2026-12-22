import { sendMessage } from '../bot/sendMessage.js';
import { normalizeText } from '../utils/normalizeText.js';
import { jidToPhone } from '../utils/phoneUtils.js';
import { isBotPaused, setBotPaused } from './botControl.js';
import { getAllConversations, clearPending } from './conversationService.js';

/**
 * Comandos que el propietario escribe en su propio chat o desde OWNER_PHONE.
 * Solo se atiende el texto exacto: ese chat tambien se usa para notas.
 */

const HELP = [
  '*Comandos del asistente*',
  '• *pendientes*: a quién no has contestado',
  '• *listo 2*: quitar el número 2 de esa lista',
  '• *pausar*: dejar de responder a todos',
  '• *activar*: volver a responder',
  '• *estado*: ver si está activo'
].join('\n');

// "listo 2" se refiere a la ultima lista mostrada, aunque despues haya cambios.
let lastListed = [];

/** El chat con uno mismo puede identificarse por telefono o por LID. */
export function isOwnChat(sock, key) {
  const own = [sock.user?.id, sock.user?.lid].filter(Boolean).map(jidToPhone);
  return Boolean(key.fromMe) && [key.remoteJid, key.remoteJidAlt].filter(Boolean).some((jid) => own.includes(jidToPhone(jid)));
}

export async function getPendingContacts() {
  return Object.entries(await getAllConversations())
    .filter(([, conversation]) => conversation.pending)
    .map(([phone, { pending }]) => ({ phone, ...pending }))
    .sort((a, b) => Date.parse(a.since) - Date.parse(b.since));
}

function elapsed(since, now) {
  const hours = Math.floor((now - Date.parse(since)) / 3600_000);
  if (hours < 1) return 'hace menos de 1 h';
  return hours < 48 ? `hace ${hours} h` : `hace ${Math.floor(hours / 24)} días`;
}

export function formatPending({ phone, name, topic, since }, now = Date.now()) {
  const link = /^\d+$/.test(phone) ? ` — https://wa.me/${phone}` : '';
  return `${name && name !== phone ? name : 'Contacto sin nombre'}: ${topic}, ${elapsed(since, now)}${link}`;
}

async function run(command) {
  if (command === 'ayuda' || command === 'comandos') return HELP;
  if (command === 'estado') {
    const count = (await getPendingContacts()).length;
    return `${await isBotPaused() ? '⏸ Estoy en pausa.' : '✅ Estoy activo.'} Pendientes por contestar: ${count}.`;
  }
  if (command === 'pausar') {
    await setBotPaused(true);
    return '⏸ En pausa. No responderé a nadie, pero anotaré quién escribe. Escribe *activar* para volver.';
  }
  if (command === 'activar') {
    await setBotPaused(false);
    return '✅ Activo. Volveré a responder los mensajes nuevos.';
  }
  if (command === 'pendientes') {
    const pending = await getPendingContacts();
    lastListed = pending;
    if (!pending.length) return 'No tienes a nadie pendiente por contestar. 🎉';
    return `*Pendientes por contestar (${pending.length})*\n\n${pending.map((item, index) => `${index + 1}. ${formatPending(item)}`).join('\n')}\n\nSe quitan al contestarles, o con *listo* y el número.`;
  }
  const done = /^listo (\d{1,4})$/.exec(command);
  if (!done) return null;
  const item = lastListed[Number(done[1]) - 1];
  if (!item) return 'No encuentro ese número. Escribe *pendientes* para ver la lista.';
  const cleared = await clearPending(item.phone, item.since);
  return cleared ? `Listo, quité a ${item.name || 'ese contacto'} de tus pendientes.` : 'Ese pendiente ya cambió. Escribe *pendientes* para ver la lista actual.';
}

export async function handleOwnerMessage(sock, jid, text) {
  const response = await run(normalizeText(text).replace(/[.!]+$/, ''));
  if (response) await sendMessage(sock, jid, { text: response });
}
