import { readFile, mkdir, lstat, open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { isEchoDescriptor, verifyEchoDirectory, createEchoStore } from '../services/echoFileStore.js';
import { writeNewFileSynced } from '../utils/fileUtils.js';

const shards = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
const digest = (content) => createHash('sha256').update(content).digest('hex');
const fingerprint = (s) => `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;

async function shardData(path, shard) {
  const before = await lstat(path, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink()) throw new Error('Partición de ecos inválida');
  const content = await readFile(path, 'utf8');
  if (content && !content.endsWith('\n')) throw new Error('Partición de ecos incompleta');
  const ids = new Set();
  for (const line of content ? content.slice(0, -1).split('\n') : []) {
    const id = JSON.parse(line);
    if (typeof id !== 'string' || !id || digest(id).slice(0, 2) !== shard) throw new Error('Partición de ecos inválida');
    ids.add(id);
  }
  const after = await lstat(path, { bigint: true });
  if (fingerprint(before) !== fingerprint(after)) throw new Error('La partición de ecos cambió durante la lectura');
  return { content, ids, hash: digest(content) };
}

async function descriptorFor(file) {
  const content = await readFile(file, 'utf8');
  const descriptor = JSON.parse(content);
  if (!isEchoDescriptor(descriptor)) throw new Error('Descriptor de ecos inválido');
  await verifyEchoDirectory(file, descriptor);
  return { content, descriptor, base: join(dirname(file), descriptor.directory) };
}

export async function backupShards(file, outputFile) {
  const source = await descriptorFor(file);
  const outputDir = join(dirname(outputFile), source.descriptor.directory);
  await mkdir(outputDir, { mode: 0o700 });
  const hashes = {};
  for (const shard of shards) {
    const data = await shardData(join(source.base, `${shard}.jsonl`), shard);
    hashes[shard] = data.hash;
    await writeNewFileSynced(join(outputDir, `${shard}.jsonl`), data.content);
  }
  await writeNewFileSynced(outputFile, source.content);
  await verifyShards(file, hashes, source.content);
  return { descriptor: source.content, hashes };
}

export async function verifyShards(file, hashes, expectedDescriptor) {
  const store = await descriptorFor(file);
  if (expectedDescriptor !== undefined && store.content !== expectedDescriptor) throw new Error('El descriptor de ecos cambió');
  if (!hashes || Object.keys(hashes).length !== 256 || shards.some((s) => !/^[a-f0-9]{64}$/.test(hashes[s] || ''))) throw new Error('Manifiesto de particiones inválido');
  let count = 0;
  for (const shard of shards) {
    const data = await shardData(join(store.base, `${shard}.jsonl`), shard);
    if (data.hash !== hashes[shard]) throw new Error('La partición de ecos fue alterada');
    count += data.ids.size;
  }
  return count;
}

export async function restoreShards(snapshotFile, hashes, outputFile, currentFile) {
  const backup = await descriptorFor(snapshotFile);
  const current = currentFile ? await descriptorFor(currentFile) : null;
  const descriptor = await createEchoStore(outputFile, []);
  const outputDir = join(dirname(outputFile), descriptor.directory);
  const currentHashes = {};
  const outputHashes = {};
  let backupCount = 0, currentCount = 0, restoredCount = 0;
  for (const shard of shards) {
    const name = `${shard}.jsonl`;
    const fromBackup = await shardData(join(backup.base, name), shard);
    if (fromBackup.hash !== hashes[shard]) throw new Error('La partición de ecos fue alterada');
    backupCount += fromBackup.ids.size;
    if (current) {
      const fromCurrent = await shardData(join(current.base, name), shard);
      currentHashes[shard] = fromCurrent.hash;
      currentCount += fromCurrent.ids.size;
      for (const id of fromCurrent.ids) fromBackup.ids.add(id);
    }
    restoredCount += fromBackup.ids.size;
    const content = [...fromBackup.ids].map((id) => JSON.stringify(id)).join('\n');
    const output = content ? `${content}\n` : '';
    const handle = await open(join(outputDir, name), 'r+');
    try { await handle.truncate(0); await handle.writeFile(output, 'utf8'); await handle.sync(); }
    finally { await handle.close(); }
    outputHashes[shard] = digest(output);
  }
  const descriptorContent = `${JSON.stringify(descriptor, null, 2)}\n`;
  await writeNewFileSynced(outputFile, descriptorContent);
  return { backupCount, currentCount: current ? currentCount : null, restoredCount, currentHashes, currentDescriptor: current?.content, outputHashes, descriptorContent };
}
