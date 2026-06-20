/**
 * Plantillas auxiliares para el flujo de Soporte Técnico.
 * Se usan cuando el contacto esta en estado TECH_SUPPORT y se le pide
 * detalle adicional especifico.
 */

export function getAskOs() {
  return '¿Qué sistema operativo estás utilizando?';
}

export function getAskTech() {
  return '¿Qué tecnología o lenguaje estás utilizando?';
}

export function getAskError() {
  return '¿Cuál es el mensaje de error exacto que recibes?';
}

export function getAskSteps() {
  return '¿Qué pasos has realizado hasta ahora para solucionarlo?';
}

export function getSupportThanks() {
  return 'Gracias por la información. La revisaré y te responderé en cuanto pueda.';
}
