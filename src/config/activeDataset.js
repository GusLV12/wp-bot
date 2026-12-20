import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { validateDatasetFile } from '../utils/dataSchemas.js';
import { isEchoDescriptor, verifyEchoDirectory } from '../services/echoFileStore.js';

export const DATASET_FIELDS = ['contactsFile', 'unknownContactsFile', 'conversationsFile', 'identitiesFile'];

// Resolve the complete dataset before any services read their cached files.
export async function loadActiveDataset(config, { required = false, requireAll = false } = {}) {
  let raw;
  try { raw = await readFile(config.datasetPointerFile, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT' && !required) return; throw error; }
  const pointer = JSON.parse(raw);
  if (pointer?.version !== 1 || !pointer.files || DATASET_FIELDS.some((field) => typeof pointer.files[field] !== 'string' || !isAbsolute(pointer.files[field]))) {
    throw new Error('Referencia de conjunto de datos inválida');
  }
  const fields = pointer.files.botSentFile === undefined ? DATASET_FIELDS : [...DATASET_FIELDS, 'botSentFile'];
  if (requireAll && fields.length !== 5) throw new Error('La referencia no incluye el registro de ecos; adopta o recupera los datos');
  if (fields.some((field) => typeof pointer.files[field] !== 'string' || !isAbsolute(pointer.files[field]))) throw new Error('Referencia de conjunto de datos inválida');
  const actual = await Promise.all(fields.map((field) => realpath(pointer.files[field])));
  if (new Set(actual.map((path) => process.platform === 'win32' ? path.toLowerCase() : path)).size !== fields.length) {
    throw new Error('Las rutas activas deben ser distintas');
  }
  const values = await Promise.all(actual.map(async (path) => JSON.parse(await readFile(path, 'utf8'))));
  if (values.some((value, index) => !validateDatasetFile(fields[index], value))) {
    throw new Error('Conjunto de datos activo inválido');
  }
  const echoIndex = fields.indexOf('botSentFile');
  if (echoIndex >= 0 && isEchoDescriptor(values[echoIndex])) await verifyEchoDirectory(actual[echoIndex], values[echoIndex]);
  fields.forEach((field, index) => { config[field] = actual[index]; });
}
