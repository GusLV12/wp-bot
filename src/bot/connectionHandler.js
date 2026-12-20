import qrcodeTerminal from 'qrcode-terminal';
import { DisconnectReason } from 'baileys';
import { logger, safeErrorFields } from '../utils/logger.js';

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
export function registerConnectionHandler(sock, saveCreds, onReconnect, { onOpen = () => {}, onClosed = () => {}, onCredentialsError = (error) => logger.error(safeErrorFields(error), 'Error guardando la sesión'), schedule = setTimeout } = {}) {
  let closed = false;
  let retired = false;
  let credentialFailed = false;
  let credentialQueue = Promise.resolve();
  const retire = () => {
    if (retired) return;
    retired = true;
    try { onClosed(); } catch { logger.error('Error al retirar los manejadores del socket cerrado'); }
  };
  sock.ev.on('creds.update', () => {
    credentialQueue = credentialQueue.then(async () => {
      if (!credentialFailed) await saveCreds();
    }).catch((error) => {
      if (credentialFailed) return;
      credentialFailed = true;
      closed = true;
      retire();
      try { onCredentialsError(error); } catch { logger.error('Error al detener la sesión tras un fallo de guardado'); }
    });
    return credentialQueue;
  });

  sock.ev.on('connection.update', (update) => {
    if (closed) return;
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      logger.info('Escanea el código QR para autenticarte en WhatsApp');
      qrcodeTerminal.generate(qr, { small: true });
    }

    if (connection === 'open') {
      logger.info('Conexión a WhatsApp establecida correctamente');
      resetBackoff();
      try { onOpen(); } catch { logger.error('Error al actualizar el estado de conexión'); }
    }

    if (connection === 'close') {
      closed = true;
      retire();
      const rawStatusCode = lastDisconnect?.error?.output?.statusCode;
      const statusCode = Number.isInteger(rawStatusCode) ? rawStatusCode : undefined;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      logger.warn(
        { statusCode, shouldReconnect },
        'Conexión a WhatsApp cerrada'
      );

      if (shouldReconnect) {
        const delay = nextBackoffDelay();
        logger.info({ delayMs: delay }, 'Reintentando conexión con backoff exponencial');
        schedule(() => credentialQueue.then(() => {
          if (!credentialFailed) return onReconnect();
        }).catch((error) => logger.error(safeErrorFields(error), 'Error al solicitar reconexión')), delay);
      } else {
        logger.error('Sesión cerrada (logout). Elimina la carpeta auth/ para volver a generar el QR.');
      }
    }
  });
}
