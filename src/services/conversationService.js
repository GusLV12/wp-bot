import { env } from '../config/env.js';
import { readJson, writeJson } from '../utils/fileUtils.js';
import { nowIso } from '../utils/dateUtils.js';
import { withLock } from '../utils/mutex.js';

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

let conversationsCache = null;

async function loadConversations() {
  if (!conversationsCache) {
    conversationsCache = await readJson(env.conversationsFile, {});
  }
  return conversationsCache;
}

async function persist() {
  await writeJson(env.conversationsFile, conversationsCache);
}

export async function getConversation(phone) {
  const conversations = await loadConversations();
  return conversations[phone] || null;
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
    return conversations[phone];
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
    return conversations[phone];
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
    return conversations[phone];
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
    return conversations[phone];
  });
}

export async function getAllConversations() {
  return loadConversations();
}
