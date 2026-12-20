import { readFile, mkdir, realpath, lstat } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute, sep, dirname, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { env } from '../config/env.js';
import { loadActiveDataset } from '../config/activeDataset.js';
import { acquireInstanceLock } from '../utils/instanceLock.js';
import { validateDatasetFile } from '../utils/dataSchemas.js';
import { writeExistingJson, writeNewJson, writeNewFileSynced, existingFileFingerprint } from '../utils/fileUtils.js';
import { assertOperationalDataset } from '../config/operationalData.js';
import { readEchoIds, createEchoStore, isEchoDescriptor } from '../services/echoFileStore.js';
import { backupShards, verifyShards, restoreShards } from './shardedRecovery.js';
import { assertNoContactTransaction } from '../services/contactTransaction.js';

const FILES = { 'contacts.json': 'contactsFile', 'unknownContacts.json': 'unknownContactsFile', 'conversations.json': 'conversationsFile', 'identities.json': 'identitiesFile', 'botSentMessages.json': 'botSentFile' };
const hash = (text) => createHash('sha256').update(text).digest('hex');
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const normal = (path) => process.platform === 'win32' ? path.toLowerCase() : path;
const within = (parent, path) => {
  const part = relative(normal(parent), normal(path));
  return !part || (part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part));
};

function validate(name, raw) {
  const value = JSON.parse(raw);
  if (name === 'botSentMessages.json' && !Array.isArray(value)) throw new Error(`Datos inválidos en ${name}`);
  if (!validateDatasetFile(FILES[name], value)) throw new Error(`Datos inválidos en ${name}`);
}

async function realOrResolved(path) {
  let ancestor = resolve(path);
  const missing = [];
  for (;;) {
    try { return resolve(await realpath(ancestor), ...missing); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const parent = dirname(ancestor);
      if (parent === ancestor) throw error;
      missing.unshift(basename(ancestor));
      ancestor = parent;
    }
  }
}

export async function createBackup(output, config = env) {
  if (!output) throw new Error('Indica una carpeta nueva para el respaldo');
  const release = await acquireInstanceLock(config.instanceLockFile);
  try {
    await assertNoContactTransaction(config);
    const current = { ...config };
    let initialized = false;
    if (current.initMarkerFile) {
      try { await readFile(current.initMarkerFile, 'utf8'); initialized = true; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (initialized) await assertOperationalDataset(current);
    else await loadActiveDataset(current);
    const entries = Object.entries(FILES);
    const paths = await Promise.all(entries.map(([, field]) => realpath(current[field])));
    if (new Set(paths.map(normal)).size !== paths.length) throw new Error('Los archivos de datos deben ser distintos');
    const raw = Object.fromEntries(await Promise.all(entries.map(async ([name], index) => [name, await readFile(paths[index], 'utf8')])));
    const echoOriginal = raw['botSentMessages.json'];
    const echoDescriptor = JSON.parse(echoOriginal);
    if (isEchoDescriptor(echoDescriptor)) {
      for (const [name] of entries) if (name !== 'botSentMessages.json') validate(name, raw[name]);
      const destination = resolve(output);
      const echoDirectory = await realpath(join(dirname(current.botSentFile), echoDescriptor.directory));
      if (within(echoDirectory, await realOrResolved(destination))) throw new Error('El respaldo no puede crearse dentro de las particiones activas');
      await mkdir(destination, { mode: 0o700 });
      for (const [name] of entries) if (name !== 'botSentMessages.json') await writeNewFileSynced(join(destination, name), raw[name]);
      const echo = await backupShards(current.botSentFile, join(destination, 'botSentMessages.json'));
      for (const [name, field] of entries) if (await readFile(current[field], 'utf8') !== raw[name]) throw new Error('Los datos cambiaron; el respaldo está incompleto');
      await verifyShards(join(destination, 'botSentMessages.json'), echo.hashes, echo.descriptor);
      const hashes = Object.fromEntries(entries.map(([name]) => [name, hash(raw[name])]));
      const sources = Object.fromEntries(entries.map(([name], index) => [name, paths[index]]));
      await writeNewFileSynced(join(destination, 'RESPALDO.json'), json({ version: 2, createdAt: new Date().toISOString(), hashes, shardHashes: echo.hashes, sources, echoFormat: 'sharded-jsonl', excludes: ['credenciales de WhatsApp', 'configuración .env'] }));
      return destination;
    }
    const echo = await readEchoIds(current.botSentFile);
    if (echo.format === 'sharded-jsonl') raw['botSentMessages.json'] = json(echo.ids);
    for (const [name] of entries) validate(name, raw[name]);
    const destination = resolve(output);
    await mkdir(destination, { mode: 0o700 });
    for (const [name] of entries) await writeNewFileSynced(join(destination, name), raw[name]);
    for (const [name, field] of entries) {
      if (await readFile(current[field], 'utf8') !== (field === 'botSentFile' ? echoOriginal : raw[name])) throw new Error('Los datos cambiaron; el respaldo está incompleto');
    }
    const confirmedEcho = await readEchoIds(current.botSentFile);
    if (confirmedEcho.format !== echo.format || JSON.stringify([...new Set(confirmedEcho.ids)].sort()) !== JSON.stringify([...new Set(echo.ids)].sort())) throw new Error('Los IDs cambiaron; el respaldo está incompleto');
    const hashes = Object.fromEntries(entries.map(([name]) => [name, hash(raw[name])]));
    const sources = Object.fromEntries(entries.map(([name], index) => [name, paths[index]]));
    await writeNewFileSynced(join(destination, 'RESPALDO.json'), json({ version: 1, createdAt: new Date().toISOString(), hashes, sources, echoFormat: echo.format, excludes: ['credenciales de WhatsApp', 'configuración .env'] }));
    return destination;
  } finally { await release(); }
}

export async function readVerifiedBackup(snapshot) {
  const destination = resolve(snapshot);
  const manifest = JSON.parse(await readFile(join(destination, 'RESPALDO.json'), 'utf8'));
  if (![1, 2].includes(manifest?.version) || !manifest.hashes || Object.keys(FILES).some((name) => !/^[a-f0-9]{64}$/.test(manifest.hashes[name] || ''))) {
    throw new Error('Manifiesto de respaldo inválido');
  }
  const raw = {};
  for (const name of Object.keys(FILES)) {
    raw[name] = await readFile(join(destination, name), 'utf8');
    if (hash(raw[name]) !== manifest.hashes[name]) throw new Error(`El respaldo fue alterado: ${name}`);
    if (manifest.version === 2 && name === 'botSentMessages.json') {
      if (manifest.echoFormat !== 'sharded-jsonl' || !isEchoDescriptor(JSON.parse(raw[name]))) throw new Error('Descriptor de respaldo inválido');
      await verifyShards(join(destination, name), manifest.shardHashes, raw[name]);
    } else validate(name, raw[name]);
  }
  return raw;
}

export async function restoreBackup(snapshot, output, config = env, hooks = {}) {
  if (!snapshot || !output) throw new Error('Indica el respaldo y una carpeta nueva para restaurar');
  const release = await acquireInstanceLock(config.instanceLockFile);
  try {
    await assertNoContactTransaction(config);
    const raw = await readVerifiedBackup(snapshot);
    let originalMarker;
    if (config.initMarkerFile) {
      try { originalMarker = await readFile(config.initMarkerFile, 'utf8'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    const backupManifest = JSON.parse(await readFile(join(resolve(snapshot), 'RESPALDO.json'), 'utf8'));
    if (backupManifest.echoFormat !== undefined && !['json', 'sharded-jsonl'].includes(backupManifest.echoFormat)) throw new Error('Formato de ecos del respaldo inválido');
    const restored = { ...raw };
    let currentEcho;
    let currentIdentities;
    let identityPointer;
    let identityPointerInspected = false;
    let inspectedPointer;
    let incremental = backupManifest.version === 2 && Boolean(hooks.snapshotOnly);
    if (!hooks.snapshotOnly) {
      let pointer;
      let pointerExists = false;
      try { inspectedPointer = await readFile(config.datasetPointerFile, 'utf8'); pointer = JSON.parse(inspectedPointer); pointerExists = true; }
      catch (error) {
        if (error.code !== 'ENOENT') throw new Error('No se puede identificar el registro actual de ecos; revisa los datos o usa --snapshot-only explícitamente');
        if (config.initMarkerFile) {
          try {
            await readFile(config.initMarkerFile, 'utf8');
            throw new Error('Falta la referencia activa; revisa los datos o usa --snapshot-only explícitamente');
          } catch (markerError) { if (markerError.code !== 'ENOENT') throw markerError; }
        }
      }
      if (pointerExists && (!pointer || pointer.version !== 1 || !pointer.files ||
          ['contactsFile', 'unknownContactsFile', 'conversationsFile', 'identitiesFile'].some((field) => typeof pointer.files[field] !== 'string' || !isAbsolute(pointer.files[field])) ||
          (pointer.files.botSentFile !== undefined && (typeof pointer.files.botSentFile !== 'string' || !isAbsolute(pointer.files.botSentFile))))) {
        throw new Error('Referencia activa inválida; revisa los datos o usa --snapshot-only explícitamente');
      }
      const path = pointer?.files?.botSentFile || config.botSentFile;
      const identityPath = pointer?.files?.identitiesFile || config.identitiesFile;
      const identityContent = await readFile(identityPath, 'utf8');
      validate('identities.json', identityContent);
      if (!hooks.acceptIdentityRollback && JSON.stringify(JSON.parse(identityContent)) !== JSON.stringify(JSON.parse(raw['identities.json']))) {
        throw new Error('Las identidades actuales difieren del respaldo; revisa y conserva ambos conjuntos o usa --accept-identity-rollback explícitamente');
      }
      currentIdentities = { path: identityPath, content: identityContent };
      const content = await readFile(path, 'utf8');
      incremental = backupManifest.version === 2 && isEchoDescriptor(JSON.parse(content));
      if (incremental) currentEcho = { path, content, format: 'sharded-jsonl' };
      else {
        if (backupManifest.version === 2) raw['botSentMessages.json'] = json((await readEchoIds(join(resolve(snapshot), 'botSentMessages.json'))).ids);
        const currentStore = await readEchoIds(path);
        const backupIds = JSON.parse(raw['botSentMessages.json']);
        const currentIds = currentStore.ids;
        restored['botSentMessages.json'] = json([...new Set([...backupIds, ...currentIds])]);
        currentEcho = { path, content, ids: [...new Set(currentIds)].sort(), format: currentStore.format, currentCount: new Set(currentIds).size };
      }
    } else {
      let identityPath = config.identitiesFile;
      try {
        let pointer;
        try { identityPointer = await readFile(config.datasetPointerFile, 'utf8'); pointer = JSON.parse(identityPointer); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        identityPointerInspected = true;
        if (pointer !== undefined) {
          if (!pointer || pointer.version !== 1 || !isAbsolute(pointer.files?.identitiesFile || '')) throw new Error('Referencia de identidades inválida');
          identityPath = pointer.files.identitiesFile;
        } else if (config.initMarkerFile) {
          try { await readFile(config.initMarkerFile, 'utf8'); throw new Error('Falta la referencia activa'); }
          catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
        const identityContent = await readFile(identityPath, 'utf8');
        validate('identities.json', identityContent);
        currentIdentities = { path: identityPath, content: identityContent };
        if (!hooks.acceptIdentityRollback && JSON.stringify(JSON.parse(identityContent)) !== JSON.stringify(JSON.parse(raw['identities.json']))) throw new Error('Las identidades actuales difieren del respaldo');
      } catch (error) {
        if (!hooks.acceptIdentityRollback) throw new Error(`No se pueden confirmar las identidades actuales: ${error.message}; revisa y conserva los datos o usa --accept-identity-rollback explícitamente`);
      }
    }
    // La restauración no debe borrar recibos posteriores al respaldo sin una
    // decisión explícita: volverían a procesarse mensajes ya atendidos.
    let currentConversations;
    try {
      let pointer;
      let pointerExists = false;
      try { pointer = JSON.parse(await readFile(config.datasetPointerFile, 'utf8')); pointerExists = true; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (pointerExists && (!pointer || pointer.version !== 1 || !isAbsolute(pointer.files?.conversationsFile || ''))) throw new Error('Referencia de conversaciones inválida');
      if (!pointerExists && config.initMarkerFile) {
        try { await readFile(config.initMarkerFile, 'utf8'); throw new Error('Falta la referencia activa'); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      const path = pointer?.files?.conversationsFile || config.conversationsFile;
      if (!path || (pointer && !isAbsolute(path))) throw new Error('Referencia de conversaciones inválida');
      const content = await readFile(path, 'utf8');
      validate('conversations.json', content);
      currentConversations = { path, content };
      const current = JSON.parse(content);
      const saved = JSON.parse(raw['conversations.json']);
      const receipts = (data) => Object.fromEntries(Object.entries(data).filter(([, value]) => value.messageReceipts && Object.keys(value.messageReceipts).length).map(([key, value]) => [key, value.messageReceipts]));
      if (!hooks.acceptMessageRollback && JSON.stringify(receipts(current)) !== JSON.stringify(receipts(saved))) throw new Error('Los registros de mensajes difieren del respaldo');
    } catch (error) {
      if (!hooks.acceptMessageRollback) throw new Error(`No se pueden confirmar los registros de mensajes: ${error.message}; conserva los datos o usa --accept-message-rollback explícitamente`);
    }
    const destination = resolve(output);
    const pointerPath = await realOrResolved(config.datasetPointerFile);
    if (within(await realOrResolved(snapshot), pointerPath) || within(await realOrResolved(destination), pointerPath)) throw new Error('La referencia no puede sobrescribir el respaldo ni el conjunto restaurado');
    const protectedPaths = await Promise.all([...Object.values(FILES).map((field) => config[field]), config.instanceLockFile,
      join(resolve(snapshot), 'RESPALDO.json'), ...Object.keys(FILES).map((name) => join(resolve(snapshot), name)),
      join(destination, 'referencia-anterior.txt'), join(destination, 'RECUPERACION.json'), ...Object.keys(FILES).map((name) => join(destination, name))].map(realOrResolved));
    if (protectedPaths.some((path) => normal(path) === normal(pointerPath))) throw new Error('La referencia no puede sobrescribir datos, respaldo ni bloqueo');
    const authPath = await realOrResolved(config.authFolder || 'auth');
    const authRelative = relative(authPath, pointerPath);
    if (!authRelative || (authRelative !== '..' && !authRelative.startsWith(`..${sep}`) && !isAbsolute(authRelative))) throw new Error('La referencia no puede estar en la carpeta de credenciales');
    await mkdir(destination, { mode: 0o700 });
    const stagedInfo = await lstat(destination, { bigint: true });
    let oldPointer;
    try { oldPointer = await readFile(config.datasetPointerFile, 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    let pointerFingerprint;
    if (oldPointer !== undefined) {
      pointerFingerprint = await existingFileFingerprint(config.datasetPointerFile);
      if (await readFile(config.datasetPointerFile, 'utf8') !== oldPointer) throw new Error('La referencia activa cambió durante la recuperación');
    }
    if (!hooks.snapshotOnly && oldPointer !== inspectedPointer) throw new Error('La referencia activa cambió durante la recuperación');
    if (hooks.snapshotOnly && identityPointerInspected && oldPointer !== identityPointer) throw new Error('La referencia activa cambió durante la recuperación');
    if (oldPointer !== undefined) await writeNewFileSynced(join(destination, 'referencia-anterior.txt'), oldPointer);
    const pointerFiles = {};
    const sharded = backupManifest.echoFormat === 'sharded-jsonl' || currentEcho?.format === 'sharded-jsonl';
    let incrementalResult;
    for (const [name, field] of Object.entries(FILES)) {
      const path = join(destination, name);
      if (field === 'botSentFile' && incremental) {
        incrementalResult = await restoreShards(join(resolve(snapshot), name), backupManifest.shardHashes, path, currentEcho?.path);
      } else if (field === 'botSentFile' && sharded) {
        const descriptor = await createEchoStore(path, JSON.parse(restored[name]));
        await writeNewFileSynced(path, json(descriptor));
      } else await writeNewFileSynced(path, restored[name]);
      pointerFiles[field] = path;
    }
    await writeNewFileSynced(join(destination, 'RECUPERACION.json'), json({ snapshotOnly: Boolean(hooks.snapshotOnly),
      backupEchoCount: incremental ? incrementalResult.backupCount : new Set(JSON.parse(raw['botSentMessages.json'])).size,
      currentEchoCount: incremental ? incrementalResult.currentCount : currentEcho?.currentCount ?? null,
      restoredEchoCount: incremental ? incrementalResult.restoredCount : new Set(JSON.parse(restored['botSentMessages.json'])).size,
      ...(hooks.acceptIdentityRollback ? { acceptIdentityRollback: true } : {}),
      ...(hooks.acceptMessageRollback ? { acceptMessageRollback: true } : {}) }));
    if (hooks.beforeCommit) await hooks.beforeCommit();
    const currentStagedInfo = await lstat(destination, { bigint: true });
    if (!currentStagedInfo.isDirectory() || currentStagedInfo.isSymbolicLink() || currentStagedInfo.dev !== stagedInfo.dev || currentStagedInfo.ino !== stagedInfo.ino) throw new Error('El directorio preparado cambió');
    const confirmed = await readVerifiedBackup(snapshot);
    if (backupManifest.version === 2) await verifyShards(join(resolve(snapshot), 'botSentMessages.json'), backupManifest.shardHashes, confirmed['botSentMessages.json']);
    for (const name of Object.keys(FILES)) {
      const stagedPath = join(destination, name);
      const before = await lstat(stagedPath, { bigint: true });
      if (!before.isFile() || before.isSymbolicLink()) throw new Error(`Los datos de restauración cambiaron: ${name}`);
      if (name === 'botSentMessages.json' && backupManifest.version === 2 && !incremental) {
        if (JSON.stringify((await readEchoIds(join(resolve(snapshot), name))).ids) !== JSON.stringify(JSON.parse(raw[name]))) throw new Error(`Los datos de restauración cambiaron: ${name}`);
      } else if (confirmed[name] !== raw[name]) throw new Error(`Los datos de restauración cambiaron: ${name}`);
      if (name !== 'botSentMessages.json' || !sharded) {
        if (await readFile(join(destination, name), 'utf8') !== restored[name]) throw new Error(`Los datos de restauración cambiaron: ${name}`);
      } else if (incremental) {
        await verifyShards(join(destination, name), incrementalResult.outputHashes, incrementalResult.descriptorContent);
      } else {
        const staged = await readEchoIds(join(destination, name));
        if (staged.format !== 'sharded-jsonl' || JSON.stringify(staged.ids) !== JSON.stringify([...new Set(JSON.parse(restored[name]))].sort())) throw new Error(`Los datos de restauración cambiaron: ${name}`);
      }
      const after = await lstat(stagedPath, { bigint: true });
      if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) throw new Error(`Los datos de restauración cambiaron: ${name}`);
    }
    if (currentEcho) {
      if (await readFile(currentEcho.path, 'utf8') !== currentEcho.content) throw new Error('El registro actual de ecos cambió durante la recuperación');
      if (incremental) await verifyShards(currentEcho.path, incrementalResult.currentHashes, currentEcho.content);
      else {
        const confirmedCurrent = await readEchoIds(currentEcho.path);
        if (confirmedCurrent.format !== currentEcho.format || JSON.stringify([...new Set(confirmedCurrent.ids)].sort()) !== JSON.stringify(currentEcho.ids)) throw new Error('El registro actual de ecos cambió durante la recuperación');
      }
    }
    if (currentIdentities && await readFile(currentIdentities.path, 'utf8') !== currentIdentities.content) throw new Error('Las identidades actuales cambiaron durante la recuperación');
    if (currentConversations && await readFile(currentConversations.path, 'utf8') !== currentConversations.content) throw new Error('Las conversaciones actuales cambiaron durante la recuperación');
    if (config.initMarkerFile) {
      let confirmedMarker;
      try { confirmedMarker = await readFile(config.initMarkerFile, 'utf8'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (confirmedMarker !== originalMarker) throw new Error('El marcador cambió durante la recuperación');
    }
    let confirmedPointer;
    try { confirmedPointer = await readFile(config.datasetPointerFile, 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (confirmedPointer !== oldPointer) throw new Error('La referencia activa cambió durante la recuperación');
    if (oldPointer === undefined) await writeNewJson(config.datasetPointerFile, { version: 1, files: pointerFiles });
    else await writeExistingJson(config.datasetPointerFile, { version: 1, files: pointerFiles }, { expectedFingerprint: pointerFingerprint });
    if (hooks.afterCommit) await hooks.afterCommit();
    return { destination, pointer: config.datasetPointerFile };
  } finally { await release(); }
}

function argumentsFor(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!['--snapshot', '--output'].includes(args[i]) || !args[i + 1] || options[args[i]]) throw new Error('Argumentos inválidos');
    options[args[i]] = args[i + 1];
  }
  return options;
}

async function main() {
  const command = process.argv[2];
  const args = process.argv.slice(3);
  const snapshotOnly = args.includes('--snapshot-only');
  const acceptIdentityRollback = args.includes('--accept-identity-rollback');
  const acceptMessageRollback = args.includes('--accept-message-rollback');
  if (snapshotOnly && (command !== 'restore' || args.filter((arg) => arg === '--snapshot-only').length !== 1)) throw new Error('Opción --snapshot-only inválida');
  if (acceptIdentityRollback && (command !== 'restore' || args.filter((arg) => arg === '--accept-identity-rollback').length !== 1)) throw new Error('Opción --accept-identity-rollback inválida');
  if (acceptMessageRollback && (command !== 'restore' || args.filter((arg) => arg === '--accept-message-rollback').length !== 1)) throw new Error('Opción --accept-message-rollback inválida');
  const options = argumentsFor(args.filter((arg) => arg !== '--snapshot-only' && arg !== '--accept-identity-rollback' && arg !== '--accept-message-rollback'));
  if (command === 'backup' && options['--output'] && !options['--snapshot']) {
    console.log(`Respaldo creado: ${await createBackup(options['--output'])}`);
  } else if (command === 'verify' && options['--snapshot'] && !options['--output']) {
    await readVerifiedBackup(options['--snapshot']);
    console.log('Los datos y particiones del respaldo tienen integridad y estructura válidas.');
  } else if (command === 'restore' && options['--snapshot'] && options['--output']) {
    const result = await restoreBackup(options['--snapshot'], options['--output'], env, { snapshotOnly, acceptIdentityRollback, acceptMessageRollback });
    console.log(`Referencia restaurada: ${result.pointer}. Conjunto nuevo: ${result.destination}`);
  } else throw new Error('Uso: recovery backup --output <carpeta-nueva> | verify --snapshot <respaldo> | restore --snapshot <respaldo> --output <carpeta-nueva>');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(`Operación no completada: ${error.message}`); process.exitCode = 1; });
}
