import qrcodeTerminal from 'qrcode-terminal';
import { DisconnectReason } from '@whiskeysockets/baileys';
import { logger } from '../utils/logger.js';

const MAX_BACKOFF_MS = 60_000;
const BASE_BACKOFF_MS = 1_000;
let reconnectAttempts = 0;

function nextBackoffDelay() {
  const delay = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** reconnectAttempts);
  reconnectAttempts += 1;
  return delay + Math.floor(Math.random() * 500);
}

function resetBackoff() {
  reconnectAttempts = 0;
}

/**
 * Registra los listeners de conexion del socket de Baileys:
 * - Renderiza el QR en terminal cuando se necesita autenticar.
 * - Reconecta automaticamente ante caidas, salvo logout explicito.
 * - Guarda credenciales cuando cambian.
 *
 * `onReconnect` es un callback provisto por index.js para recrear el
 * socket completo, ya que Baileys requiere una nueva instancia tras
 * ciertas desconexiones.
 */
export function registerConnectionHandler(sock, saveCreds, onReconnect) {
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      logger.info('Escanea el código QR para autenticarte en WhatsApp');
      qrcodeTerminal.generate(qr, { small: true });
    }

    if (connection === 'open') {
      logger.info('Conexión a WhatsApp establecida correctamente');
      resetBackoff();
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      logger.warn(
        { statusCode, shouldReconnect },
        'Conexión a WhatsApp cerrada'
      );

      if (shouldReconnect) {
        const delay = nextBackoffDelay();
        logger.info({ delayMs: delay }, 'Reintentando conexión con backoff exponencial');
        setTimeout(onReconnect, delay);
      } else {
        logger.error('Sesión cerrada (logout). Elimina la carpeta auth/ para volver a generar el QR.');
      }
    }
  });
}
