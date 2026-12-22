import { env } from '../config/env.js';

/**
 * Contactos a los que el bot nunca responde (IGNORED_CONTACTS). El propietario
 * se incluye siempre: su segundo telefono no debe recibir el menu.
 */

// Mexico usa 52 y 521 para el mismo celular segun el origen del dato.
const normalizePhone = (value) => value.replace(/\D/g, '').replace(/^521(\d{10})$/, '52$1');

export function parseIgnoredContacts(value) {
  const entries = String(value || '').split(/[,;\n]/).map((item) => item.trim()).filter(Boolean);
  const phones = entries.map(normalizePhone);
  return { phones: new Set(phones.filter((phone) => /^\d{11,15}$/.test(phone))), invalid: phones.filter((phone) => !/^\d{11,15}$/.test(phone)).length };
}

const ignored = parseIgnoredContacts(env.ignoredContacts);
export const invalidIgnoredContacts = ignored.invalid;
const owner = new Set(env.ownerPhone ? [normalizePhone(env.ownerPhone)] : []);
for (const phone of owner) ignored.phones.add(phone);

export const isOwnerPhone = (identifiers) => isIgnoredContact(identifiers, owner);

/** Recibe los identificadores conocidos de un contacto; los @lid no son telefonos. */
export function isIgnoredContact(identifiers, phones = ignored.phones) {
  return identifiers.some((id) => typeof id === 'string' && !id.endsWith('@lid') && phones.has(normalizePhone(id.split('@')[0].split(':')[0])));
}
