import { env } from '../config/env.js';
import { readExistingJson, writeExistingJson } from '../utils/fileUtils.js';
import { withLock } from '../utils/mutex.js';
import { stat } from 'node:fs/promises';
import { logger } from '../utils/logger.js';
import { isEchoDescriptor, echoShardInfo, readEchoShard, searchEchoShard, appendEchoId } from './echoFileStore.js';

const TRACKER_LOCK = 'service:botSent';
let cache = null;
let warningPath = null;
let warned = false;
const shardCache = new Map();
const MAX_CACHED_SHARDS = 8;

function warnIfLarge(path, count) {
  if (warningPath !== path) { warningPath = path; warned = false; }
  if (!warned && count >= env.botSentWarningCount) {
    warned = true;
    logger.warn({ idCount: count }, 'Registro de ecos alcanza el umbral de crecimiento');
  }
}

function warnIfShardLarge(path, count) {
  if (warningPath !== path) { warningPath = path; warned = false; }
  const threshold = Math.max(1, Math.ceil(env.botSentWarningCount / 256));
  if (!warned && count >= threshold) {
    warned = true;
    logger.warn({ shardCount: count, shardWarningCount: threshold }, 'Una partición de ecos alcanza el umbral aproximado');
  }
}

async function fingerprint(path) {
  const info = await stat(path, { bigint: true });
  if (!info.isFile()) throw new Error('Registro de mensajes del bot no es un archivo');
  return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
}

async function loadIds() {
  const path = env.botSentFile;
  try {
    const before = await fingerprint(path);
    if (cache?.path === path && cache.fingerprint === before) return cache.ids;
    const ids = await readExistingJson(path);
    if (!isEchoDescriptor(ids) && (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !id))) {
      throw new Error('El registro de mensajes del bot tiene un formato inválido');
    }
    const after = await fingerprint(path);
    if (before !== after) throw new Error('El registro de mensajes cambió durante su lectura');
    shardCache.clear();
    cache = { path, fingerprint: after, ids: isEchoDescriptor(ids) ? ids : new Set(ids) };
    if (cache.ids instanceof Set) warnIfLarge(path, cache.ids.size);
    return cache.ids;
  } catch (error) {
    cache = null;
    shardCache.clear();
    throw error;
  }
}

async function loadShard(descriptor, messageId) {
  const info = await echoShardInfo(env.botSentFile, descriptor, messageId);
  if (info.bytes > BigInt(env.botSentShardCacheBytes)) {
    shardCache.delete(info.shard);
    const result = await searchEchoShard(env.botSentFile, descriptor, messageId);
    warnIfShardLarge(env.botSentFile, result.count);
    return result;
  }
  let shard = shardCache.get(info.shard);
  if (!shard || shard.fingerprint !== info.fingerprint) shard = await readEchoShard(env.botSentFile, descriptor, messageId);
  warnIfShardLarge(env.botSentFile, shard.ids.size);
  shardCache.delete(info.shard);
  shardCache.set(info.shard, shard);
  if (shardCache.size > MAX_CACHED_SHARDS) shardCache.delete(shardCache.keys().next().value);
  return shard;
}

// Persistir antes de enviar; errores ambiguos no eliminan el identificador.
export function trackBotSent(messageId) {
  if (typeof messageId !== 'string' || !messageId) throw new Error('ID de mensaje inválido');
  return withLock(TRACKER_LOCK, async () => {
    const ids = await loadIds();
    if (isEchoDescriptor(ids)) {
      try {
        const shard = await loadShard(ids, messageId);
        if (!(shard.ids ? shard.ids.has(messageId) : shard.found)) {
          if (await fingerprint(env.botSentFile) !== cache.fingerprint) throw new Error('El descriptor de ecos cambió antes de escribir');
          const written = await appendEchoId(env.botSentFile, ids, messageId, shard.fingerprint);
          if (await fingerprint(env.botSentFile) !== cache.fingerprint) throw new Error('El descriptor de ecos cambió durante la escritura');
          if (shard.ids) shard.ids.add(messageId);
          shard.fingerprint = written.fingerprint;
          warnIfShardLarge(env.botSentFile, shard.ids ? shard.ids.size : shard.count + 1);
        }
      } catch (error) { shardCache.clear(); throw error; }
      return;
    }
    if (!ids.has(messageId)) {
      try {
        await writeExistingJson(env.botSentFile, [...ids, messageId]);
        ids.add(messageId);
        cache.fingerprint = await fingerprint(env.botSentFile);
        warnIfLarge(env.botSentFile, ids.size);
      } catch (error) {
        cache = null;
        throw error;
      }
    }
  });
}

export function wasSentByBot(messageId) {
  if (!messageId) return Promise.resolve(false);
  return withLock(TRACKER_LOCK, async () => {
    const ids = await loadIds();
    if (!isEchoDescriptor(ids)) return ids.has(messageId);
    try { const shard = await loadShard(ids, messageId); return shard.ids ? shard.ids.has(messageId) : shard.found; }
    catch (error) { shardCache.clear(); throw error; }
  });
}
