import { env } from '../config/env.js';

/**
 * Plantillas de menus interactivos (listas clickeables) para Baileys.
 *
 * Baileys 7 solo envia una lista si el contenido va dentro de `list`; con
 * `text` y `sections` sueltos envia texto plano y descarta las opciones.
 * Que la lista se vea depende del WhatsApp del receptor, por eso estan
 * deshabilitadas por defecto (ENABLE_INTERACTIVE_MENU) y se usa el texto
 * de menuTemplates.js.
 *
 * Cada opcion incluye un `rowId` estable que es lo que se compara al
 * recibir la respuesta del usuario (ver interactiveMenuService.parseInteractiveReply).
 */

const asList = (list) => ({ list });

export function getMainInteractiveMenu() {
  return asList({
    body: `Hola 👋\n\nSoy el asistente virtual de ${env.ownerName}.\n\n¿Para qué necesitas contactarlo?`,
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
  });
}

export function getWorkInteractiveMenu() {
  return asList({
    body: 'Cuéntame un poco más sobre la vacante.',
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
  });
}

export function getProjectInteractiveMenu() {
  return asList({
    body: 'Cuéntame un poco más sobre el proyecto.',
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
  });
}

export function getSupportInteractiveMenu() {
  return asList({
    body: 'Cuéntame un poco más sobre el problema técnico.',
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
  });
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
