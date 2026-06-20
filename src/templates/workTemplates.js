/**
 * Plantillas auxiliares para el flujo de Trabajo / Reclutamiento.
 * Se usan cuando el lead ya esta en estado WORK_LEAD y se le pide
 * detalle adicional especifico (empresa, modalidad, salario, stack).
 */

export function getAskCompany() {
  return '¿Cuál es el nombre de la empresa?';
}

export function getAskModality() {
  return '¿La vacante es remota, híbrida o presencial?';
}

export function getAskSalary() {
  return '¿Cuál es el rango salarial ofrecido?';
}

export function getAskStack() {
  return '¿Qué stack tecnológico utiliza el equipo?';
}

export function getWorkThanks() {
  return 'Gracias por la información. La revisaré y te responderé personalmente.';
}
