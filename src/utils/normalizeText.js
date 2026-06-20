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
 * Extrae el primer numero entero encontrado en el texto, si existe.
 */
export function extractNumber(text) {
  const normalized = normalizeText(text);
  const match = normalized.match(/\b[1-5]\b/);
  return match ? match[0] : null;
}
