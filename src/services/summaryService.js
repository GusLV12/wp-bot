import { env } from '../config/env.js';
import { logger, safeErrorFields } from '../utils/logger.js';
import { getAllContacts } from './contactService.js';
import { getAllConversations, STATES } from './conversationService.js';
import { sendMessage } from '../bot/sendMessage.js';
import { getOwnerJid } from './ownerNotifier.js';
import { getPendingContacts, formatPending } from './ownerCommands.js';
import { isBotPaused } from './botControl.js';

/**
 * Resumen diario: a una hora configurable (DAILY_SUMMARY_HOUR) envia
 * al propietario un mensaje a si mismo con un resumen de actividad
 * del dia: cuantos leads de cada tipo, contactos nuevos, y datos
 * estructurados capturados (empresa/salario/stack/etc.).
 *
 * Si DAILY_SUMMARY_HOUR=-1 el resumen queda deshabilitado.
 */

const HOUR_MS = 60 * 60 * 1000;
let scheduled = false;
let currentSocket = null;

function nextRunDelay(targetHour) {
  const now = new Date();
  const target = new Date(now);
  target.setHours(targetHour, 0, 0, 0);
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  return target.getTime() - now.getTime();
}

function isSameDay(isoA, dateB) {
  const a = new Date(isoA);
  return (
    a.getFullYear() === dateB.getFullYear() &&
    a.getMonth() === dateB.getMonth() &&
    a.getDate() === dateB.getDate()
  );
}

function formatLead(contact) {
  const d = contact.leadData || {};
  const parts = [];
  if (d.company) parts.push(`empresa: ${d.company}`);
  if (d.projectType) parts.push(`tipo: ${d.projectType}`);
  if (d.modality) parts.push(`modalidad: ${d.modality}`);
  if (d.salary) parts.push(`salario: ${d.salary}`);
  if (d.budget && d.budget !== d.salary) parts.push(`presupuesto: ${d.budget}`);
  if (d.stack) parts.push(`stack: ${d.stack.join(', ')}`);
  if (d.deadline) parts.push(`deadline: ${d.deadline}`);
  const detail = parts.length ? ` — ${parts.join(' | ')}` : '';
  return `  • ${contact.name} (${contact.phone})${detail}`;
}

export async function buildSummary() {
  const today = new Date();
  const contacts = await getAllContacts();
  const conversations = await getAllConversations();

  const newToday = contacts.filter((c) => c.addedAt && isSameDay(c.addedAt, today));

  const buckets = {
    [STATES.WORK_LEAD]: [],
    [STATES.PROJECT_LEAD]: [],
    [STATES.TECH_SUPPORT]: [],
    [STATES.PERSONAL]: [],
    [STATES.OTHER]: [],
    [STATES.HUMAN_MODE]: []
  };

  for (const contact of contacts) {
    const conv = conversations[contact.phone];
    if (!conv) continue;
    if (!buckets[conv.state]) continue;
    const hadActivityToday = conv.history.some((h) => isSameDay(h.timestamp, today));
    if (hadActivityToday) buckets[conv.state].push(contact);
  }

  const total = Object.values(buckets).reduce((n, arr) => n + arr.length, 0);

  // Recordatorio de quienes llevan un dia o mas sin respuesta del propietario.
  const overdue = (await getPendingContacts()).filter(({ since }) => today - Date.parse(since) >= 24 * HOUR_MS);
  const paused = await isBotPaused();

  if (total === 0 && newToday.length === 0 && overdue.length === 0 && !paused) {
    return null;
  }

  const lines = [];
  lines.push('📊 *Resumen diario del asistente*');
  lines.push('');
  if (paused) lines.push('⏸ El bot está en pausa. Escribe *activar* para que vuelva a responder.', '');
  if (overdue.length) {
    lines.push(`⏰ Sin contestar desde hace más de 24 h (${overdue.length}):`);
    overdue.forEach((item) => lines.push(`  • ${formatPending(item)}`));
    lines.push('');
  }
  lines.push(`Contactos nuevos hoy: ${newToday.length}`);
  lines.push(`Conversaciones activas hoy: ${total}`);
  lines.push('');

  const sections = [
    [STATES.WORK_LEAD, '💼 Trabajo / Reclutamiento'],
    [STATES.PROJECT_LEAD, '🛠 Proyectos / Cotización'],
    [STATES.TECH_SUPPORT, '🆘 Soporte técnico'],
    [STATES.PERSONAL, '👤 Personal'],
    [STATES.OTHER, '❔ Otro'],
    [STATES.HUMAN_MODE, '🤝 Modo humano']
  ];

  for (const [state, label] of sections) {
    if (buckets[state].length === 0) continue;
    lines.push(`${label} (${buckets[state].length}):`);
    buckets[state].forEach((c) => lines.push(formatLead(c)));
    lines.push('');
  }

  return lines.join('\n').trim();
}

async function sendSummary(sock) {
  try {
    const summary = await buildSummary();
    if (!summary) {
      logger.info('Resumen diario: sin actividad relevante, no se envía');
      return;
    }

    const ownerJid = getOwnerJid(sock);

    if (!ownerJid) {
      logger.warn('Resumen diario: no se pudo determinar el JID del propietario');
      return;
    }

    await sendMessage(sock, ownerJid, { text: summary });
    logger.info('Resumen diario enviado');
  } catch (error) {
    logger.error(safeErrorFields(error), 'Error enviando resumen diario');
  }
}

export function scheduleDailySummary(sock, { schedule = setTimeout } = {}) {
  currentSocket = sock;
  if (scheduled) return;
  if (env.dailySummaryHour < 0 || env.dailySummaryHour > 23) {
    logger.info('Resumen diario deshabilitado');
    return;
  }
  scheduled = true;

  const tick = async () => {
    if (currentSocket) await sendSummary(currentSocket);
    else logger.warn('Resumen diario omitido: no hay socket disponible');
    schedule(tick, 24 * HOUR_MS);
  };

  const delay = nextRunDelay(env.dailySummaryHour);
  logger.info({ hour: env.dailySummaryHour, runsInMs: delay }, 'Resumen diario agendado');
  schedule(tick, delay);
}

export function pauseDailySummary(sock) {
  if (currentSocket === sock) currentSocket = null;
}
