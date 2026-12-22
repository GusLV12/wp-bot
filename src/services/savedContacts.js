import { readFile, stat } from 'node:fs/promises';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Agenda exportada del telefono en formato vCard (SAVED_CONTACTS_FILE). El bot
 * no responde a quien aparece en ella. WhatsApp solo comparte una parte de los
 * contactos con los dispositivos vinculados, por eso se usa un archivo.
 */

// La agenda mezcla formatos (+52 1 55…, 044 55…, 55…). Los ultimos 10 digitos
// los igualan; los numeros locales mas cortos se comparan por su terminacion.
export function parseSavedContacts(vcard) {
  const phones = new Set();
  const short = new Set();
  for (const line of vcard.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    const value = /^(?:[\w-]+\.)?TEL(?:;[^:]*)?:(?:tel:)?([^;]*)/i.exec(line)?.[1];
    const digits = value?.replace(/\D/g, '') || '';
    if (digits.length >= 10) phones.add(digits.slice(-10));
    else if (digits.length >= 8) short.add(digits);
  }
  return { phones, short, count: phones.size + short.size };
}

const EMPTY = { phones: new Set(), short: new Set(), count: 0 };
let cached = { version: null, saved: EMPTY };

/** Relee el archivo solo cuando cambia: se puede actualizar sin reiniciar. */
async function loadSavedContacts() {
  let info;
  try {
    info = await stat(env.savedContactsFile);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return EMPTY;
  }
  const version = `${info.mtimeMs}:${info.size}`;
  if (cached.version !== version) {
    const saved = parseSavedContacts(await readFile(env.savedContactsFile, 'utf8'));
    cached = { version, saved };
    if (saved.count) logger.info({ count: saved.count }, 'Agenda cargada: no se responderá a esos números');
    else logger.warn('La agenda no contiene números: debe ser un archivo vCard (.vcf)');
  }
  return cached.saved;
}

export async function countSavedContacts() {
  return (await loadSavedContacts()).count;
}

/** Recibe los identificadores conocidos de un contacto; los @lid no son telefonos. */
export async function isSavedContact(identifiers) {
  const { phones, short, count } = await loadSavedContacts();
  if (!count) return false;
  return identifiers.some((id) => {
    if (typeof id !== 'string' || id.endsWith('@lid')) return false;
    const digits = id.split('@')[0].split(':')[0].replace(/\D/g, '');
    return digits.length >= 10 && (phones.has(digits.slice(-10)) || [...short].some((local) => digits.endsWith(local)));
  });
}
