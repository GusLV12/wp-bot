import { createWhatsAppClient } from './bot/whatsappClient.js';
import { registerConnectionHandler } from './bot/connectionHandler.js';
import { registerMessageHandler } from './bot/messageHandler.js';
import { scheduleDailySummary } from './services/summaryService.js';
import { logger } from './utils/logger.js';

/**
 * Punto de entrada de la aplicacion. Crea el socket de Baileys,
 * registra los handlers de conexion y mensajes, y se reconecta
 * automaticamente creando un nuevo socket cuando es necesario.
 */
async function start() {
  logger.info('Iniciando WhatsApp Personal Developer Assistant...');

  const { sock, saveCreds } = await createWhatsAppClient();

  registerConnectionHandler(sock, saveCreds, () => {
    logger.info('Reconectando...');
    start();
  });

  registerMessageHandler(sock);
  scheduleDailySummary(sock);
}

start().catch((error) => {
  logger.error({ error: error.message }, 'Error fatal al iniciar el asistente');
  process.exit(1);
});
