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
    markOnlineOnConnect: false,
    // Bug conocido de Baileys 6.x: la query inicial fetchProps a veces
    // tarda mas del default (60s) y arroja "Timed Out" aunque la conexion
    // este sana. Subimos el timeout a 5 min para silenciar el falso error.
    defaultQueryTimeoutMs: 5 * 60 * 1000
  });

  return { sock, saveCreds };
}
