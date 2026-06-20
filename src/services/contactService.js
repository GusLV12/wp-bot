import { env } from '../config/env.js';
import { readJson, writeJson } from '../utils/fileUtils.js';
import { nowIso } from '../utils/dateUtils.js';
import { logger } from '../utils/logger.js';
import { withLock } from '../utils/mutex.js';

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

let contactsCache = null;
let unknownContactsCache = null;

async function loadContacts() {
  if (!contactsCache) {
    contactsCache = await readJson(env.contactsFile, []);
  }
  return contactsCache;
}

async function loadUnknownContacts() {
  if (!unknownContactsCache) {
    unknownContactsCache = await readJson(env.unknownContactsFile, []);
  }
  return unknownContactsCache;
}

async function persistContacts() {
  await writeJson(env.contactsFile, contactsCache);
}

async function persistUnknownContacts() {
  await writeJson(env.unknownContactsFile, unknownContactsCache);
}

export async function isKnownContact(phone) {
  const contacts = await loadContacts();
  return contacts.some((c) => c.phone === phone);
}

export async function getContact(phone) {
  const contacts = await loadContacts();
  return contacts.find((c) => c.phone === phone) || null;
}

export function addKnownContact({ phone, name }) {
  return withLock(CONTACTS_LOCK, async () => {
    const contacts = await loadContacts();
    if (contacts.some((c) => c.phone === phone)) return;
    contacts.push({ phone, name, addedAt: nowIso(), leadData: {} });
    await persistContacts();
    logger.info({ phone, name }, 'Contacto agregado a la lista de conocidos');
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
      logger.info({ phone, name }, 'Nuevo contacto desconocido registrado');
    }

    return contact;
  });
}

export function updateContactLeadData(phone, partial) {
  return withLock(CONTACTS_LOCK, async () => {
    const contacts = await loadContacts();
    const contact = contacts.find((c) => c.phone === phone);
    if (!contact) return null;
    contact.leadData = { ...(contact.leadData || {}), ...partial, updatedAt: nowIso() };
    await persistContacts();
    return contact;
  });
}

export async function getAllContacts() {
  return loadContacts();
}
