import { env } from '../config/env.js';
import { createOperationalCache } from '../utils/operationalCache.js';
import { nowIso } from '../utils/dateUtils.js';
import { withLock } from '../utils/mutex.js';
import { assertNoContactTransaction } from './contactTransaction.js';
import { createHash, randomUUID } from 'node:crypto';
import { logger } from '../utils/logger.js';

const CONV_LOCK = 'service:conversations';

/**
 * Maquina de estados + historial de conversacion, persistida en JSON.
 *
 * Estructura por contacto (clave = phone):
 * {
 *   state: 'NEW_CONTACT' | 'WAITING_REASON' | 'WORK_LEAD' | 'PROJECT_LEAD' |
 *          'TECH_SUPPORT' | 'PERSONAL' | 'OTHER' | 'HUMAN_MODE',
 *   updatedAt: ISOString,
 *   history: [{ from: 'contact' | 'bot', message: string, timestamp: ISOString }],
 *   lastInteractiveMenuSentAt: ISOString | null,
 *   flow?: avance de las preguntas (ver flowService.js),
 *   pending?: { since, name, topic } // espera respuesta del propietario
 * }
 */

export const STATES = {
  NEW_CONTACT: 'NEW_CONTACT',
  WAITING_REASON: 'WAITING_REASON',
  WORK_LEAD: 'WORK_LEAD',
  PROJECT_LEAD: 'PROJECT_LEAD',
  TECH_SUPPORT: 'TECH_SUPPORT',
  PERSONAL: 'PERSONAL',
  OTHER: 'OTHER',
  HUMAN_MODE: 'HUMAN_MODE'
};

let warnedPath;
const conversationsCache = createOperationalCache('conversationsFile', () => env.conversationsFile, {
  compact: true,
  onSize(path, bytes) {
    if (path !== warnedPath && bytes >= BigInt(env.conversationsWarningBytes)) {
      warnedPath = path;
      logger.warn({ bytes: bytes.toString(), warningBytes: env.conversationsWarningBytes }, 'El archivo de conversaciones alcanzó el umbral de tamaño');
    }
  }
});

export function withConversationTransaction(fn) {
  return withLock(CONV_LOCK, async () => {
    try { return await fn(); }
    finally { conversationsCache.invalidate(); }
  });
}

async function loadConversations() {
  await assertNoContactTransaction(env);
  return conversationsCache.load();
}

async function persist() {
  await conversationsCache.persist();
}

const hash = (value) => createHash('sha256').update(value).digest('hex');

// Se guarda antes de responder: un proceso interrumpido deja el resultado
// pendiente para revisión, porque no se puede confirmar la entrega remota.
export function reserveMessage(phone, { id, kind, text, selection = null, until = null }) {
  return withLock(CONV_LOCK, async () => {
    const conversations = await loadConversations();
    const conversation = conversations[phone] ||= {
      state: STATES.NEW_CONTACT, updatedAt: nowIso(), history: [], lastInteractiveMenuSentAt: null
    };
    const receipts = conversation.messageReceipts ||= {};
    const key = id ? hash(`${kind}:${id}`) : hash(`missing:${randomUUID()}`);
    const fingerprint = hash(JSON.stringify({ text, selection }));
    const previous = receipts[key];
    if (previous) {
      if (previous.fingerprint === fingerprint) return { status: 'duplicate' };
      const conflictKey = hash(`conflict:${key}:${fingerprint}`);
      if (!receipts[conflictKey]) {
        receipts[conflictKey] = { kind, fingerprint, status: 'conflict', text, selection, createdAt: nowIso() };
        if (kind === 'manual') {
          if (conversation.state !== STATES.HUMAN_MODE) conversation.stateBeforeHuman = conversation.state;
          conversation.state = STATES.HUMAN_MODE;
          conversation.humanModeUntil = until;
          conversation.updatedAt = nowIso();
        }
        await persist();
      }
      return { status: 'conflict' };
    }
    // El mismo ID bajo LID y teléfono aún no prueba una
    // asociación. Conservar la segunda entrega para revisión, sin responder.
    if (id && kind === 'incoming') {
      const type = /^\d+@lid$/.test(phone) ? 'lid' : /^\d+$/.test(phone) ? 'phone' : null;
      let match;
      if (type) for (const other in conversations) {
        if (Object.hasOwn(conversations, other) && (type === 'lid' ? /^\d+$/.test(other) : /^\d+@lid$/.test(other)) &&
            conversations[other].messageReceipts?.[key]?.kind === kind) { match = other; break; }
      }
      if (match) {
        receipts[key] = { kind, fingerprint, status: 'possible-duplicate', text, selection,
          createdAt: nowIso(), relatedConversation: hash(match) };
        await persist();
        return { status: 'possible-duplicate' };
      }
    }
    const status = id ? (kind === 'manual' ? 'completed' : 'pending') : 'missing-id';
    receipts[key] = { kind, fingerprint, status, text, selection, createdAt: nowIso() };
    if (kind === 'manual') {
      delete conversation.pending; // El propietario ya contesto.
      if (conversation.state !== STATES.HUMAN_MODE) conversation.stateBeforeHuman = conversation.state;
      conversation.state = STATES.HUMAN_MODE;
      conversation.humanModeUntil = until;
      conversation.updatedAt = nowIso();
      if (text) conversation.history.push({ from: 'owner', message: text, timestamp: nowIso() });
    }
    await persist();
    return { status: id ? 'reserved' : 'missing-id', key, fingerprint };
  });
}

export function completeMessage(phone, key, fingerprint) {
  return withLock(CONV_LOCK, async () => {
    const conversations = await loadConversations();
    const receipt = conversations[phone]?.messageReceipts?.[key];
    if (!receipt || receipt.fingerprint !== fingerprint || receipt.status !== 'pending') throw new Error('Registro de mensaje pendiente inválido');
    receipt.status = 'completed';
    receipt.completedAt = nowIso();
    await persist();
  });
}

export function getConversation(phone) {
  return withLock(CONV_LOCK, async () => structuredClone((await loadConversations())[phone] || null));
}

export function getOrCreateConversation(phone) {
  return withLock(CONV_LOCK, async () => {
    const conversations = await loadConversations();
    if (!conversations[phone]) {
      conversations[phone] = {
        state: STATES.NEW_CONTACT,
        updatedAt: nowIso(),
        history: [],
        lastInteractiveMenuSentAt: null
      };
      await persist();
    }
    return structuredClone(conversations[phone]);
  });
}

export function setState(phone, state) {
  return withLock(CONV_LOCK, async () => {
    const conversations = await loadConversations();
    if (!conversations[phone]) {
      conversations[phone] = {
        state: STATES.NEW_CONTACT,
        updatedAt: nowIso(),
        history: [],
        lastInteractiveMenuSentAt: null
      };
    }
    conversations[phone].state = state;
    conversations[phone].updatedAt = nowIso();
    await persist();
    return structuredClone(conversations[phone]);
  });
}

// Estado y avance de las preguntas se guardan en una sola escritura.
export function setFlow(phone, state, flow) {
  return withLock(CONV_LOCK, async () => {
    const conversations = await loadConversations();
    const conversation = conversations[phone] ||= {
      state: STATES.NEW_CONTACT, updatedAt: nowIso(), history: [], lastInteractiveMenuSentAt: null
    };
    conversation.state = state;
    if (flow) conversation.flow = flow;
    else delete conversation.flow;
    conversation.updatedAt = nowIso();
    await persist();
  });
}

/** Anota que el contacto espera al propietario; conserva la fecha mas antigua. */
export function markPending(phone, { name, topic }) {
  return withLock(CONV_LOCK, async () => {
    const conversation = (await loadConversations())[phone];
    if (!conversation) throw new Error('Conversación inexistente');
    conversation.pending = { since: conversation.pending?.since || nowIso(), name, topic };
    await persist();
  });
}

/** Quita el pendiente solo si sigue siendo el mismo que se mostro. */
export function clearPending(phone, since) {
  return withLock(CONV_LOCK, async () => {
    const conversation = (await loadConversations())[phone];
    if (!conversation?.pending || conversation.pending.since !== since) return false;
    delete conversation.pending;
    await persist();
    return true;
  });
}

export function appendHistory(phone, from, message) {
  return withLock(CONV_LOCK, async () => {
    const conversations = await loadConversations();
    if (!conversations[phone]) {
      conversations[phone] = {
        state: STATES.NEW_CONTACT,
        updatedAt: nowIso(),
        history: [],
        lastInteractiveMenuSentAt: null
      };
    }
    conversations[phone].history.push({ from, message, timestamp: nowIso() });
    conversations[phone].updatedAt = nowIso();
    await persist();
    return structuredClone(conversations[phone]);
  });
}

export function markInteractiveMenuSent(phone) {
  return withLock(CONV_LOCK, async () => {
    const conversations = await loadConversations();
    if (!conversations[phone]) {
      conversations[phone] = {
        state: STATES.NEW_CONTACT,
        updatedAt: nowIso(),
        history: [],
        lastInteractiveMenuSentAt: null
      };
    }
    conversations[phone].lastInteractiveMenuSentAt = nowIso();
    await persist();
    return structuredClone(conversations[phone]);
  });
}

export function setHumanMode(phone, until) {
  return withLock(CONV_LOCK, async () => {
    const conversations = await loadConversations();
    const conversation = conversations[phone] ||= {
      state: STATES.NEW_CONTACT, updatedAt: nowIso(), history: [], lastInteractiveMenuSentAt: null
    };
    if (conversation.state !== STATES.HUMAN_MODE) conversation.stateBeforeHuman = conversation.state;
    conversation.state = STATES.HUMAN_MODE;
    conversation.humanModeUntil = until;
    conversation.updatedAt = nowIso();
    await persist();
  });
}

export function getHumanModeActive(phone, now = Date.now()) {
  return withLock(CONV_LOCK, async () => {
    const conversations = await loadConversations();
    const conversation = conversations[phone];
    if (!conversation) return false;
    // Los registros anteriores no guardaban expiración ni el estado previo.
    if (!conversation.humanModeUntil && conversation.state !== STATES.HUMAN_MODE) return false;
    if (Date.parse(conversation.humanModeUntil) > now) return true;
    conversation.humanModeUntil = null;
    if (conversation.state === STATES.HUMAN_MODE) {
      conversation.state = conversation.stateBeforeHuman || STATES.WAITING_REASON;
    }
    delete conversation.stateBeforeHuman;
    // Tras hablar con una persona, las preguntas pendientes ya no aplican.
    if (conversation.flow && conversation.flow.step !== 'done') {
      conversation.flow = { ...conversation.flow, step: 'done', acked: true, at: nowIso() };
    }
    conversation.updatedAt = nowIso();
    await persist();
    return false;
  });
}

export function clearHumanMode(phone) {
  return getHumanModeActive(phone, Infinity);
}

export function removeConversation(phone) {
  return withLock(CONV_LOCK, async () => {
    const conversations = await loadConversations();
    if (!Object.hasOwn(conversations, phone)) return;
    delete conversations[phone];
    await persist();
  });
}

/** El propietario contesto: calla al bot con ese contacto y quita el pendiente. */
export async function markAnswered(phone, until) {
  await setHumanMode(phone, until);
  const pending = (await getConversation(phone)).pending;
  if (pending) await clearPending(phone, pending.since);
}

export function getAllConversations() {
  return withLock(CONV_LOCK, async () => structuredClone(await loadConversations()));
}
