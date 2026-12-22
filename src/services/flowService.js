import { FLOWS, CONFIRM_OPTIONS } from '../templates/flowTemplates.js';
import { normalizeText } from '../utils/normalizeText.js';

/**
 * Preguntas paso a paso, sin acceso a WhatsApp ni a los archivos.
 *
 * El avance se guarda con la conversacion:
 * { step: numero | 'confirm' | 'done', answers: {}, at: ISOString, acked?: true }
 */

const MAX_ANSWER_LENGTH = 500;
const EXPIRES_MS = 24 * 60 * 60 * 1000;
const FOOTER = 'Escribe "menú" para volver al inicio';

export const hasFlow = (state) => Object.hasOwn(FLOWS, state);
export const isExpired = (flow, now = Date.now()) => !(now - Date.parse(flow?.at) < EXPIRES_MS);
export const startFlow = (now = new Date()) => ({ step: 0, answers: {}, at: now.toISOString() });
export const closeFlow = (flow, now = new Date()) => ({ answers: {}, ...flow, step: 'done', acked: true, at: now.toISOString() });

const optionId = (state, step, index) => `flow:${state}:${step}:${index}`;
export const isFlowOption = (rowId) => typeof rowId === 'string' && rowId.startsWith('flow:');
export const belongsToStep = (state, flow, rowId) => rowId.startsWith(`flow:${state}:${flow.step}:`);

export function numbered(options) {
  return options.map((option, index) => `${index + 1}. ${option}`).join('\n');
}

export function summaryLines(state, answers) {
  const lines = FLOWS[state].steps.filter(({ key }) => answers[key]).map(({ key, label }) => `• *${label}:* ${answers[key]}`);
  if (answers.notes) lines.push(`• *Notas:* ${answers.notes}`);
  return lines.join('\n');
}

/** Mensaje de la pregunta actual, listo para enviarse con botones o como texto. */
export function buildQuestion(state, flow) {
  const { steps } = FLOWS[state];
  const confirming = flow.step === 'confirm';
  const options = (confirming ? CONFIRM_OPTIONS : steps[flow.step].options) || [];
  const body = confirming
    ? `Esto es lo que anoté:\n\n${summaryLines(state, flow.answers)}\n\n¿Es correcto?`
    : `${steps.length > 1 ? `*Paso ${flow.step + 1} de ${steps.length}*\n` : ''}${steps[flow.step].question}`;
  return {
    body: options.length ? `${body}\n\n${numbered(options)}` : body,
    footer: FOOTER,
    options: options.map((text, index) => ({ id: optionId(state, flow.step, index), text }))
  };
}

function chosenIndex(state, flow, options, text, rowId) {
  if (rowId) return options.findIndex((_, index) => optionId(state, flow.step, index) === rowId);
  const normalized = normalizeText(text).replace(/[.!]+$/, '');
  if (/^\d+$/.test(normalized)) return Number(normalized) <= options.length ? Number(normalized) - 1 : -1;
  return options.findIndex((option) => normalizeText(option) === normalized);
}

const YES = new Set(['si', 'ok', 'correcto', 'es correcto', 'esta bien', 'confirmo']);
const NO = new Set(['no', 'incorrecto', 'corrijo']);

/** Anota un archivo sin avanzar: un album llega como varios mensajes seguidos. */
export function addMedia(flow, label, now = new Date()) {
  const notes = [flow.answers.notes, label].filter(Boolean).join(' / ').slice(0, MAX_ANSWER_LENGTH);
  return { ...flow, answers: { ...flow.answers, notes }, mediaStep: flow.step, at: now.toISOString() };
}

/** Aplica una respuesta y devuelve el avance nuevo, sin modificar el anterior. */
export function answerFlow(state, flow, { text, rowId = null }, now = new Date()) {
  const at = now.toISOString();
  const { steps } = FLOWS[state];
  if (flow.step === 'confirm') {
    const normalized = normalizeText(text).replace(/[.!]+$/, '');
    const choice = chosenIndex(state, flow, CONFIRM_OPTIONS, text, rowId);
    if (choice === 0 || (!rowId && YES.has(normalized))) return { ...flow, step: 'done', at };
    if (choice === 1 || (!rowId && NO.has(normalized))) return startFlow(now);
    const notes = [flow.answers.notes, text].filter(Boolean).join(' / ').slice(0, MAX_ANSWER_LENGTH);
    return { ...flow, answers: { ...flow.answers, notes }, at };
  }
  const step = steps[flow.step];
  const options = step.options || [];
  const choice = options.length ? chosenIndex(state, flow, options, text, rowId) : -1;
  const value = choice >= 0 ? options[choice] : text.slice(0, MAX_ANSWER_LENGTH);
  return { ...flow, answers: { ...flow.answers, [step.key]: value }, step: flow.step + 1 < steps.length ? flow.step + 1 : 'confirm', at };
}
