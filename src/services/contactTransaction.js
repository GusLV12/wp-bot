import { readFile, open, unlink, lstat, realpath } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { validateDatasetFile } from '../utils/dataSchemas.js';
import { existingFileFingerprint, writeExistingJson } from '../utils/fileUtils.js';

const digest = (value) => createHash('sha256').update(value).digest('hex');
const transactionFields = {
  'register-contact': ['contactsFile', 'unknownContactsFile'],
  'record-incoming': ['contactsFile', 'conversationsFile']
};
const normalized = (path) => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);

export function contactJournalPath(config) {
  return join(dirname(resolve(config.datasetPointerFile)), `.${basename(config.datasetPointerFile)}.contact-transaction.json`);
}

async function optional(path) {
  try { return await readFile(path, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export async function assertNoContactTransaction(config) {
  try { await lstat(contactJournalPath(config)); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  throw new Error('Hay una transacción operativa pendiente; detén el bot y recupera antes de continuar');
}

async function stableRead(path) {
  const before = await existingFileFingerprint(path);
  const raw = await readFile(path, 'utf8');
  if (await existingFileFingerprint(path) !== before) throw new Error('Los datos cambiaron durante la transacción');
  return { raw, fingerprint: before };
}

async function applyJournal(config, journal, hooks = {}) {
  const fields = transactionFields[journal?.type];
  if (!journal || journal.version !== 1 || !fields || !Array.isArray(journal.files) || journal.files.length !== 2 ||
      journal.checksum !== digest(JSON.stringify({ version: journal.version, type: journal.type, pointer: journal.pointer, marker: journal.marker, identities: journal.identities, files: journal.files }))) throw new Error('Transacción operativa inválida; conserva los archivos y revisa la recuperación');
  if (await optional(config.datasetPointerFile) !== journal.pointer || await optional(config.initMarkerFile) !== journal.marker || await readFile(config.identitiesFile, 'utf8') !== journal.identities) throw new Error('La referencia, marcador o identidades cambiaron durante la transacción operativa');
  const entries = [];
  for (let index = 0; index < fields.length; index++) {
    const field = fields[index];
    const item = journal.files[index];
    if (!item || item.field !== field || typeof item.path !== 'string' || normalized(item.path) !== normalized(config[field]) || typeof item.before !== 'string' || typeof item.after !== 'string' ||
        !validateDatasetFile(field, JSON.parse(item.before)) || !validateDatasetFile(field, JSON.parse(item.after))) throw new Error('Transacción operativa inválida');
    const current = await stableRead(config[field]);
    if (current.raw !== item.before && current.raw !== item.after) throw new Error('Los datos operativos cambiaron; la transacción requiere revisión manual');
    entries.push({ ...item, ...current });
  }
  for (let index = 0; index < entries.length; index++) {
    const item = entries[index];
    if (item.raw !== item.after) await writeExistingJson(config[item.field], JSON.parse(item.after), { expectedFingerprint: item.fingerprint, compact: item.field === 'conversationsFile' && item.after === JSON.stringify(JSON.parse(item.after)) });
    if (index === 0 && hooks.afterFirstWrite) await hooks.afterFirstWrite();
  }
  if (await optional(config.datasetPointerFile) !== journal.pointer || await optional(config.initMarkerFile) !== journal.marker || await readFile(config.identitiesFile, 'utf8') !== journal.identities) throw new Error('La referencia, marcador o identidades cambiaron durante la transacción operativa');
  for (const item of entries) if (await readFile(config[item.field], 'utf8') !== item.after) throw new Error('Los datos operativos cambiaron durante la transacción');
}

// Solo se llama con el bloqueo de instancia y ambos bloqueos de servicio.
export async function commitContactTransaction(config, changes, hooks = {}, type = 'register-contact') {
  await assertNoContactTransaction(config);
  const fields = transactionFields[type];
  if (!fields) throw new Error('Tipo de transacción inválido');
  const paths = [config.contactsFile, config.unknownContactsFile, config.identitiesFile, config.conversationsFile, config.botSentFile,
    config.datasetPointerFile, config.initMarkerFile, config.instanceLockFile, contactJournalPath(config)];
  if (new Set(paths.map(normalized)).size !== paths.length) throw new Error('Las rutas de transacción deben ser distintas');
  const snapshots = {};
  const originals = {};
  const versions = {};
  for (const field of fields) {
    const { raw, fingerprint } = await stableRead(config[field]);
    const data = JSON.parse(raw);
    if (!validateDatasetFile(field, data)) throw new Error('Datos operativos inválidos');
    snapshots[field] = data;
    originals[field] = raw;
    versions[field] = fingerprint;
  }
  const files = [];
  for (const field of fields) {
    const data = snapshots[field];
    const next = changes[field](structuredClone(data), snapshots);
    if (!validateDatasetFile(field, next)) throw new Error('Datos operativos preparados inválidos');
    files.push({ field, path: resolve(config[field]), before: originals[field], after: JSON.stringify(next) === JSON.stringify(data) ? originals[field] : JSON.stringify(next, null, field === 'conversationsFile' ? 0 : 2) });
  }
  const pointer = await optional(config.datasetPointerFile);
  const marker = await optional(config.initMarkerFile);
  const identities = (await stableRead(config.identitiesFile)).raw;
  if (!validateDatasetFile('identitiesFile', JSON.parse(identities))) throw new Error('Identidades inválidas');
  if ((pointer === null) !== (marker === null)) throw new Error('Falta la referencia o el marcador para la transacción operativa');
  if (pointer !== null) {
    const parsed = JSON.parse(pointer);
    if (parsed?.version !== 1 || !parsed.files) throw new Error('Referencia activa inválida para la transacción');
    const markerData = JSON.parse(marker);
    if (markerData?.version !== 1 || typeof markerData.pointerFile !== 'string' || normalized(await realpath(markerData.pointerFile)) !== normalized(await realpath(config.datasetPointerFile))) throw new Error('Marcador inválido para la transacción operativa');
    for (const field of [...fields, 'identitiesFile']) {
      if (typeof parsed.files[field] !== 'string' || normalized(await realpath(parsed.files[field])) !== normalized(await realpath(config[field]))) throw new Error('La referencia activa no corresponde a los datos de la transacción');
    }
  }
  const changed = files.filter((item) => item.before !== item.after);
  if (changed.length <= 1) {
    if (await optional(config.datasetPointerFile) !== pointer || await optional(config.initMarkerFile) !== marker || await readFile(config.identitiesFile, 'utf8') !== identities) throw new Error('La referencia, marcador o identidades cambiaron durante la operación');
    for (const item of files) if (await existingFileFingerprint(config[item.field]) !== versions[item.field]) throw new Error('Los datos operativos cambiaron antes de escribir');
    if (changed.length) await writeExistingJson(config[changed[0].field], JSON.parse(changed[0].after), { expectedFingerprint: versions[changed[0].field], compact: changed[0].field === 'conversationsFile' });
    return;
  }
  const payload = { version: 1, type, pointer, marker, identities, files };
  const journal = { ...payload, checksum: digest(JSON.stringify(payload)) };
  const path = contactJournalPath(config);
  const handle = await open(path, 'wx', 0o600);
  try { await handle.writeFile(JSON.stringify(journal)); await handle.sync(); }
  finally { await handle.close(); }
  if (hooks.afterJournal) await hooks.afterJournal();
  await applyJournal(config, journal, hooks);
  if (hooks.beforeRemoveJournal) await hooks.beforeRemoveJournal();
  if (await readFile(path, 'utf8') !== JSON.stringify(journal)) throw new Error('La transacción cambió antes de completarse');
  await unlink(path);
}

// Recuperación antes de conectar el bot y mientras se conserva el bloqueo de instancia.
export async function recoverContactTransaction(config) {
  const path = contactJournalPath(config);
  const raw = await optional(path);
  if (raw === null) return false;
  let journal;
  try { journal = JSON.parse(raw); } catch { throw new Error('Transacción operativa incompleta; conserva los archivos y revisa manualmente'); }
  await applyJournal(config, journal);
  if (await readFile(path, 'utf8') !== raw) throw new Error('La transacción cambió durante la recuperación');
  await unlink(path);
  return true;
}
