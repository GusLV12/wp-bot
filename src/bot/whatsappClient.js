import { makeWASocket, useMultiFileAuthState, fetchLatestWaWebVersion } from 'baileys';
import { env } from '../config/env.js';
import { baileysLogger, logger } from '../utils/logger.js';

export async function resolveWebVersion({ lookup = fetchLatestWaWebVersion, timeoutMs = 8000 } = {}) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => { controller.abort(); resolve(null); }, timeoutMs);
  });
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => lookup({ signal: controller.signal })).catch(() => null),
      timeout
    ]);
    const version = result?.version;
    if (result?.isLatest === true && Array.isArray(version) && version.length === 3 && version.every(Number.isSafeInteger) && version[0] === 2 && version[1] === 3000 && version[2] > 0) return version;
    return null;
  } finally { clearTimeout(timer); }
}

/**
 * Crea y configura el socket de Baileys con sesion persistente
 * (multi-file auth state) almacenada en env.authFolder.
 *
 * No registra handlers de eventos aqui: eso es responsabilidad de
 * connectionHandler.js y messageHandler.js, llamados desde index.js.
 */
export async function createWhatsAppClient({ loadAuth = useMultiFileAuthState, makeSocket = makeWASocket, lookupVersion = fetchLatestWaWebVersion, versionTimeoutMs = 8000 } = {}) {
  const { state, saveCreds } = await loadAuth(env.authFolder);
  const version = await resolveWebVersion({ lookup: lookupVersion, timeoutMs: versionTimeoutMs });
  if (!version) logger.warn('No se pudo consultar la versión de WhatsApp Web; se usará la incluida en Baileys');

  const sock = makeSocket({
    ...(version ? { version } : {}),
    auth: state,
    logger: baileysLogger,
    markOnlineOnConnect: false
  });

  return { sock, saveCreds };
}
