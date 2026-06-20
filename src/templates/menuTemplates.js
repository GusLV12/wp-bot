import { env } from '../config/env.js';

/**
 * Plantillas de texto plano (fallback). Se usan siempre que el menu
 * interactivo no se pueda enviar o el cliente del usuario no lo soporte.
 */

export function getMainMenu() {
  return `Hola 👋

Soy el asistente virtual de ${env.ownerName}.

¿Para qué necesitas contactarlo?

┌────┬──────────────────────┬────────────────────────────┐
│ No │ Opción               │ Acción                     │
├────┼──────────────────────┼────────────────────────────┤
│ 1  │ Trabajo/Reclutamiento│ Enviar CV y GitHub         │
│ 2  │ Proyecto/Cotización  │ Solicitar detalles         │
│ 3  │ Soporte Técnico      │ Solicitar información      │
│ 4  │ Asunto Personal      │ Solicitar identificación   │
│ 5  │ Otro                 │ Solicitar descripción      │
└────┴──────────────────────┴────────────────────────────┘

Responde tocando una opción, escribiendo el número o el nombre de la opción.`;
}

export function getWorkMenu() {
  return `Gracias por contactarme.

Soy desarrollador de software especializado en:

• Node.js
• JavaScript
• FastAPI
• PostgreSQL
• Azure
• Docker
• IA y NLP
• C#
• Vue
• React
• Python con Django

Te comparto mis enlaces profesionales:

CV:
${env.cvUrl}

GitHub:
${env.githubUrl}

LinkedIn:
${env.linkedinUrl}

Por favor comparte información sobre la vacante.

Además, indícame:
• empresa
• modalidad
• salario
• stack tecnológico`;
}

export function getProjectMenu() {
  return `Gracias por tu interés.

Por favor comparte:

• descripción del proyecto
• tecnologías requeridas
• fecha límite
• presupuesto aproximado`;
}

export function getSupportMenu() {
  return `Describe el problema incluyendo:

• sistema operativo
• tecnología utilizada
• error recibido
• pasos realizados`;
}

export function getPersonalMenu() {
  return `Por favor indícame:

• nombre
• motivo del contacto`;
}

export function getOtherMenu() {
  return `Por favor explícame brevemente el motivo de contacto.`;
}
