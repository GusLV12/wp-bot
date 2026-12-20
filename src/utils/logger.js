import pino from 'pino';
import { resolve } from 'node:path';
import { env } from '../config/env.js';

export const logger = pino({
  level: env.logLevel,
  redact: {
    paths: ['phone', 'jid', 'ownerJid', 'name', 'text', 'qr', 'password', 'token', 'apiKey', 'credentials',
      '*.phone', '*.jid', '*.ownerJid', '*.name', '*.text', '*.qr', '*.password', '*.token', '*.apiKey', '*.credentials'],
    censor: '[REDACTADO]'
  },
  transport: {
    target: 'pino-pretty',
    options: {
      colorize: true,
      translateTime: 'yyyy-mm-dd HH:MM:ss',
      ignore: 'pid,hostname'
    }
  }
});

// Baileys can include message contents or identifiers in its own logs.
export const baileysLogger = logger.child({ module: 'baileys' }, { level: 'silent' });

const SAFE_CODES = new Set(['ENOENT', 'EACCES', 'EPERM', 'ENOSPC', 'EIO', 'EEXIST', 'EBUSY', 'EROFS', 'EISDIR', 'ENOTDIR', 'EMFILE', 'EPIPE', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EADDRINUSE']);
const SAFE_FILE_ROLES = ['contactsFile', 'unknownContactsFile', 'conversationsFile', 'identitiesFile', 'botSentFile', 'datasetPointerFile', 'initMarkerFile', 'instanceLockFile'];
const SAFE_REASONS = new Map([
  ['Falta el marcador de datos; inicializa o adopta la instalación explícitamente', 'INITIALIZATION_REQUIRED'],
  ['La referencia no incluye el registro de ecos; adopta o recupera los datos', 'INCOMPLETE_DATASET'],
  ['Marcador de datos inválido', 'INVALID_INITIALIZATION_MARKER'],
  ['Conjunto de datos activo inválido', 'INVALID_ACTIVE_DATASET'],
  ['Identidad LID/PN en conflicto; requiere revisión', 'IDENTITY_CONFLICT'],
  ['Conflicto de asociación LID/PN; requiere revisión', 'IDENTITY_CONFLICT'],
  ['Registros LID/PN duplicados; requiere revisión', 'IDENTITY_CONFLICT'],
  ['Actualización tardía de sesión de un socket anterior', 'STALE_AUTH_UPDATE'],
  ['Cambió la referencia o el marcador mientras el bot estaba activo', 'DATASET_CHANGED']
]);

// Do not put raw error messages or stacks in logs: external libraries can
// include message content, JIDs, file paths, QR payloads, and credentials.
export function safeErrorFields(error) {
  const fields = {};
  if (SAFE_CODES.has(error?.code)) fields.errorCode = error.code;
  if (SAFE_REASONS.has(error?.message)) fields.reason = SAFE_REASONS.get(error.message);
  if (typeof error?.path === 'string') {
    const normalize = (path) => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
    const errorPath = normalize(error.path);
    const role = SAFE_FILE_ROLES.find((key) => env[key] && normalize(env[key]) === errorPath);
    if (role) fields.fileRole = role;
  }
  return fields;
}
