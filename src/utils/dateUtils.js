export function nowIso() {
  return new Date().toISOString();
}

export function formatDate(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function formatTime(date = new Date()) {
  return date.toTimeString().slice(0, 8);
}

export function minutesBetween(isoStart, isoEnd = new Date().toISOString()) {
  const start = new Date(isoStart).getTime();
  const end = new Date(isoEnd).getTime();
  return (end - start) / 1000 / 60;
}
