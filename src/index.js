import { createWhatsAppClient } from './bot/whatsappClient.js';
import { registerConnectionHandler } from './bot/connectionHandler.js';
import { registerMessageHandler } from './bot/messageHandler.js';
import { scheduleDailySummary, pauseDailySummary } from './services/summaryService.js';
import { logger, safeErrorFields } from './utils/logger.js';
import { createHealthServer } from './bot/healthServer.js';
import { env } from './config/env.js';
import { prepareOperationalDataset, checkOperationalGuard } from './config/operationalData.js';
import { acquireInstanceLock } from './utils/instanceLock.js';
import { invalidIgnoredContacts } from './services/ignoredContacts.js';
import { registerShutdown } from './utils/shutdown.js';
import { createReconnectRunner } from './bot/reconnectRunner.js';
import { createAuthLifecycle } from './bot/authLifecycle.js';
import { createConnectionState, createReadinessCheck } from './bot/connectionState.js';

/**
 * Punto de entrada de la aplicacion. Crea el socket de Baileys,
 * registra los handlers de conexion y mensajes, y se reconecta
 * automaticamente creando un nuevo socket cuando es necesario.
 */
const createManagedClient = createAuthLifecycle(createWhatsAppClient);
const connectionState = createConnectionState();

async function start() {
  logger.info('Iniciando WhatsApp Personal Developer Assistant...');
  if (invalidIgnoredContacts) logger.warn({ count: invalidIgnoredContacts }, 'IGNORED_CONTACTS tiene números sin código de país: el bot SÍ les responderá');

  const { sock, saveCreds } = await createManagedClient();
  connectionState.attach(sock);

  const disposeMessages = registerMessageHandler(sock);
  registerConnectionHandler(sock, saveCreds, reconnect, {
    onOpen: () => connectionState.open(sock),
    onClosed: () => { connectionState.close(sock); disposeMessages(); pauseDailySummary(sock); },
    onCredentialsError: (error) => {
      logger.fatal(safeErrorFields(error), 'No se pudo guardar la sesión; el proceso se detiene');
      process.exit(1); // Conserva el bloqueo para revisión: pueden quedar operaciones en curso.
    }
  });
  scheduleDailySummary(sock);
}

const reconnect = createReconnectRunner(start, {
  onStart: () => logger.info('Reconectando...'),
  onError: (error) => logger.error(safeErrorFields(error), 'Error al reconectar; reintentando')
});

async function main() {
  const release = await acquireInstanceLock(env.instanceLockFile);
  try {
    await prepareOperationalDataset(env);
    const port = Number(process.env.PORT || 3000);
    const server = createHealthServer({ isReady: createReadinessCheck(connectionState, checkOperationalGuard) });
    server.on('error', (error) => {
      logger.fatal(safeErrorFields(error), 'Error iniciando el servidor HTTP');
      release().finally(() => process.exit(1));
    });
    server.listen(port, '0.0.0.0', () => logger.info({ port }, 'Servidor HTTP iniciado'));
    registerShutdown(release);
    await start();
  } catch (error) {
    await release();
    throw error;
  }
}

main().catch((error) => {
  logger.error(safeErrorFields(error), 'Error fatal al iniciar el asistente');
  process.exit(1);
});
