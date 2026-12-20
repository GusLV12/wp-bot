import { updateContactLeadData } from './contactService.js';
import { normalizeText } from '../utils/normalizeText.js';
import { STATES } from './conversationService.js';
import { logger } from '../utils/logger.js';

/**
 * Captura datos estructurados desde el texto libre del lead, segun
 * el estado de la conversacion. No reemplaza la respuesta del bot:
 * solo enriquece el contacto en data/contacts.json para que despues
 * se pueda exportar a CSV o consumir desde el resumen diario.
 *
 * Hoy usa regex/heuristicas; el dia que se integre IA, este es el
 * unico lugar que cambia (ver aiService).
 */

const MODALITIES = ['remoto', 'remote', 'hibrido', 'híbrido', 'hybrid', 'presencial', 'onsite', 'on-site'];

function detectModality(text) {
  const normalized = normalizeText(text);
  for (const m of MODALITIES) {
    if (normalized.includes(normalizeText(m))) return m;
  }
  return null;
}

function detectSalary(text) {
  const match = text.match(/(?:USD|MXN|EUR|\$|€)\s?[\d,.]+(?:\s?(?:k|mil|al mes|mensual|hora|year|anual))?|\b\d{2,3}\s?k\b/i);
  return match ? match[0].trim() : null;
}

function detectStack(text) {
  const stacks = [
    'node', 'nodejs', 'node.js', 'javascript', 'typescript', 'react', 'vue', 'angular',
    'python', 'django', 'fastapi', 'flask', 'java', 'spring', 'go', 'golang', 'rust',
    'c#', '.net', 'php', 'laravel', 'ruby', 'rails', 'postgres', 'postgresql', 'mysql',
    'mongodb', 'redis', 'docker', 'kubernetes', 'aws', 'azure', 'gcp'
  ];
  const normalized = normalizeText(text);
  const found = stacks.filter((s) => normalized.includes(normalizeText(s)));
  return found.length > 0 ? Array.from(new Set(found)) : null;
}

function detectBudget(text) {
  return detectSalary(text);
}

function detectDeadline(text) {
  const match = text.match(/\b(\d{1,2})[\s-/](de\s)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|\d{1,2})\b|\b(\d+)\s?(dias?|semanas?|meses?)\b|\burgente\b|\basap\b/i);
  return match ? match[0].trim() : null;
}

const PARSERS_BY_STATE = {
  [STATES.WORK_LEAD]: (text) => {
    const data = { lastRawMessage: text };
    const modality = detectModality(text);
    const salary = detectSalary(text);
    const stack = detectStack(text);
    if (modality) data.modality = modality;
    if (salary) data.salary = salary;
    if (stack) data.stack = stack;
    return data;
  },
  [STATES.PROJECT_LEAD]: (text) => {
    const data = { lastRawMessage: text };
    const budget = detectBudget(text);
    const stack = detectStack(text);
    const deadline = detectDeadline(text);
    if (budget) data.budget = budget;
    if (stack) data.stack = stack;
    if (deadline) data.deadline = deadline;
    return data;
  },
  [STATES.TECH_SUPPORT]: (text) => {
    const data = { lastRawMessage: text };
    const stack = detectStack(text);
    if (stack) data.tech = stack;
    return data;
  }
};

export function parseLeadData(state, text) {
  const parser = PARSERS_BY_STATE[state];
  if (!parser) return null;

  const data = parser(text);
  if (Object.keys(data).length === 0) return null;

  data.category = state;
  return data;
}

export async function captureLeadData(phone, state, text) {
  const data = parseLeadData(state, text);
  if (!data) return;
  await updateContactLeadData(phone, data);
  logger.info({ state, captured: Object.keys(data) }, 'Datos de lead capturados');
}
