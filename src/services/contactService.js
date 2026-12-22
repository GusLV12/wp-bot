import { env } from '../config/env.js';
import { createOperationalCache } from '../utils/operationalCache.js';
import { nowIso } from '../utils/dateUtils.js';
import { logger } from '../utils/logger.js';
import { withLock } from '../utils/mutex.js';
import { commitContactTransaction, assertNoContactTransaction } from './contactTransaction.js';
import { withConversationTransaction, STATES } from './conversationService.js';

const CONTACTS_LOCK = 'service:contacts';
const UNKNOWN_LOCK = 'service:unknownContacts';

/**
 * Capa de persistencia de contactos sobre archivos JSON.
 *
 * Disenada para migrar a SQLite/PostgreSQL sin cambiar el contrato:
 * cada funcion exportada aqui correspondera a una consulta SQL
 * equivalente (SELECT/INSERT) el dia que se reemplace el storage.
 * Ver README.md, seccion "Migracion a base de datos real".
 */

const contactsCache = createOperationalCache('contactsFile', () => env.contactsFile);
const unknownContactsCache = createOperationalCache('unknownContactsFile', () => env.unknownContactsFile);

async function loadContacts() {
  await assertNoContactTransaction(env);
  return contactsCache.load();
}

async function loadUnknownContacts() {
  await assertNoContactTransaction(env);
  return unknownContactsCache.load();
}

async function persistContacts() {
  await contactsCache.persist();
}

async function persistUnknownContacts() {
  await unknownContactsCache.persist();
}

export function isKnownContact(phone) {
  return withLock(CONTACTS_LOCK, async () => (await loadContacts()).some((c) => c.phone === phone));
}

export function getContact(phone) {
  return withLock(CONTACTS_LOCK, async () => structuredClone((await loadContacts()).find((c) => c.phone === phone) || null));
}

export function getUnknownContact(phone) {
  return withLock(UNKNOWN_LOCK, async () => structuredClone((await loadUnknownContacts()).find((contact) => contact.phone === phone) || null));
}

export function addKnownContact({ phone, name }) {
  return withLock(CONTACTS_LOCK, async () => {
    const contacts = await loadContacts();
    if (contacts.some((c) => c.phone === phone)) return;
    contacts.push({ phone, name, addedAt: nowIso(), leadData: {} });
    await persistContacts();
    logger.info('Contacto agregado a la lista de conocidos');
  });
}

export function getOrCreateUnknownContact({ phone, name, firstMessage }) {
  return withLock(UNKNOWN_LOCK, async () => {
    const unknownContacts = await loadUnknownContacts();
    let contact = unknownContacts.find((c) => c.phone === phone);

    if (!contact) {
      contact = {
        phone,
        name,
        firstMessage,
        firstContactDate: nowIso()
      };
      unknownContacts.push(contact);
      await persistUnknownContacts();
      logger.info('Nuevo contacto desconocido registrado');
    }

    return structuredClone(contact);
  });
}

// Ambas listas se registran con una operación recuperable antes de enviar el menú.
export function registerNewContact({ phone, name, firstMessage }, hooks = {}) {
  if (typeof phone !== 'string' || !phone) throw new Error('Contacto inválido');
  return withLock(CONTACTS_LOCK, () => withLock(UNKNOWN_LOCK, async () => {
    const now = nowIso();
    try {
      await commitContactTransaction(env, {
        contactsFile: (items) => items.some((item) => item.phone === phone) ? items : [...items, { phone, name, addedAt: now, leadData: {} }],
        unknownContactsFile: (items) => items.some((item) => item.phone === phone) ? items : [...items, { phone, name, firstMessage, firstContactDate: now }]
      }, hooks);
    } finally {
      contactsCache.invalidate();
      unknownContactsCache.invalidate();
    }
  }));
}

export function removeContact(phone) {
  return withLock(CONTACTS_LOCK, () => withLock(UNKNOWN_LOCK, async () => {
    const without = (items) => items.filter((item) => item.phone !== phone);
    try {
      await commitContactTransaction(env, { contactsFile: without, unknownContactsFile: without });
    } finally {
      contactsCache.invalidate();
      unknownContactsCache.invalidate();
    }
  }));
}

// Historial entrante y datos extraídos se confirman mediante un solo diario.
export function recordIncomingData(phone, text, parseLeadData, hooks = {}) {
  if (typeof phone !== 'string' || !phone || typeof text !== 'string' || typeof parseLeadData !== 'function') throw new Error('Mensaje inválido');
  return withLock(CONTACTS_LOCK, () => withConversationTransaction(async () => {
    const now = nowIso();
    let captured;
    let state;
    try {
      await commitContactTransaction(env, {
        contactsFile: (items, snapshots) => {
          state = snapshots.conversationsFile[phone]?.state || STATES.NEW_CONTACT;
          captured = parseLeadData(state, text);
          const contact = items.find((item) => item.phone === phone);
          if (contact && captured) contact.leadData = { ...(contact.leadData || {}), ...captured, updatedAt: now };
          return items;
        },
        conversationsFile: (items) => {
          const conversation = items[phone] ||= { state: STATES.NEW_CONTACT, updatedAt: now, history: [], lastInteractiveMenuSentAt: null };
          conversation.history.push({ from: 'contact', message: text, timestamp: now });
          conversation.updatedAt = now;
          return items;
        }
      }, hooks, 'record-incoming');
      return { state, captured };
    } finally { contactsCache.invalidate(); }
  }));
}

export function updateContactLeadData(phone, partial) {
  return withLock(CONTACTS_LOCK, async () => {
    const contacts = await loadContacts();
    const contact = contacts.find((c) => c.phone === phone);
    if (!contact) return null;
    contact.leadData = { ...(contact.leadData || {}), ...partial, updatedAt: nowIso() };
    await persistContacts();
    return structuredClone(contact);
  });
}

export function getAllContacts() {
  return withLock(CONTACTS_LOCK, async () => structuredClone(await loadContacts()));
}
