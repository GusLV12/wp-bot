import { createServer } from 'node:http';

// Indica que el proceso HTTP responde; no afirma que WhatsApp esté conectado.
export function createHealthServer({ isReady = () => false } = {}) {
  return createServer(async (req, res) => {
    if (req.url?.split('?')[0] === '/ready') {
      let ready = false;
      try { ready = Boolean(await isReady()); } catch { /* No revelar detalles operativos. */ }
      res.writeHead(ready ? 200 : 503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end(ready ? 'Preparado' : 'No preparado');
      return;
    }
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Proceso activo');
  });
}
