import { env } from '../config/env.js';

/**
 * Plantillas de menus interactivos (listas clickeables) para Baileys.
 *
 * Baileys soporta mensajes de tipo "list message" mediante el campo
 * `sections` mapeado internamente al formato de WhatsApp. El soporte
 * real depende de la version de WhatsApp del cliente receptor, por lo
 * que estas plantillas siempre se intentan PRIMERO y, si fallan, el
 * llamador (interactiveMenuService) debe recurrir al fallback de texto
 * definido en menuTemplates.js.
 *
 * Cada opcion incluye un `rowId` estable que es lo que se compara al
 * recibir la respuesta del usuario (ver interactiveMenuService.parseInteractiveReply).
 */

export function getMainInteractiveMenu() {
  return {
    text: `Hola 👋\n\nSoy el asistente virtual de ${env.ownerName}.\n\n¿Para qué necesitas contactarlo?`,
    footer: 'Selecciona una opción',
    title: 'Menú principal',
    buttonText: 'Ver opciones',
    sections: [
      {
        title: 'Opciones disponibles',
        rows: [
          { rowId: 'menu_main_1', title: 'Trabajo / Reclutamiento', description: 'Enviar CV y GitHub' },
          { rowId: 'menu_main_2', title: 'Proyecto / Cotización', description: 'Solicitar detalles del proyecto' },
          { rowId: 'menu_main_3', title: 'Soporte Técnico', description: 'Solicitar información del problema' },
          { rowId: 'menu_main_4', title: 'Asunto Personal', description: 'Solicitar identificación' },
          { rowId: 'menu_main_5', title: 'Otro', description: 'Solicitar descripción del motivo' }
        ]
      }
    ]
  };
}

export function getWorkInteractiveMenu() {
  return {
    text: 'Cuéntame un poco más sobre la vacante.',
    footer: 'Selecciona una opción',
    title: 'Trabajo / Reclutamiento',
    buttonText: 'Ver opciones',
    sections: [
      {
        title: 'Información de la vacante',
        rows: [
          { rowId: 'menu_work_company', title: 'Compartir empresa', description: 'Indicar nombre de la empresa' },
          { rowId: 'menu_work_modality', title: 'Compartir modalidad', description: 'Remoto, híbrido o presencial' },
          { rowId: 'menu_work_salary', title: 'Compartir salario', description: 'Rango salarial ofrecido' },
          { rowId: 'menu_work_stack', title: 'Compartir stack', description: 'Tecnologías requeridas' }
        ]
      }
    ]
  };
}

export function getProjectInteractiveMenu() {
  return {
    text: 'Cuéntame un poco más sobre el proyecto.',
    footer: 'Selecciona una opción',
    title: 'Proyecto / Cotización',
    buttonText: 'Ver opciones',
    sections: [
      {
        title: 'Información del proyecto',
        rows: [
          { rowId: 'menu_project_description', title: 'Descripción del proyecto', description: 'Qué se necesita construir' },
          { rowId: 'menu_project_tech', title: 'Tecnologías requeridas', description: 'Stack solicitado' },
          { rowId: 'menu_project_deadline', title: 'Fecha límite', description: 'Cuándo se necesita entregar' },
          { rowId: 'menu_project_budget', title: 'Presupuesto aproximado', description: 'Rango de inversión' }
        ]
      }
    ]
  };
}

export function getSupportInteractiveMenu() {
  return {
    text: 'Cuéntame un poco más sobre el problema técnico.',
    footer: 'Selecciona una opción',
    title: 'Soporte Técnico',
    buttonText: 'Ver opciones',
    sections: [
      {
        title: 'Información del problema',
        rows: [
          { rowId: 'menu_support_os', title: 'Sistema operativo', description: 'Windows, Linux, macOS, etc.' },
          { rowId: 'menu_support_tech', title: 'Tecnología utilizada', description: 'Lenguaje o framework' },
          { rowId: 'menu_support_error', title: 'Error recibido', description: 'Mensaje de error exacto' },
          { rowId: 'menu_support_steps', title: 'Pasos realizados', description: 'Qué se intentó hasta ahora' }
        ]
      }
    ]
  };
}

/**
 * Mapa de rowId del menu principal a la clave de intencion interna,
 * usado por interactiveMenuService para normalizar la respuesta.
 */
export const MAIN_MENU_ROW_TO_OPTION = {
  menu_main_1: '1',
  menu_main_2: '2',
  menu_main_3: '3',
  menu_main_4: '4',
  menu_main_5: '5'
};
