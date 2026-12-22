// SIGHUP llega al cerrar la ventana de la terminal; sin atenderla, el bloqueo
// de instancia queda puesto e impide el siguiente arranque.
export const SHUTDOWN_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'];

export function registerShutdown(release, { target = process, exit = (code) => process.exit(code) } = {}) {
  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    Promise.resolve().then(release).then(() => exit(0), () => exit(1));
  };
  for (const signal of SHUTDOWN_SIGNALS) target.on(signal, close);
}
