import { makeWASocket, useMultiFileAuthState } from 'baileys';
import { env } from '../config/env.js';
import { baileysLogger } from '../utils/logger.js';

/**
 * Crea y configura el socket de Baileys con sesion persistente
 * (multi-file auth state) almacenada en env.authFolder.
 *
 * No registra handlers de eventos aqui: eso es responsabilidad de
 * connectionHandler.js y messageHandler.js, llamados desde index.js.
 */
export async function createWhatsAppClient({ loadAuth = useMultiFileAuthState, makeSocket = makeWASocket } = {}) {
  const { state, saveCreds } = await loadAuth(env.authFolder);

  // Baileys aplica la versión incluida en la dependencia, sin consultar GitHub en el arranque.
  const sock = makeSocket({
    auth: state,
    logger: baileysLogger,
    markOnlineOnConnect: false
  });

  return { sock, saveCreds };
}
