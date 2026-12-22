import { env } from '../config/env.js';
import { readExistingJson, writeExistingJson, existingFileFingerprint } from '../utils/fileUtils.js';
import { withLock } from '../utils/mutex.js';
import { validateDatasetFile } from '../utils/dataSchemas.js';
import { jidToPhone } from '../utils/phoneUtils.js';
import { getContact, getUnknownContact } from './contactService.js';
import { getConversation } from './conversationService.js';
import { assertNoContactTransaction } from './contactTransaction.js';

const IDENTITY_LOCK = 'service:identities';
function parseJid(jid) {
  if (typeof jid !== 'string') return null;
  const match = /^(\d+)(?::\d+)?@(lid|s\.whatsapp\.net)$/.exec(jid);
  if (!match) return null;
  return { type: match[2] === 'lid' ? 'lid' : 'phone', key: match[2] === 'lid' ? `${match[1]}@lid` : match[1] };
}

async function loadAssociations() {
  const before = await existingFileFingerprint(env.identitiesFile);
  const associations = await readExistingJson(env.identitiesFile);
  if (!validateDatasetFile('identitiesFile', associations)) {
    throw new Error('Registro de identidades inválido');
  }
  const after = await existingFileFingerprint(env.identitiesFile);
  if (before !== after) throw new Error('El registro de identidades cambió durante la lectura');
  return { associations, fingerprint: after };
}

/** Telefono asociado a una clave @lid, o null si aun no se conoce. */
export async function getLinkedPhone(key) {
  if (!key.endsWith('@lid')) return key;
  const { associations } = await loadAssociations();
  return associations.find((entry) => entry.lid === key)?.phone || null;
}

async function hasExistingData(key) {
  return Boolean(await getContact(key) || await getUnknownContact(key) || await getConversation(key));
}

// Pairs come only from Baileys metadata, never from matching names or digits.
export async function associateIdentities(firstJid, secondJid) {
  return withLock(IDENTITY_LOCK, async () => { await assertNoContactTransaction(env); return associateUnlocked(firstJid, secondJid); });
}

async function associateUnlocked(firstJid, secondJid) {
  const first = parseJid(firstJid);
  const second = parseJid(secondJid);
  if (!first || !second || first.type === second.type) return null;
  const lid = first.type === 'lid' ? first.key : second.key;
  const phone = first.type === 'phone' ? first.key : second.key;
  const { associations, fingerprint } = await loadAssociations();
  const matches = associations.filter((entry) => entry.lid === lid || entry.phone === phone);
  const exact = matches.find((entry) => entry.lid === lid && entry.phone === phone);
  if (exact && matches.length === 1 && exact.canonical) return exact.canonical;
  if (matches.length) {
    for (const entry of matches) entry.canonical = null;
    if (!exact) associations.push({ lid, phone, canonical: null });
    await writeExistingJson(env.identitiesFile, associations, { expectedFingerprint: fingerprint });
    throw new Error('Conflicto de asociación LID/PN; requiere revisión');
  }
  const sourcePaths = [env.contactsFile, env.unknownContactsFile, env.conversationsFile];
  const versions = await Promise.all(sourcePaths.map(existingFileFingerprint));
  const [hasLid, hasPhone] = await Promise.all([hasExistingData(lid), hasExistingData(phone)]);
  const confirmed = await Promise.all(sourcePaths.map(existingFileFingerprint));
  if (versions.some((version, index) => version !== confirmed[index])) throw new Error('Los datos cambiaron durante la asociación de identidad');
  const canonical = hasLid && hasPhone ? null : hasLid ? lid : phone;
  associations.push({ lid, phone, canonical });
  await writeExistingJson(env.identitiesFile, associations, { expectedFingerprint: fingerprint });
  if (!canonical) throw new Error('Registros LID/PN duplicados; requiere revisión');
  return canonical;
}

export async function resolveIdentity(sock, key) {
  return withLock(IDENTITY_LOCK, async () => { await assertNoContactTransaction(env); return resolveUnlocked(sock, key); });
}

async function resolveUnlocked(sock, key) {
  const primary = parseJid(key.remoteJid);
  if (!primary) return jidToPhone(key.remoteJid);
  const alt = parseJid(key.remoteJidAlt);
  if (alt && alt.type !== primary.type) return associateUnlocked(key.remoteJid, key.remoteJidAlt);
  const { associations } = await loadAssociations();
  let matches = associations.filter((entry) => entry[primary.type] === primary.key);
  if (matches.some((entry) => !entry.canonical) || matches.length > 1) throw new Error('Identidad LID/PN en conflicto; requiere revisión');
  if (matches.length) return matches[0].canonical;
  const mapping = sock.signalRepository?.lidMapping;
  let known;
  if (primary.type === 'lid' && mapping?.getPNForLID) known = await mapping.getPNForLID(key.remoteJid);
  if (primary.type === 'phone' && mapping?.getLIDForPN) known = await mapping.getLIDForPN(key.remoteJid, { useUSync: false });
  if (known) {
    const result = await associateUnlocked(key.remoteJid, known);
    if (result) return result;
  }
  return primary.key;
}
