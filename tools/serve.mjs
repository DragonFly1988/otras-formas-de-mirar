import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export function createStaticServer({ root = fileURLToPath(new URL('../web/', import.meta.url)), prefix = '/otras-formas-de-mirar/' } = {}) {
  const web = resolve(root);
  return createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const path = url.pathname;
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
      }
      if (path === '/' || path + '/' === prefix) {
        response.writeHead(302, { Location: prefix }).end();
        return;
      }
      if (!path.startsWith(prefix)) throw new Error('Ruta fuera del proyecto');
      const relative = decodeURIComponent(path.slice(prefix.length)) || 'index.html';
      const file = resolve(web, relative);
      if (!file.startsWith(web + sep) || !(await stat(file)).isFile()) throw new Error('Archivo inexistente');
      const content = await readFile(file);
      response.writeHead(200, { 'Content-Type': types[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Archivo no encontrado.');
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.OFDM_PORT || 4173);
  createStaticServer().listen(port, '127.0.0.1', () => {
    console.log(`Laboratorio en http://127.0.0.1:${port}/otras-formas-de-mirar/`);
  });
}
