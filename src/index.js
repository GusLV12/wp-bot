import { createWhatsAppClient } from './bot/whatsappClient.js';
import { registerConnectionHandler } from './bot/connectionHandler.js';
import { registerMessageHandler, flushGroupedMessages } from './bot/messageHandler.js';
import { scheduleDailySummary, pauseDailySummary } from './services/summaryService.js';
import { logger, safeErrorFields } from './utils/logger.js';
import { createHealthServer } from './bot/healthServer.js';
import { env } from './config/env.js';
import { prepareOperationalDataset, checkOperationalGuard } from './config/operationalData.js';
import { acquireInstanceLock } from './utils/instanceLock.js';
import { invalidIgnoredContacts } from './services/ignoredContacts.js';
import { countSavedContacts } from './services/savedContacts.js';
import { invalidBusinessHours } from './services/businessHours.js';
import { isBotPaused } from './services/botControl.js';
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
  if (!await countSavedContacts()) logger.warn('No hay agenda (contactos.vcf): el bot también respondería a tus contactos guardados');
  if (invalidBusinessHours) logger.warn('BUSINESS_HOURS o BUSINESS_DAYS no es válido: no se avisará el horario');
  if (await isBotPaused()) logger.warn('El bot está en pausa: escribe "activar" en tu propio chat para que responda');

  const { sock, saveCreds } = await createManagedClient();
  connectionState.attach(sock);

  const disposeMessages = registerMessageHandler(sock, { groupMs: env.messageGroupSeconds * 1000 });
  registerConnectionHandler(sock, saveCreds, reconnect, {
    onOpen: () => connectionState.open(sock),
    onClosed: () => { connectionState.close(sock); disposeMessages(); pauseDailySummary(sock); },
    onCredentialsError: (error) => {
      logger.fatal(safeErrorFields(error), 'No se pudo guardar la sesión; el proceso se detiene');
      process.exit(1); // Sin liberar el bloqueo: el próximo arranque espera a que caduque.
    }
  });
  scheduleDailySummary(sock);
}

const reconnect = createReconnectRunner(start, {
  onStart: () => logger.info('Reconectando...'),
  onError: (error) => logger.error(safeErrorFields(error), 'Error al reconectar; reintentando')
});

async function main() {
  const release = await acquireInstanceLock(env.instanceLockFile, {
    role: 'bot',
    recoverStale: true,
    onStale: (ms) => logger.warn({ waitMs: ms }, 'Hay un bloqueo sin renovar de un cierre anterior; se comprobará antes de reemplazarlo'),
    onLost: () => {
      logger.fatal('Se perdió el bloqueo de instancia; el proceso se detiene para no responder dos veces');
      process.exit(1);
    }
  });
  try {
    await prepareOperationalDataset(env);
    const port = Number(process.env.PORT || 3000);
    const server = createHealthServer({ isReady: createReadinessCheck(connectionState, checkOperationalGuard) });
    server.on('error', (error) => {
      logger.fatal(safeErrorFields(error), 'Error iniciando el servidor HTTP');
      release().finally(() => process.exit(1));
    });
    server.listen(port, '0.0.0.0', () => logger.info({ port }, 'Servidor HTTP iniciado'));
    registerShutdown(async () => {
      // Responde lo que esperaba mas mensajes, sin retrasar el cierre si no hay conexion.
      await Promise.race([flushGroupedMessages(), new Promise((resolve) => { setTimeout(resolve, 5000); })]);
      await release();
    });
    await start();
  } catch (error) {
    await release();
    throw error;
  }
}

main().catch((error) => {
  if (error.code === 'INSTANCE_LOCKED') {
    logger.error('Ya hay un bot o una herramienta en uso. Si se cerró de golpe, vuelve a intentarlo en 5 minutos; si continúa, consulta «Bloqueo de instancia» en el README');
    process.exit(1);
  }
  logger.error(safeErrorFields(error), 'Error fatal al iniciar el asistente');
  process.exit(1);
});
