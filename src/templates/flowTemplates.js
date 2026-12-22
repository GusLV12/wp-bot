import { STATES } from '../services/conversationService.js';

/**
 * Preguntas de cada tema, en orden. `options` se muestra como botones y como
 * lista numerada; siempre se acepta tambien texto libre. WhatsApp recorta los
 * botones largos: maximo 20 caracteres por opcion.
 */
export const FLOWS = {
  [STATES.WORK_LEAD]: {
    title: 'Vacante',
    steps: [
      { key: 'company', label: 'Empresa', question: '¿De qué empresa me escribes y para qué puesto?' },
      { key: 'modality', label: 'Modalidad', question: '¿Cuál es la modalidad?', options: ['Remoto', 'Híbrido', 'Presencial'] },
      { key: 'salary', label: 'Salario', question: '¿Cuál es el rango salarial?', options: ['Por definir'] },
      { key: 'technologies', label: 'Tecnologías', question: '¿Qué tecnologías usarían?' }
    ]
  },
  [STATES.PROJECT_LEAD]: {
    title: 'Proyecto',
    steps: [
      { key: 'projectType', label: 'Tipo', question: '¿Qué necesitas?', options: ['Sitio web', 'Aplicación', 'Automatización', 'Otro'] },
      { key: 'description', label: 'Descripción', question: 'Cuéntame brevemente qué debería hacer.' },
      { key: 'deadline', label: 'Plazo', question: '¿Para cuándo lo necesitas?', options: ['Este mes', '1 a 3 meses', 'Sin prisa'] },
      { key: 'budget', label: 'Presupuesto', question: '¿Tienes un presupuesto aproximado?', options: ['Aún no lo sé'] }
    ]
  },
  [STATES.TECH_SUPPORT]: {
    title: 'Soporte técnico',
    steps: [
      { key: 'system', label: 'Equipo', question: '¿Dónde ocurre el problema?', options: ['Windows', 'macOS', 'Linux', 'Celular', 'Otro'] },
      { key: 'problem', label: 'Problema', question: '¿Qué sucede? Si aparece un mensaje de error, escríbelo tal cual.' },
      { key: 'attempts', label: 'Ya intentó', question: '¿Qué has intentado hasta ahora?', options: ['Nada todavía'] }
    ]
  },
  [STATES.PERSONAL]: {
    title: 'Asunto personal',
    steps: [{ key: 'reason', label: 'Motivo', question: '¿Quién eres y de qué se trata?' }]
  },
  [STATES.OTHER]: {
    title: 'Otro asunto',
    steps: [{ key: 'reason', label: 'Motivo', question: 'Cuéntame brevemente de qué se trata.' }]
  }
};

export const CONFIRM_OPTIONS = ['Confirmar', 'Corregir'];
