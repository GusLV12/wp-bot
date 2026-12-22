import { sendMessage } from '../bot/sendMessage.js';
import { normalizeText } from '../utils/normalizeText.js';
import { jidToPhone } from '../utils/phoneUtils.js';
import { isBotPaused, setBotPaused } from './botControl.js';
import { getAllConversations, clearPending } from './conversationService.js';
import { countSavedContacts } from './savedContacts.js';
import { startTest, stopTest, isTestActive, sendAsContact, answerAsOwner } from './testMode.js';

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
  '• *estado*: ver si está activo',
  '• *probar*: escribirme como si fueras un contacto nuevo'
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
    return `${await isBotPaused() ? '⏸ Estoy en pausa.' : '✅ Estoy activo.'} Pendientes por contestar: ${count}. Contactos guardados a los que no respondo: ${await countSavedContacts()}.`;
  }
  if (command === 'pausar') {
    await setBotPaused(true);
    return '⏸ En pausa. No responderé a nadie, pero anotaré quién escribe. Escribe *activar* para volver.';
  }
  if (command === 'activar') {
    await setBotPaused(false);
    const warning = await countSavedContacts() ? '' : '\n\n⚠️ No tengo tu agenda: también les responderé a tus contactos guardados. Escribe *pausar* para evitarlo.';
    return `✅ Activo. Volveré a responder los mensajes nuevos.${warning}`;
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

const TEST_HELP = [
  '🧪 *Prueba iniciada*',
  'Desde ahora te atiendo como a alguien que te escribe por primera vez. Empieza con *Hola*.',
  '',
  '• *contestar*: simula que tú le respondes',
  '• *probar*: empezar de cero',
  '• *terminar*: salir y borrar los datos de la prueba'
].join('\n');

async function runTestCommand(command, active) {
  if (command === 'probar') {
    await startTest();
    return TEST_HELP;
  }
  if (!active) return null;
  if (command === 'terminar') {
    await stopTest();
    return `🧪 Prueba terminada y datos borrados.${await isBotPaused() ? ' Sigo en pausa: escribe *activar* cuando quieras que responda a tus contactos.' : ''}`;
  }
  if (command === 'contestar') {
    await answerAsOwner();
    return '🧪 Listo, como si hubieras contestado: me quedo callado con ese contacto y sale de *pendientes*. Escribe algo para comprobarlo, o *probar* para empezar de cero.';
  }
  return null;
}

/** `message` lleva el contenido original, para reconocer botones y archivos. */
export async function handleOwnerMessage(sock, jid, text, { mediaLabel = '', message = null } = {}) {
  const command = normalizeText(text).replace(/[.!]+$/, '');
  const testing = await isTestActive();
  const testResponse = await runTestCommand(command, testing);
  if (testResponse) return sendMessage(sock, jid, { text: testResponse });
  // En la prueba, "ayuda" es algo que escribiria un contacto.
  const response = testing && command === 'ayuda' ? null : await run(command);
  if (testing && !response) {
    if (text || mediaLabel) await sendAsContact(sock, jid, { text: text || mediaLabel, media: !text, rawMessage: { message } });
    return;
  }
  if (response) await sendMessage(sock, jid, { text: response });
}
