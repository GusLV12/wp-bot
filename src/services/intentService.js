import { normalizeText, containsWord } from '../utils/normalizeText.js';
import { env } from '../config/env.js';
import { MAIN_MENU_ROW_TO_OPTION } from '../templates/interactiveMenuTemplates.js';

/**
 * Deteccion de intenciones basada en reglas y palabras clave.
 * No usa IA en esta version (ver services/aiService.js para el
 * placeholder de integracion futura).
 */

export const INTENTS = {
  GREETING: 'GREETING',
  WORK: 'WORK',
  PROJECT: 'PROJECT',
  SUPPORT: 'SUPPORT',
  PERSONAL: 'PERSONAL',
  OTHER: 'OTHER',
  HUMAN: 'HUMAN',
  UNKNOWN: 'UNKNOWN'
};

// El orden define la prioridad: el saludo va al final para que "hola, busco
// una cotizacion" se atienda como cotizacion.
const KEYWORDS = {
  [INTENTS.HUMAN]: ['humano', 'persona real', 'hablar con una persona', 'hablar con alguien', `hablar con ${normalizeText(env.ownerName).split(' ')[0]}`, 'modo humano'],
  [INTENTS.WORK]: ['trabajo', 'reclutamiento', 'vacante', 'oferta laboral', 'empleo', 'entrevista', 'reclutador', 'reclutadora', 'recursos humanos', 'capital humano'],
  [INTENTS.PROJECT]: ['proyecto', 'cotizacion', 'desarrollo', 'sistema', 'aplicacion', 'app'],
  [INTENTS.SUPPORT]: ['soporte', 'ayuda', 'ayudame', 'ayudarme', 'error', 'falla', 'fallando', 'bug', 'problema'],
  [INTENTS.PERSONAL]: ['personal', 'familiar', 'amigo', 'conocido'],
  [INTENTS.OTHER]: [],
  [INTENTS.GREETING]: ['hola', 'buenas', 'buenos dias', 'buenas tardes', 'buenas noches', 'hey', 'que tal']
};

const NUMERIC_OPTIONS = {
  '1': INTENTS.WORK,
  '2': INTENTS.PROJECT,
  '3': INTENTS.SUPPORT,
  '4': INTENTS.PERSONAL,
  '5': INTENTS.HUMAN
};

// "Otro" es una respuesta valida al menu, pero dentro de una frase es una palabra
// demasiado comun: solo cuenta si es todo el mensaje.
const EXACT_OPTIONS = { otro: INTENTS.OTHER, otra: INTENTS.OTHER, otros: INTENTS.OTHER };

function matchesKeywords(normalized, intent) {
  // "Recursos humanos" y "capital humano" no piden hablar con una persona.
  const text = intent === INTENTS.HUMAN
    ? normalized.replace(/\b(?:recursos? humanos?|capital humano)\b/g, ' ')
    : normalized;
  const suffix = intent === INTENTS.HUMAN ? '' : '(?:s|es)?';
  return KEYWORDS[intent].some((word) => containsWord(text, word, suffix));
}

/**
 * Indica si el texto habla del tema ya elegido. Una opcion explicita (el
 * numero del menu) no cuenta como detalle.
 */
export function mentionsIntent(text, intent) {
  const normalized = normalizeText(text);
  return Boolean(KEYWORDS[intent]) && !NUMERIC_OPTIONS[normalized] && matchesKeywords(normalized, intent);
}

/** Un saludo sin nada mas; "hola, somos ACME" ya es una respuesta. */
export function isPlainGreeting(text) {
  const words = normalizeText(text).replace(/[^a-z ]/g, '').trim();
  return KEYWORDS[INTENTS.GREETING].includes(words);
}

/**
 * Detecta la intencion a partir de una respuesta de menu interactivo
 * (rowId/selectedId) ya normalizada por interactiveMenuService.
 */
export function detectIntentFromInteractiveRowId(rowId) {
  if (!rowId) return INTENTS.UNKNOWN;
  const option = MAIN_MENU_ROW_TO_OPTION[rowId];
  if (option) return NUMERIC_OPTIONS[option] || INTENTS.UNKNOWN;
  return INTENTS.UNKNOWN;
}

/**
 * Detecta la intencion a partir de texto libre: numero, palabra clave
 * o nombre de la opcion.
 */
export function detectIntentFromText(text) {
  const normalized = normalizeText(text);
  if (!normalized) return INTENTS.UNKNOWN;

  if (NUMERIC_OPTIONS[normalized]) {
    return NUMERIC_OPTIONS[normalized];
  }

  if (Object.hasOwn(EXACT_OPTIONS, normalized)) return EXACT_OPTIONS[normalized];

  for (const intent of Object.keys(KEYWORDS)) {
    if (matchesKeywords(normalized, intent)) return intent;
  }

  return INTENTS.UNKNOWN;
}

/**
 * Punto de entrada unico: acepta tanto un rowId interactivo (si existe)
 * como el texto plano del mensaje, priorizando la respuesta interactiva.
 */
export function detectIntent({ interactiveRowId, text }) {
  if (interactiveRowId) {
    const intent = detectIntentFromInteractiveRowId(interactiveRowId);
    if (intent !== INTENTS.UNKNOWN) return intent;
  }
  return detectIntentFromText(text);
}
