/**
 * Normaliza texto para comparaciones de intenciones:
 * minusculas, sin acentos, sin espacios sobrantes.
 */
export function normalizeText(text) {
  if (!text || typeof text !== 'string') return '';

  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Indica si un texto ya normalizado contiene el termino como palabra
 * completa ("app" no coincide dentro de "whatsapp"). `suffix` es un
 * fragmento de regex opcional para variantes como plurales.
 */
export function containsWord(normalized, term, suffix = '') {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![a-z0-9])${escaped}${suffix}(?![a-z0-9])`).test(normalized);
}

/**
 * Extrae el primer numero entero encontrado en el texto, si existe.
 */
export function extractNumber(text) {
  const normalized = normalizeText(text);
  const match = normalized.match(/\b[1-5]\b/);
  return match ? match[0] : null;
}
