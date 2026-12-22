import { readFile, mkdir, realpath, lstat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { writeExistingJson, writeNewJson, writeNewFileSynced, existingFileFingerprint } from '../utils/fileUtils.js';
import { acquireInstanceLock } from '../utils/instanceLock.js';
import { loadActiveDataset } from '../config/activeDataset.js';
import { validateDatasetFile } from '../utils/dataSchemas.js';
import { assertOperationalDataset } from '../config/operationalData.js';
import { isEchoDescriptor, verifyEchoDirectory } from '../services/echoFileStore.js';
import { assertNoContactTransaction } from '../services/contactTransaction.js';

const plainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const digest = (value) => createHash('sha256').update(value).digest('hex');
const DATASET = { 'contacts.json': 'contactsFile', 'unknownContacts.json': 'unknownContactsFile', 'conversations.json': 'conversationsFile', 'identities.json': 'identitiesFile' };

function parseArguments(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    if (!['--lid', '--phone', '--canonical', '--output', '--decisions'].includes(key) || !args[i + 1] || options[key]) {
      throw new Error('Uso: pnpm reconcile --lid <número@lid> --phone <número> --canonical <lid|phone> --output <carpeta-nueva>');
    }
    options[key] = args[i + 1];
  }
  if (!/^\d+@lid$/.test(options['--lid'] || '') || !/^\d+$/.test(options['--phone'] || '') ||
      !['lid', 'phone'].includes(options['--canonical']) || !options['--output']) {
    throw new Error('Indica LID, teléfono, clave canónica (lid o phone) y una carpeta de salida nueva');
  }
  return { lid: options['--lid'], phone: options['--phone'], canonical: options['--canonical'], output: options['--output'], decisionsFile: options['--decisions'] };
}

function combineRecords(records, lid, phone, canonical, isContact, preferredIndex) {
  if (records.some((item) => !plainObject(item) || typeof item.phone !== 'string')) throw new Error('Lista de contactos inválida');
  const selected = records.filter((item) => item.phone === lid || item.phone === phone);
  const duplicates = selected.filter((item) => item.phone === lid).length > 1 || selected.filter((item) => item.phone === phone).length > 1;
  if (duplicates && (!Number.isInteger(preferredIndex) || !selected.includes(records[preferredIndex]))) {
    throw new Error('Hay registros duplicados con la misma clave; indica su índice preferido en decisiones');
  }
  if (!selected.length) return records;
  const preferred = duplicates ? records[preferredIndex] : selected.find((item) => item.phone === canonical) || selected[0];
  const ordered = [...selected.filter((item) => item !== preferred), preferred];
  if (isContact && selected.some((item) => item.leadData != null && !plainObject(item.leadData))) throw new Error('leadData inválido');
  const merged = { ...Object.assign({}, ...ordered), phone: canonical };
  if (isContact && selected.some((item) => item.leadData != null)) {
    merged.leadData = Object.assign({}, ...ordered.map((item) => item.leadData || {}));
  }
  return [...records.filter((item) => item.phone !== lid && item.phone !== phone), merged];
}

function combineConversations(conversations, lid, phone, canonical, now) {
  if (!plainObject(conversations)) throw new Error('Registro de conversaciones inválido');
  const records = [conversations[lid], conversations[phone]].filter((value) => value !== undefined);
  if (!records.length) return conversations;
  if (records.some((record) => !plainObject(record) || !Array.isArray(record.history) || typeof record.state !== 'string')) {
    throw new Error('Conversación inválida; no se puede conciliar');
  }
  const date = (value) => Number.isFinite(Date.parse(value)) ? Date.parse(value) : 0;
  const preferred = conversations[canonical] || records[0];
  const latest = [...records].sort((a, b) => date(b.updatedAt) - date(a.updatedAt))[0];
  const active = records.filter((item) => item.state === 'HUMAN_MODE' && date(item.humanModeUntil) > now)
    .sort((a, b) => date(b.humanModeUntil) - date(a.humanModeUntil))[0];
  const merged = { ...records.find((item) => item !== preferred), ...preferred, ...latest };
  const receipts = {};
  const originalKeys = new Set(records.flatMap((record) => Object.keys(record.messageReceipts || {})));
  const isPossible = (receipt) => receipt.status === 'possible-duplicate' || (receipt.status === 'reviewed' && receipt.reviewedFrom === 'possible-duplicate');
  for (const record of records) for (const [key, receipt] of Object.entries(record.messageReceipts || {})) {
    if (receipts[key] && JSON.stringify(receipts[key]) !== JSON.stringify(receipt)) {
      const previous = receipts[key];
      if (previous.fingerprint !== receipt.fingerprint || isPossible(previous) === isPossible(receipt)) {
        throw new Error('Los registros de mensajes coinciden con datos distintos; conserva ambos conjuntos y revisa el conflicto');
      }
      const saved = isPossible(previous) ? previous : receipt;
      const preservedKey = digest(`preserved-receipt:${key}:${JSON.stringify(saved)}`);
      if (originalKeys.has(preservedKey) || receipts[preservedKey]) throw new Error('No se puede conservar el recibo ambiguo sin colisión');
      receipts[preservedKey] = saved;
      receipts[key] = isPossible(previous) ? receipt : previous;
      continue;
    }
    receipts[key] = receipt;
  }
  if (records.some((record) => record.messageReceipts !== undefined)) merged.messageReceipts = receipts;
  if (active) {
    merged.state = 'HUMAN_MODE';
    merged.humanModeUntil = active.humanModeUntil;
    merged.stateBeforeHuman = active.stateBeforeHuman || 'WAITING_REASON';
  }
  merged.history = records.flatMap((record) => record.history).sort((a, b) => date(a.timestamp) - date(b.timestamp));
  const result = { ...conversations };
  delete result[lid];
  delete result[phone];
  result[canonical] = merged;
  return result;
}

export async function createReconciliation({ lid, phone, canonical, output, decisionsFile }, paths = env, now = Date.now()) {
  await assertNoContactTransaction(paths);
  if (!/^\d+@lid$/.test(lid || '') || !/^\d+$/.test(phone || '') || !['lid', 'phone'].includes(canonical) || !output) {
    throw new Error('Parámetros de conciliación inválidos');
  }
  const files = {
    'contacts.json': paths.contactsFile,
    'unknownContacts.json': paths.unknownContactsFile,
    'conversations.json': paths.conversationsFile,
    'identities.json': paths.identitiesFile
  };
  const entries = Object.entries(files);
  const realPaths = await Promise.all(entries.map(([, file]) => realpath(file)));
  if (new Set(realPaths.map((path) => process.platform === 'win32' ? path.toLowerCase() : path)).size !== entries.length) {
    throw new Error('Las rutas de origen deben ser archivos distintos');
  }
  const raw = Object.fromEntries(await Promise.all(entries.map(async ([name, file]) => [name, await readFile(file, 'utf8')])));
  const data = Object.fromEntries(Object.entries(raw).map(([name, content]) => [name, JSON.parse(content)]));
  const identities = data['identities.json'];
  if (!Array.isArray(identities) || identities.some((entry) => !plainObject(entry) || !/^\d+@lid$/.test(entry.lid || '') ||
      !/^\d+$/.test(entry.phone || '') || ![null, entry.lid, entry.phone].includes(entry.canonical))) throw new Error('Registro de identidades inválido');
  const relatedIndices = identities.map((entry, index) => entry.lid === lid || entry.phone === phone ? index : -1).filter((index) => index >= 0);
  const decisions = decisionsFile ? JSON.parse(await readFile(decisionsFile, 'utf8')) : null;
  if (decisions !== null && !plainObject(decisions)) throw new Error('Archivo de decisiones inválido');
  let selectedIndex;
  if (relatedIndices.length === 1 && identities[relatedIndices[0]].lid === lid && identities[relatedIndices[0]].phone === phone && identities[relatedIndices[0]].canonical === null) {
    selectedIndex = relatedIndices[0];
  } else {
    if (!decisions || !Number.isInteger(decisions.selectedIndex) || !Array.isArray(decisions.rejectedIndices)) {
      throw new Error('El par debe ser un conflicto único o requerir decisiones explícitas con índices');
    }
    selectedIndex = decisions.selectedIndex;
    const selected = identities[selectedIndex];
    const rejected = decisions.rejectedIndices;
    if (!selected || selected.lid !== lid || selected.phone !== phone || !relatedIndices.includes(selectedIndex) ||
        rejected.some((index) => !Number.isInteger(index)) || new Set(rejected).size !== rejected.length ||
        JSON.stringify([...rejected].sort((a, b) => a - b)) !== JSON.stringify(relatedIndices.filter((index) => index !== selectedIndex))) {
      throw new Error('Las decisiones no cubren exactamente las asociaciones relacionadas');
    }
  }
  if (!Array.isArray(data['contacts.json']) || !Array.isArray(data['unknownContacts.json'])) throw new Error('Listas de contactos inválidas');
  const chosen = canonical === 'lid' ? lid : phone;
  const reconciled = {
    'contacts.json': combineRecords(data['contacts.json'], lid, phone, chosen, true, decisions?.preferredContactIndex),
    'unknownContacts.json': combineRecords(data['unknownContacts.json'], lid, phone, chosen, false, decisions?.preferredUnknownIndex),
    'conversations.json': combineConversations(data['conversations.json'], lid, phone, chosen, now),
    'identities.json': identities.flatMap((entry, index) => index === selectedIndex ? [{ ...entry, canonical: chosen }] : relatedIndices.includes(index) ? [] : [entry])
  };
  const pair = data['contacts.json'].filter((item) => item.phone === lid || item.phone === phone);
  const differences = (left, right) => Object.keys({ ...left, ...right }).filter((key) =>
    key !== 'phone' && JSON.stringify(left?.[key]) !== JSON.stringify(right?.[key]));
  const allDifferences = (items) => [...new Set(items.slice(1).flatMap((item) => differences(items[0], item)))];
  const conflictingFields = allDifferences(pair);
  const conflictingLeadFields = allDifferences(pair.map((item) => item.leadData || {}));
  const unknownPair = data['unknownContacts.json'].filter((item) => item.phone === lid || item.phone === phone);
  const conflictingUnknownFields = allDifferences(unknownPair);
  const destination = resolve(output);
  await mkdir(destination, { mode: 0o700 }); // Debe ser nueva: jamás sobrescribir un paquete.
  await mkdir(join(destination, 'original'), { mode: 0o700 });
  await mkdir(join(destination, 'conciliado'), { mode: 0o700 });
  for (const [name] of entries) {
    await writeNewFileSynced(join(destination, 'original', name), raw[name]);
    await writeNewFileSynced(join(destination, 'conciliado', name), json(reconciled[name]));
  }
  for (const [name, file] of entries) {
    if (await readFile(file, 'utf8') !== raw[name]) throw new Error('Los datos originales cambiaron; el paquete quedó incompleto. Detén el bot y repite en otra carpeta');
  }
  const sourceFiles = Object.fromEntries(entries.map(([name], index) => [name, realPaths[index]]));
  const proposalDigests = Object.fromEntries(entries.map(([name]) => [name, digest(json(reconciled[name]))]));
  await writeNewFileSynced(join(destination, 'LISTO.json'), json({ lid, phone, canonical: chosen, sourceFiles, createdAt: new Date().toISOString(),
    proposalDigests,
    selection: { selectedIndex, rejectedIndices: relatedIndices.filter((index) => index !== selectedIndex), preferredContactIndex: decisions?.preferredContactIndex ?? null, preferredUnknownIndex: decisions?.preferredUnknownIndex ?? null },
    conflictingContactFields: conflictingFields, conflictingLeadFields, conflictingUnknownFields,
    decisions: 'En contactos prevalece el registro preferido explícitamente para duplicados o la clave canónica; en leadData se agregan campos distintos y prevalecen valores de ese registro. Conversación: estado más reciente, salvo modo humano activo; se combinan historiales. Los originales preservan todas las variantes.',
    notice: 'Revisar los cuatro archivos conciliados frente a original. El bot debe estar detenido; no se aplicó ningún cambio.' }));
  return destination;
}

export async function verifyReconciliation(output) {
  const destination = resolve(output);
  const manifest = JSON.parse(await readFile(join(destination, 'LISTO.json'), 'utf8'));
  const names = ['contacts.json', 'unknownContacts.json', 'conversations.json', 'identities.json'];
  if (!plainObject(manifest) || !plainObject(manifest.sourceFiles) || names.some((name) => typeof manifest.sourceFiles[name] !== 'string')) {
    throw new Error('Manifiesto de paquete inválido');
  }
  for (const name of names) {
    const saved = await readFile(join(destination, 'original', name), 'utf8');
    if (await readFile(manifest.sourceFiles[name], 'utf8') !== saved) throw new Error(`El origen cambió: ${name}`);
    JSON.parse(await readFile(join(destination, 'conciliado', name), 'utf8'));
    if (manifest.proposalDigests && digest(await readFile(join(destination, 'conciliado', name), 'utf8')) !== manifest.proposalDigests[name]) {
      throw new Error(`La propuesta cambió: ${name}`);
    }
  }
  return true;
}

export async function applyReconciliation(output, config = env, hooks = {}) {
  const release = await acquireInstanceLock(config.instanceLockFile);
  try {
    await assertNoContactTransaction(config);
    const current = { ...config };
    if (config.initMarkerFile) await assertOperationalDataset(current);
    else await loadActiveDataset(current);
    let originalPointer;
    let pointerFingerprint;
    try { originalPointer = await readFile(config.datasetPointerFile, 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (originalPointer !== undefined) {
      pointerFingerprint = await existingFileFingerprint(config.datasetPointerFile);
      if (await readFile(config.datasetPointerFile, 'utf8') !== originalPointer) throw new Error('La referencia activa cambió durante la preparación');
    }
    const originalMarker = config.initMarkerFile ? await readFile(config.initMarkerFile, 'utf8') : undefined;
    const verified = { ...config };
    if (config.initMarkerFile) await assertOperationalDataset(verified);
    else await loadActiveDataset(verified);
    for (const field of [...Object.values(DATASET), 'botSentFile']) {
      const left = await realpath(current[field]);
      const right = await realpath(verified[field]);
      if ((process.platform === 'win32' ? left.toLowerCase() : left) !== (process.platform === 'win32' ? right.toLowerCase() : right)) throw new Error('El conjunto activo cambió durante la preparación');
    }
    let verifiedPointer;
    try { verifiedPointer = await readFile(config.datasetPointerFile, 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (verifiedPointer !== originalPointer || (originalMarker !== undefined && await readFile(config.initMarkerFile, 'utf8') !== originalMarker)) throw new Error('La referencia o marcador cambió durante la preparación');
    const destination = resolve(output);
    const manifest = JSON.parse(await readFile(join(destination, 'LISTO.json'), 'utf8'));
    if (!manifest.proposalDigests || Object.keys(DATASET).some((name) => !/^[a-f0-9]{64}$/.test(manifest.proposalDigests[name] || ''))) {
      throw new Error('El paquete no tiene comprobaciones de integridad; genera uno nuevo');
    }
    await verifyReconciliation(destination);
    for (const [name, field] of Object.entries(DATASET)) {
      const currentPath = await realpath(current[field]);
      const sourcePath = await realpath(manifest.sourceFiles[name]);
      const normalize = (path) => process.platform === 'win32' ? path.toLowerCase() : path;
      if (normalize(currentPath) !== normalize(sourcePath)) throw new Error('El paquete no corresponde al conjunto activo');
    }
    const pointerPath = await realpath(config.datasetPointerFile).catch((error) => {
      if (error.code === 'ENOENT') return resolve(config.datasetPointerFile);
      throw error;
    });
    const pathsToProtect = [...Object.values(manifest.sourceFiles), config.instanceLockFile, config.botSentFile,
      join(destination, 'LISTO.json'), ...Object.keys(DATASET).flatMap((name) => [join(destination, 'original', name), join(destination, 'conciliado', name)])].filter(Boolean);
    const protectedPaths = await Promise.all(pathsToProtect.map((path) => realpath(path).catch((error) => {
      if (error.code === 'ENOENT') return resolve(path);
      throw error;
    })));
    const normalizePath = (path) => process.platform === 'win32' ? path.toLowerCase() : path;
    if (protectedPaths.some((path) => normalizePath(path) === normalizePath(pointerPath))) {
      throw new Error('La referencia no puede sobrescribir archivos de datos ni el bloqueo');
    }
    const staged = join(destination, `activo-${randomUUID()}`);
    await mkdir(staged, { mode: 0o700 });
    const stagedInfo = await lstat(staged, { bigint: true });
    const pointerFiles = {};
    for (const [name, field] of Object.entries(DATASET)) {
      const content = await readFile(join(destination, 'conciliado', name), 'utf8');
      if (digest(content) !== manifest.proposalDigests[name]) throw new Error(`La propuesta cambió: ${name}`);
      const path = join(staged, name);
      await writeNewFileSynced(path, content);
      pointerFiles[field] = path;
    }
    // Al cambiar los cuatro JSON, no perder la ubicación activa del registro de ecos.
    const botSentFile = await realpath(current.botSentFile);
    const echoRaw = await readFile(botSentFile, 'utf8');
    const echoValue = JSON.parse(echoRaw);
    if (!validateDatasetFile('botSentFile', echoValue)) throw new Error('Registro de ecos inválido');
    if (isEchoDescriptor(echoValue)) await verifyEchoDirectory(botSentFile, echoValue);
    pointerFiles.botSentFile = botSentFile;
    if (hooks.beforeCommit) await hooks.beforeCommit({ staged, pointerFiles });
    await verifyReconciliation(destination);
    const currentStagedInfo = await lstat(staged, { bigint: true });
    if (!currentStagedInfo.isDirectory() || currentStagedInfo.isSymbolicLink() || currentStagedInfo.dev !== stagedInfo.dev || currentStagedInfo.ino !== stagedInfo.ino) throw new Error('El directorio preparado cambió');
    for (const [name, field] of Object.entries(DATASET)) {
      const before = await lstat(pointerFiles[field], { bigint: true });
      if (!before.isFile() || before.isSymbolicLink()) throw new Error(`Los datos preparados cambiaron: ${name}`);
      const content = await readFile(pointerFiles[field], 'utf8');
      const after = await lstat(pointerFiles[field], { bigint: true });
      if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) throw new Error(`Los datos preparados cambiaron: ${name}`);
      if (digest(content) !== manifest.proposalDigests[name] || !validateDatasetFile(field, JSON.parse(content))) throw new Error(`Los datos preparados cambiaron: ${name}`);
    }
    if (await readFile(botSentFile, 'utf8') !== echoRaw) throw new Error('El registro de ecos cambió durante la conciliación');
    if (isEchoDescriptor(echoValue)) await verifyEchoDirectory(botSentFile, echoValue);
    if (originalMarker !== undefined && await readFile(config.initMarkerFile, 'utf8') !== originalMarker) throw new Error('El marcador cambió durante la conciliación');
    const pointer = { version: 1, files: pointerFiles };
    if (originalPointer === undefined) {
      await writeNewJson(config.datasetPointerFile, pointer);
    } else {
      if (await readFile(config.datasetPointerFile, 'utf8') !== originalPointer) throw new Error('La referencia activa cambió durante la conciliación');
      await writeExistingJson(config.datasetPointerFile, pointer, { expectedFingerprint: pointerFingerprint });
    }
    if (hooks.afterCommit) await hooks.afterCommit();
    return { staged, pointer: config.datasetPointerFile };
  } finally {
    await release();
  }
}

async function main() {
  if (process.argv[2] === '--apply' && process.argv.length === 4) {
    const result = await applyReconciliation(process.argv[3]);
    console.log(`Referencia actualizada: ${result.pointer}. El bot podrá cargar el conjunto ${result.staged}.`);
    return;
  }
  if (process.argv[2] === '--verify' && process.argv.length === 4) {
    await verifyReconciliation(process.argv[3]);
    console.log('Los orígenes coinciden con el paquete y los cuatro JSON conciliados se pueden leer.');
    return;
  }
  const options = parseArguments(process.argv.slice(2));
  const release = await acquireInstanceLock(env.instanceLockFile);
  try {
    await assertOperationalDataset(env);
    const destination = await createReconciliation(options);
    console.log(`Paquete creado en ${destination}. Revisa LISTO.json y las copias; no se modificaron los datos activos.`);
  } finally {
    await release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(`No se generó un paquete listo: ${error.message}`); process.exitCode = 1; });
}
