import { normalizeText } from '../utils/normalizeText.js';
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

const KEYWORDS = {
  [INTENTS.HUMAN]: ['humano', 'persona real', 'hablar con una persona', 'hablar con gustavo', 'modo humano'],
  [INTENTS.GREETING]: ['hola', 'buenas', 'buenos dias', 'buenas tardes', 'buenas noches', 'hey', 'que tal'],
  [INTENTS.WORK]: ['trabajo', 'reclutamiento', 'vacante', 'oferta laboral', 'empleo', 'entrevista', 'reclutador'],
  [INTENTS.PROJECT]: ['proyecto', 'cotizacion', 'desarrollo', 'sistema', 'aplicacion', 'app'],
  [INTENTS.SUPPORT]: ['soporte', 'ayuda', 'error', 'falla', 'bug', 'problema'],
  [INTENTS.PERSONAL]: ['personal', 'familiar', 'amigo', 'conocido']
};

const NUMERIC_OPTIONS = {
  '1': INTENTS.WORK,
  '2': INTENTS.PROJECT,
  '3': INTENTS.SUPPORT,
  '4': INTENTS.PERSONAL,
  '5': INTENTS.OTHER
};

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

  for (const [intent, words] of Object.entries(KEYWORDS)) {
    if (words.some((word) => normalized.includes(word))) {
      return intent;
    }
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
