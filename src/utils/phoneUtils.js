/**
 * Convierte un JID de Baileys (ej: "5215551234567@s.whatsapp.net")
 * en un numero de telefono limpio (ej: "5215551234567").
 */
export function jidToPhone(jid) {
  if (!jid) return '';
  if (jid.endsWith('@lid')) return `${jid.split('@')[0].split(':')[0]}@lid`;
  return jid.split('@')[0].split(':')[0];
}

export function isGroupJid(jid) {
  return typeof jid === 'string' && jid.endsWith('@g.us');
}

export function isStatusJid(jid) {
  return jid === 'status@broadcast';
}

export function isNewsletterJid(jid) {
  return typeof jid === 'string' && jid.endsWith('@newsletter');
}

export function isBroadcastJid(jid) {
  return typeof jid === 'string' && jid.endsWith('@broadcast');
}
