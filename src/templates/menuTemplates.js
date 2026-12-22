import { env } from '../config/env.js';
import { STATES } from '../services/conversationService.js';
import { FLOWS } from './flowTemplates.js';
import { getOutOfHoursNotice } from '../services/businessHours.js';

const firstName = (value) => String(value || '').trim().split(/\s+/)[0];
const ownerFirstName = () => (env.ownerName === 'el propietario' ? '' : firstName(env.ownerName));

/** Primer nombre del contacto, o vacio si WhatsApp solo dio un numero o simbolos. */
export function contactFirstName(name) {
  const first = String(name || '').split(/\s+/).map((word) => word.replace(/[^\p{L}'-]/gu, '')).find(Boolean) || '';
  return first.length > 1 && first.length <= 20 ? first : '';
}

export function getHumanOptionText() {
  const text = `Hablar con ${ownerFirstName()}`;
  return ownerFirstName() && text.length <= 20 ? text : 'Hablar con alguien';
}

const withSchedule = () => {
  const notice = getOutOfHoursNotice();
  return notice && `\n\n🕒 ${notice}`;
};

/** Cada opcion lleva un `id` estable: es lo que llega cuando tocan el boton. */
export function getMainOptions() {
  return [
    { id: 'menu_main_1', text: 'Vacante', description: 'Vacante o reclutamiento' },
    { id: 'menu_main_2', text: 'Proyecto', description: 'Cotizar un proyecto' },
    { id: 'menu_main_3', text: 'Soporte', description: 'Soporte técnico' },
    { id: 'menu_main_4', text: 'Personal', description: 'Asunto personal' },
    { id: 'menu_main_human', text: getHumanOptionText(), description: getHumanOptionText() }
  ];
}

export function getMainMenu(name) {
  const contact = contactFirstName(name);
  const options = getMainOptions();
  return {
    body: `Hola${contact ? `, ${contact}` : ''} 👋\n\nSoy el asistente virtual de *${env.ownerName}*. Te hago unas preguntas breves para que pueda responderte mejor.${withSchedule()}\n\n¿En qué te puedo ayudar?\n\n${options.map(({ description }, index) => `${index + 1}. ${description}`).join('\n')}`,
    footer: 'Toca una opción o responde con el número',
    options: options.map(({ id, text }) => ({ id, text }))
  };
}

// Los valores de .env.example no deben llegar a un contacto.
const isConfigured = (url) => /^https?:\/\//.test(url) && !/example\.com|tu-usuario/.test(url);

/** Texto previo a la primera pregunta de un tema. */
export function getFlowIntro(state) {
  if (state !== STATES.WORK_LEAD) return '¡Con gusto! Son solo unas preguntas.';
  const links = [['CV', env.cvUrl], ['GitHub', env.githubUrl], ['LinkedIn', env.linkedinUrl]].filter(([, url]) => isConfigured(url));
  return ['¡Gracias por pensar en mí!', links.length ? `Te comparto mis enlaces:\n${links.map(([label, url]) => `• ${label}: ${url}`).join('\n')}` : '']
    .filter(Boolean).join('\n\n');
}

export function getClosing(state) {
  return `¡Listo! Registré tu solicitud (${FLOWS[state].title.toLowerCase()}). ${ownerFirstName() || 'El propietario'} la revisará y te responderá personalmente.${withSchedule()}`;
}

export function getMediaReply() {
  return 'Recibí tu archivo y lo anoté para revisarlo. Para continuar, responde por escrito:';
}

export function getExtraInfoReply() {
  return 'Gracias por la información. La agregué a esta conversación para revisarla personalmente. Si necesitas otra cosa, escribe "menú".';
}

export function getHumanReply() {
  return `De acuerdo. ${ownerFirstName() || 'El propietario'} verá tu mensaje y te responderá personalmente en cuanto pueda.${withSchedule()}`;
}
