import { env } from '../config/env.js';

/**
 * Horario de atencion opcional (BUSINESS_HOURS y BUSINESS_DAYS), en la zona
 * horaria del proceso. El bot responde siempre: el horario solo permite decir
 * cuando podra contestar el propietario.
 */

const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function parseTime(value) {
  const match = /^(\d{1,2})(?::([0-5]\d))?$/.exec(value.trim());
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2] || 0);
  return minutes <= 24 * 60 ? minutes : null;
}

function parseDays(value) {
  const days = new Set();
  for (const part of value.split(',')) {
    const match = /^\s*([1-7])\s*(?:-\s*([1-7])\s*)?$/.exec(part);
    if (!match || Number(match[2] || match[1]) < Number(match[1])) return null;
    // 1 = lunes … 7 = domingo; Date usa 0 para domingo.
    for (let day = Number(match[1]); day <= Number(match[2] || match[1]); day++) days.add(day % 7);
  }
  return days;
}

/** { schedule, invalid }: sin horario, o con uno mal escrito, schedule es null. */
export function parseSchedule(hours, days) {
  if (!hours?.trim()) return { schedule: null, invalid: false };
  const times = hours.split('-').map(parseTime);
  const openDays = parseDays(days?.trim() || '1-5');
  const valid = times.length === 2 && times.every((time) => time !== null) && times[0] < times[1] && openDays;
  return valid ? { schedule: { start: times[0], end: times[1], days: openDays }, invalid: false } : { schedule: null, invalid: true };
}

const configured = parseSchedule(env.businessHours, env.businessDays);
export const invalidBusinessHours = configured.invalid;

/** Frase con el proximo horario, o vacia si ahora hay atencion o no se configuro. */
export function getOutOfHoursNotice(now = new Date(), schedule = configured.schedule) {
  if (!schedule) return '';
  const minutes = now.getHours() * 60 + now.getMinutes();
  const today = now.getDay();
  if (schedule.days.has(today) && minutes >= schedule.start && minutes < schedule.end) return '';
  let offset = schedule.days.has(today) && minutes < schedule.start ? 0 : 1;
  while (!schedule.days.has((today + offset) % 7)) offset++;
  const day = offset === 0 ? 'hoy' : offset === 1 ? 'mañana' : `el ${DAY_NAMES[(today + offset) % 7]}`;
  const time = `${Math.floor(schedule.start / 60)}:${String(schedule.start % 60).padStart(2, '0')}`;
  return `En este momento está fuera de horario; podrá responderte ${day} a partir de las ${time}.`;
}
