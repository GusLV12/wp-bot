import { readFile, mkdir, lstat, readdir, open } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

const SHARDS = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
const shardFor = (id) => createHash('sha256').update(id).digest('hex').slice(0, 2);

export function isEchoDescriptor(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && value.version === 2 &&
    value.type === 'sharded-jsonl' && typeof value.directory === 'string' && /^\.echo-ids-[0-9a-f-]{36}$/.test(value.directory);
}

function storeDir(file, descriptor) {
  if (!isEchoDescriptor(descriptor)) throw new Error('Descriptor de ecos inválido');
  return join(dirname(resolve(file)), descriptor.directory);
}

async function regular(path, directory = false) {
  const info = await lstat(path, { bigint: true });
  if (info.isSymbolicLink() || (directory ? !info.isDirectory() : !info.isFile())) throw new Error('Almacén de ecos inválido');
  return info;
}

export async function echoDirectoryFingerprint(file, descriptor) {
  const base = storeDir(file, descriptor);
  const info = await regular(base, true);
  return `${info.dev}:${info.ino}:${info.mtimeNs}:${info.ctimeNs}`;
}

export async function verifyEchoDirectory(file, descriptor) {
  const base = storeDir(file, descriptor);
  const before = await echoDirectoryFingerprint(file, descriptor);
  const entries = await readdir(base);
  if (entries.length !== 256 || entries.some((name) => !/^[a-f0-9]{2}\.jsonl$/.test(name))) throw new Error('Particiones de ecos incompletas o inesperadas');
  for (const name of SHARDS) await regular(join(base, `${name}.jsonl`));
  const after = await echoDirectoryFingerprint(file, descriptor);
  if (before !== after) throw new Error('El directorio de ecos cambió durante la verificación');
  return after;
}

export async function echoShardInfo(file, descriptor, id) {
  if (typeof id !== 'string' || !id) throw new Error('ID de mensaje inválido');
  const base = storeDir(file, descriptor);
  await regular(base, true);
  const shard = shardFor(id);
  const path = join(base, `${shard}.jsonl`);
  const info = await regular(path);
  return { shard, path, bytes: info.size, fingerprint: `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}` };
}

export async function readEchoShard(file, descriptor, id) {
  const before = await echoShardInfo(file, descriptor, id);
  const content = await readFile(before.path, 'utf8');
  if (content && !content.endsWith('\n')) throw new Error('Partición de ecos incompleta');
  const ids = new Set();
  for (const line of content ? content.slice(0, -1).split('\n') : []) {
    const value = JSON.parse(line);
    if (typeof value !== 'string' || !value || shardFor(value) !== before.shard) throw new Error('Partición de ecos inválida');
    ids.add(value);
  }
  const after = await echoShardInfo(file, descriptor, id);
  if (before.fingerprint !== after.fingerprint) throw new Error('La partición de ecos cambió durante su lectura');
  return { ...after, ids };
}

// Large partitions are scanned without building a Set of the entire file.
export async function searchEchoShard(file, descriptor, id) {
  const before = await echoShardInfo(file, descriptor, id);
  if (before.bytes > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Partición de ecos demasiado grande');
  if (before.bytes > 0n) {
    const handle = await open(before.path, 'r');
    try {
      const tail = Buffer.alloc(1);
      const result = await handle.read(tail, 0, 1, Number(before.bytes) - 1);
      if (result.bytesRead !== 1 || tail[0] !== 10) throw new Error('Partición de ecos incompleta');
    } finally { await handle.close(); }
  }
  let found = false;
  let count = 0;
  const stream = createReadStream(before.path, { encoding: 'utf8' });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      const value = JSON.parse(line);
      if (typeof value !== 'string' || !value || shardFor(value) !== before.shard) throw new Error('Partición de ecos inválida');
      if (value === id) found = true;
      count++;
    }
  } finally { lines.close(); stream.destroy(); }
  const after = await echoShardInfo(file, descriptor, id);
  if (before.fingerprint !== after.fingerprint) throw new Error('La partición de ecos cambió durante su lectura');
  return { ...after, found, count };
}

export async function appendEchoId(file, descriptor, id, expected) {
  const current = await echoShardInfo(file, descriptor, id);
  if (current.fingerprint !== expected) throw new Error('La partición de ecos cambió antes de escribir');
  const handle = await open(current.path, 'r+'); // Nunca recrear particiones perdidas.
  try {
    const info = await handle.stat({ bigint: true });
    const actual = `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
    if (actual !== expected || info.size > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('La partición de ecos cambió antes de escribir');
    const buffer = Buffer.from(`${JSON.stringify(id)}\n`);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesWritten } = await handle.write(buffer, offset, buffer.length - offset, Number(info.size) + offset);
      if (!bytesWritten) throw new Error('No se pudo escribir la partición de ecos');
      offset += bytesWritten;
    }
    await handle.sync();
  } finally { await handle.close(); }
  return echoShardInfo(file, descriptor, id);
}

export async function listEchoRecords(file, descriptor) {
  await verifyEchoDirectory(file, descriptor);
  const ids = new Set();
  const base = storeDir(file, descriptor);
  for (const shard of SHARDS) {
    const content = await readFile(join(base, `${shard}.jsonl`), 'utf8');
    if (content && !content.endsWith('\n')) throw new Error('Partición de ecos incompleta');
    for (const line of content ? content.slice(0, -1).split('\n') : []) {
      const id = JSON.parse(line);
      if (typeof id !== 'string' || !id || shardFor(id) !== shard) throw new Error('Partición de ecos inválida');
      ids.add(id);
    }
  }
  return [...ids].sort();
}

// Creates an isolated store; the caller atomically changes the descriptor.
export async function createEchoStore(file, ids) {
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !id)) throw new Error('IDs de eco inválidos');
  const descriptor = { version: 2, type: 'sharded-jsonl', directory: `.echo-ids-${randomUUID()}` };
  const base = storeDir(file, descriptor);
  await mkdir(base, { mode: 0o700 });
  const groups = new Map(SHARDS.map((shard) => [shard, []]));
  for (const id of new Set(ids)) groups.get(shardFor(id)).push(JSON.stringify(id));
  for (const shard of SHARDS) {
    const handle = await open(join(base, `${shard}.jsonl`), 'wx', 0o600);
    try {
      const lines = groups.get(shard);
      await handle.writeFile(lines.length ? `${lines.join('\n')}\n` : '');
      await handle.sync();
    } finally { await handle.close(); }
  }
  return descriptor;
}

export async function readEchoIds(file) {
  const value = JSON.parse(await readFile(file, 'utf8'));
  if (Array.isArray(value) && value.every((id) => typeof id === 'string' && id)) return { format: 'json', ids: value };
  if (isEchoDescriptor(value)) return { format: 'sharded-jsonl', ids: await listEchoRecords(file, value) };
  throw new Error('Registro de ecos inválido');
}
