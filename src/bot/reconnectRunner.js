// Serializa los intentos y mantiene como máximo un reintento programado.
export function createReconnectRunner(start, { schedule = setTimeout, onStart = () => {}, onError = () => {} } = {}) {
  let active = null;
  let timer = null;
  function reconnect() {
    if (active) return active;
    if (timer !== null) return;
    onStart();
    active = Promise.resolve().then(start).catch((error) => {
      onError(error);
      if (timer === null) timer = schedule(() => { timer = null; return reconnect(); }, 5000);
    }).finally(() => { active = null; });
    return active;
  }
  return reconnect;
}
