import { readFile, mkdir, realpath, stat } from 'node:fs/promises';
import { dirname, resolve, relative, isAbsolute, sep } from 'node:path';
import { loadActiveDataset } from './activeDataset.js';
import { validateDatasetFile } from '../utils/dataSchemas.js';
import { writeExistingJson, writeNewFileSynced } from '../utils/fileUtils.js';
import { isEchoDescriptor, verifyEchoDirectory, createEchoStore, echoDirectoryFingerprint } from '../services/echoFileStore.js';
import { assertNoContactTransaction, contactJournalPath, recoverContactTransaction } from '../services/contactTransaction.js';

export const OPERATIONAL_FIELDS = ['contactsFile', 'unknownContactsFile', 'conversationsFile', 'identitiesFile', 'botSentFile'];
const normal = (path) => process.platform === 'win32' ? path.toLowerCase() : path;

async function optionalRead(path) {
  try { return await readFile(path, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function absolutePath(path) {
  try { return await realpath(path); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const parent = await realpath(dirname(resolve(path)));
    return resolve(parent, path.split(/[\\/]/).at(-1));
  }
}

function validateData(field, raw) {
  const value = JSON.parse(raw);
  if (!validateDatasetFile(field, value)) throw new Error(`Archivo operativo inválido: ${field}`);
}

// Call only while holding the shared instance lock. Creation is always explicit.
export async function initializeOperationalData(config, { mode, createMissing = false } = {}) {
  await assertNoContactTransaction(config);
  if (!['new', 'adopt'].includes(mode) || (mode === 'new' && createMissing)) throw new Error('Modo de inicialización inválido');
  if (await optionalRead(config.initMarkerFile) !== null) throw new Error('La instalación ya tiene marcador; no se reinicializa');
  const originalPointer = await optionalRead(config.datasetPointerFile);
  if (mode === 'new' && originalPointer !== null) throw new Error('Ya existe una referencia; no es una instalación nueva');
  const selected = { ...config };
  if (originalPointer !== null) await loadActiveDataset(selected, { required: true });
  const allPaths = [...OPERATIONAL_FIELDS.map((field) => selected[field]), config.datasetPointerFile, config.initMarkerFile, config.instanceLockFile, contactJournalPath(config)];
  if (allPaths.some((path) => typeof path !== 'string' || !path)) throw new Error('Faltan rutas de datos');
  for (const path of allPaths) await mkdir(dirname(resolve(path)), { recursive: true });
  const resolvedPaths = await Promise.all(allPaths.map(absolutePath));
  if (new Set(resolvedPaths.map(normal)).size !== resolvedPaths.length) throw new Error('Las rutas de datos, referencia, marcador y bloqueo deben ser distintas');
  const authDir = await realpath(config.authFolder).catch((error) => error.code === 'ENOENT' ? resolve(config.authFolder) : Promise.reject(error));
  for (const path of resolvedPaths) {
    const rel = relative(authDir, path);
    if (!rel || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))) throw new Error('Las rutas de datos no pueden estar en la carpeta de credenciales');
  }
  const contents = await Promise.all(OPERATIONAL_FIELDS.map((field) => optionalRead(selected[field])));
  if (mode === 'new' && contents.some((raw) => raw !== null)) throw new Error('Ya existen datos; usa adopción tras revisarlos');
  if (mode === 'adopt' && contents.some((raw) => raw === null) && !createMissing) throw new Error('Faltan archivos; recupera un respaldo o reconoce explícitamente los faltantes');
  contents.forEach((raw, index) => { if (raw !== null) validateData(OPERATIONAL_FIELDS[index], raw); });
  const echoIndex = OPERATIONAL_FIELDS.indexOf('botSentFile');
  if (contents[echoIndex] !== null) {
    const value = JSON.parse(contents[echoIndex]);
    if (isEchoDescriptor(value)) await verifyEchoDirectory(selected.botSentFile, value);
  }
  for (let index = 0; index < OPERATIONAL_FIELDS.length; index++) {
    if (contents[index] === null) {
      const field = OPERATIONAL_FIELDS[index];
      const value = field === 'conversationsFile' ? '{}' : field === 'botSentFile'
        ? JSON.stringify(await createEchoStore(selected[field], [])) : '[]';
      await writeNewFileSynced(selected[field], `${value}\n`);
    }
  }
  const files = Object.fromEntries(await Promise.all(OPERATIONAL_FIELDS.map(async (field) => [field, await realpath(selected[field])])));
  const previous = originalPointer === null ? {} : JSON.parse(originalPointer);
  const pointer = { ...previous, version: 1, files: { ...previous.files, ...files } };
  if (originalPointer === null) await writeNewFileSynced(config.datasetPointerFile, JSON.stringify(pointer, null, 2));
  else {
    if (await readFile(config.datasetPointerFile, 'utf8') !== originalPointer) throw new Error('La referencia cambió durante la adopción');
    await writeExistingJson(config.datasetPointerFile, pointer);
  }
  const pointerFile = await realpath(config.datasetPointerFile);
  await writeNewFileSynced(config.initMarkerFile, JSON.stringify({ version: 1, pointerFile }, null, 2));
}

export async function assertOperationalDataset(config, { allowPending = false } = {}) {
  if (!allowPending) await assertNoContactTransaction(config);
  let marker;
  try { marker = JSON.parse(await readFile(config.initMarkerFile, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') throw new Error('Falta el marcador de datos; inicializa o adopta la instalación explícitamente');
    throw error;
  }
  if (marker?.version !== 1 || typeof marker.pointerFile !== 'string' || !isAbsolute(marker.pointerFile)) throw new Error('Marcador de datos inválido');
  const actualPointer = await realpath(config.datasetPointerFile);
  if (normal(actualPointer) !== normal(marker.pointerFile)) throw new Error('La referencia no coincide con el marcador');
  await loadActiveDataset(config, { required: true, requireAll: true });
}

// El llamador debe mantener el bloqueo de instancia antes de preparar el arranque.
export async function prepareOperationalDataset(config) {
  await assertOperationalDataset(config, { allowPending: true });
  const recovered = await recoverContactTransaction(config);
  await assertOperationalDataset(config);
  await enableOperationalGuard(config);
  return recovered;
}

let guard;
export async function enableOperationalGuard(config) {
  const marker = await readFile(config.initMarkerFile, 'utf8');
  const pointer = await readFile(config.datasetPointerFile, 'utf8');
  const markerData = JSON.parse(marker);
  if (markerData?.version !== 1 || typeof markerData.pointerFile !== 'string' ||
      normal(markerData.pointerFile) !== normal(await realpath(config.datasetPointerFile))) {
    throw new Error('El marcador cambió durante el arranque');
  }
  const parsed = JSON.parse(pointer);
  if (parsed?.version !== 1 || !parsed.files) throw new Error('Referencia inválida al activar protección');
  for (const field of OPERATIONAL_FIELDS) {
    if (typeof parsed.files[field] !== 'string' || !isAbsolute(parsed.files[field]) ||
        normal(await realpath(parsed.files[field])) !== normal(await realpath(config[field]))) {
      throw new Error('El conjunto activo cambió durante el arranque');
    }
  }
  if (marker !== await readFile(config.initMarkerFile, 'utf8') || pointer !== await readFile(config.datasetPointerFile, 'utf8')) {
    throw new Error('Cambió la referencia o el marcador durante el arranque');
  }
  const echoRaw = await readFile(config.botSentFile, 'utf8');
  const echoValue = JSON.parse(echoRaw);
  const echoFingerprint = isEchoDescriptor(echoValue) ? await verifyEchoDirectory(config.botSentFile, echoValue) : null;
  guard = { paths: OPERATIONAL_FIELDS.map((field) => config[field]), markerPath: config.initMarkerFile, pointerPath: config.datasetPointerFile, marker, pointer, echoFile: config.botSentFile, echoRaw, echoValue, echoFingerprint, config: { datasetPointerFile: config.datasetPointerFile } };
}

export async function checkOperationalGuard() {
  if (!guard) return;
  await assertNoContactTransaction(guard.config);
  const [marker, pointer] = await Promise.all([readFile(guard.markerPath, 'utf8'), readFile(guard.pointerPath, 'utf8')]);
  if (marker !== guard.marker || pointer !== guard.pointer) throw new Error('Cambió la referencia o el marcador mientras el bot estaba activo');
  for (const path of guard.paths) {
    const info = await stat(path);
    if (!info.isFile()) throw new Error(`Falta un archivo operativo regular: ${path}`);
  }
  if (isEchoDescriptor(guard.echoValue)) {
    if (await readFile(guard.echoFile, 'utf8') !== guard.echoRaw) throw new Error('Cambió el descriptor de ecos mientras el bot estaba activo');
    const current = await echoDirectoryFingerprint(guard.echoFile, guard.echoValue);
    if (current !== guard.echoFingerprint) guard.echoFingerprint = await verifyEchoDirectory(guard.echoFile, guard.echoValue);
  }
}
