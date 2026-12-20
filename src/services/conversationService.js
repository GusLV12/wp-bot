import { env } from '../config/env.js';
import { createOperationalCache } from '../utils/operationalCache.js';
import { nowIso } from '../utils/dateUtils.js';
import { withLock } from '../utils/mutex.js';
import { assertNoContactTransaction } from './contactTransaction.js';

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
 *   lastInteractiveMenuSentAt: ISOString | null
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

const conversationsCache = createOperationalCache('conversationsFile', () => env.conversationsFile);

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
    conversation.updatedAt = nowIso();
    await persist();
    return false;
  });
}

export function clearHumanMode(phone) {
  return getHumanModeActive(phone, Infinity);
}

export function getAllConversations() {
  return withLock(CONV_LOCK, async () => structuredClone(await loadConversations()));
}
