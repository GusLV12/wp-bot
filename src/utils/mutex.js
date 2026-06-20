/**
 * Mutex por clave: serializa operaciones async sobre el mismo recurso
 * (ej. un archivo JSON), evitando race conditions cuando llegan dos
 * mensajes simultaneos del mismo contacto.
 */

const chains = new Map();

export function withLock(key, fn) {
  const prev = chains.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  chains.set(
    key,
    next.catch(() => {})
  );
  return next;
}
