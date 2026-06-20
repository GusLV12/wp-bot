import { makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Crea y configura el socket de Baileys con sesion persistente
 * (multi-file auth state) almacenada en env.authFolder.
 *
 * No registra handlers de eventos aqui: eso es responsabilidad de
 * connectionHandler.js y messageHandler.js, llamados desde index.js.
 */
export async function createWhatsAppClient() {
  const { state, saveCreds } = await useMultiFileAuthState(env.authFolder);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: logger.child({ module: 'baileys' }),
    printQRInTerminal: false,
    markOnlineOnConnect: false
  });

  return { sock, saveCreds };
}
