import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { env } from '../config/env.js';
import { assertOperationalDataset } from '../config/operationalData.js';
import { acquireInstanceLock } from '../utils/instanceLock.js';
import { existingFileFingerprint, writeExistingJson } from '../utils/fileUtils.js';
import { validateDatasetFile } from '../utils/dataSchemas.js';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const unresolved = new Set(['pending', 'conflict', 'missing-id', 'possible-duplicate']);
const decisions = new Set(['delivered', 'not-delivered', 'uncertain', 'not-applicable']);
const validHash = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

async function withDataset(config, callback) {
  const release = await acquireInstanceLock(config.instanceLockFile);
  try {
    const paths = { ...config };
    const marker = await readFile(paths.initMarkerFile, 'utf8');
    const pointer = await readFile(paths.datasetPointerFile, 'utf8');
    await assertOperationalDataset(paths);
    const version = await existingFileFingerprint(paths.conversationsFile);
    const raw = await readFile(paths.conversationsFile, 'utf8');
    if (version !== await existingFileFingerprint(paths.conversationsFile)) throw new Error('Las conversaciones cambiaron durante la lectura');
    const data = JSON.parse(raw);
    if (!validateDatasetFile('conversationsFile', data)) throw new Error('Conversaciones inválidas');
    const assertUnchanged = async () => {
      if (await readFile(paths.initMarkerFile, 'utf8') !== marker || await readFile(paths.datasetPointerFile, 'utf8') !== pointer) throw new Error('La referencia o el marcador cambiaron');
      await assertOperationalDataset({ ...paths });
      if (await readFile(paths.initMarkerFile, 'utf8') !== marker || await readFile(paths.datasetPointerFile, 'utf8') !== pointer) throw new Error('La referencia o el marcador cambiaron');
    };
    await assertUnchanged();
    return await callback({ paths, data, version, assertUnchanged, fileBytes: Buffer.byteLength(raw, 'utf8') });
  } finally { await release(); }
}

function entries(data) {
  return Object.entries(data).flatMap(([phone, conversation]) => Object.entries(conversation.messageReceipts || {})
    .filter(([, receipt]) => unresolved.has(receipt.status))
    .map(([key, receipt]) => ({ phone, key, receipt, conversation: hash(phone), revision: hash(JSON.stringify(receipt)) })));
}

function select(data, conversation, key) {
  if (!validHash(conversation) || !validHash(key)) throw new Error('Identificadores inválidos');
  const matches = entries(data).filter((item) => item.conversation === conversation && item.key === key);
  if (matches.length !== 1) throw new Error('Recibo no encontrado o ambiguo');
  return matches[0];
}

export function listMessages(config = env) {
  return withDataset(config, async ({ data }) => entries(data).map(({ conversation, key, receipt, revision }) => ({
    conversation, receipt: key, revision, status: receipt.status, kind: receipt.kind, createdAt: receipt.createdAt
  })));
}

export function messageStats(config = env) {
  return withDataset(config, async ({ data, fileBytes }) => {
    const counts = {};
    let total = 0;
    for (const conversation of Object.values(data)) for (const receipt of Object.values(conversation.messageReceipts || {})) {
      counts[receipt.status] = (counts[receipt.status] || 0) + 1;
      total++;
    }
    return { conversationFileBytes: fileBytes, receipts: total, byStatus: counts };
  });
}

// La salida detallada se solicita expresamente y contiene datos personales.
export function showMessage({ conversation, receipt }, config = env) {
  return withDataset(config, async ({ data }) => {
    const item = select(data, conversation, receipt);
    return { conversation: item.phone, receipt, revision: item.revision, ...item.receipt };
  });
}

export async function reviewMessage({ conversation, receipt, revision, decision }, config = env, hooks = {}) {
  if (!validHash(revision) || !decisions.has(decision)) throw new Error('Revisión o decisión inválida');
  return withDataset(config, async ({ paths, data, version, assertUnchanged }) => {
    const item = select(data, conversation, receipt);
    if (item.revision !== revision) throw new Error('El recibo cambió desde su revisión');
    item.receipt.reviewedFrom = item.receipt.status;
    item.receipt.status = 'reviewed';
    item.receipt.reviewDecision = decision;
    item.receipt.reviewedAt = new Date().toISOString();
    if (hooks.beforeCommit) await hooks.beforeCommit();
    await assertUnchanged();
    await writeExistingJson(paths.conversationsFile, data, { expectedFingerprint: version, compact: true });
    return { status: 'reviewed' };
  });
}

function argumentsFor(args, allowed) {
  const result = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!allowed.includes(args[i]) || !args[i + 1] || result[args[i]] !== undefined) throw new Error('Argumentos inválidos');
    result[args[i]] = args[i + 1];
  }
  return result;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'list' && args.length === 0) console.log(JSON.stringify(await listMessages(), null, 2));
  else if (command === 'stats' && args.length === 0) console.log(JSON.stringify(await messageStats(), null, 2));
  else if (command === 'show' || command === 'review') {
    const options = argumentsFor(args, command === 'show' ? ['--conversation', '--receipt'] : ['--conversation', '--receipt', '--revision', '--decision']);
    const input = { conversation: options['--conversation'], receipt: options['--receipt'], revision: options['--revision'], decision: options['--decision'] };
    console.log(JSON.stringify(await (command === 'show' ? showMessage(input) : reviewMessage(input)), null, 2));
  } else throw new Error('Uso: review-messages list | stats | show --conversation <referencia> --receipt <recibo> | review --conversation <referencia> --receipt <recibo> --revision <versión> --decision <delivered|not-delivered|uncertain|not-applicable>');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => { console.error('Revisión no completada; comprueba argumentos, bloqueo y estado de los datos.'); process.exitCode = 1; });
}
