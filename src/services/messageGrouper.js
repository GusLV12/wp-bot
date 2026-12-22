import { isPlainGreeting } from './intentService.js';
import { normalizeText } from '../utils/normalizeText.js';

/**
 * Junta los mensajes seguidos de una persona ("Hola", "oye", "una pregunta")
 * para atenderlos como uno solo. Cada mensaje nuevo reinicia la espera, con un
 * limite para que quien no deja de escribir tambien reciba respuesta.
 */

const MAX_WAIT_FACTOR = 5;

/** Une los textos; un saludo o una repeticion no debe ocultar una opcion ("Hola", "2"). */
export function joinTexts(texts) {
  const unique = texts.filter((text, index) => texts.findIndex((other) => normalizeText(other) === normalizeText(text)) === index);
  const useful = unique.filter((text) => !isPlainGreeting(text));
  return (useful.length ? useful : unique.slice(0, 1)).join('\n');
}

/** `onReady(key, items)` recibe los mensajes en orden cuando termina la espera. */
export function createMessageGrouper({ waitMs, onReady }) {
  const groups = new Map();

  function take(key) {
    const group = groups.get(key);
    if (!group) return [];
    clearTimeout(group.timer);
    groups.delete(key);
    return group.items;
  }

  function add(key, item) {
    const now = Date.now();
    const group = groups.get(key) || { items: [], deadline: now + waitMs * MAX_WAIT_FACTOR };
    group.items.push(item);
    clearTimeout(group.timer);
    group.timer = setTimeout(() => onReady(key, take(key)), Math.max(0, Math.min(waitMs, group.deadline - now)));
    groups.set(key, group);
  }

  /** Atiende de inmediato lo que esperaba, por ejemplo antes de cerrar el bot. */
  const flushAll = () => Promise.all([...groups.keys()].map((key) => onReady(key, take(key))));

  return { add, take, flushAll };
}
