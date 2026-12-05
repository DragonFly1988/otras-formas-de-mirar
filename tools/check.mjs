import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCatalog } from '../web/js/catalog.js';

const web = new URL('../web/', import.meta.url);
const base = 'https://example.test/otras-formas-de-mirar/';
const text = file => readFile(new URL(file, web), 'utf8');
const manifest = JSON.parse(await text('manifest.webmanifest'));
const sw = await text('sw.js');
const files = await readdir(web, { recursive: true, withFileTypes: true });
const paths = files.filter(entry => entry.isFile()).map(entry =>
  relative(fileURLToPath(web), join(entry.parentPath, entry.name)).split(sep).join('/')
);
const shell = new Set([...sw.matchAll(/'([^']+\.(?:html|css|js|json|webmanifest|png))'/g)].map(([, path]) => path));
let links = 0;
for (const path of paths) {
  if (path.startsWith('vendor/') || ['sw.js', '.nojekyll'].includes(path)) continue;
  assert(shell.has(path), `Sin precaché: ${path}`);
  if (!['.html', '.js'].includes(extname(path))) continue;
  const references = extname(path) === '.html'
    ? [...(await text(path)).matchAll(/(?:href|src)="([^"]+)"/g)].map(([, value]) => value)
    : [...(await text(path)).matchAll(/from '\.\/([^']+)'/g)].map(([, value]) => value);
  for (const reference of references) {
    if (reference.startsWith('https://')) continue;
    assert(!reference.startsWith('/'), `Ruta absoluta: ${path} → ${reference}`);
    const resolved = new URL(reference, new URL(path, base));
    const target = resolved.pathname.slice(new URL(base).pathname.length);
    assert(paths.includes(target), `Referencia rota: ${path} → ${reference}`);
    if (resolved.hash && !(path === 'index.html' && /^#(?:inicio|mapa|explorar|miradas|juegos)(?:\/|$)/.test(resolved.hash))) assert((await text(target)).includes(`id="${resolved.hash.slice(1)}"`), `Ancla rota: ${path} → ${reference}`);
    links += 1;
  }
}
for (const path of shell) assert(paths.includes(path), `Archivo de precaché ausente: ${path}`);
assert(paths.includes('.nojekyll'));
assert.equal(new URL(manifest.scope, base).href, base);
assert.equal(new URL(manifest.start_url, base).href, base);
for (const icon of manifest.icons) {
  const content = await readFile(new URL(icon.src, web));
  assert.equal(content.readUInt32BE(16) + 'x' + content.readUInt32BE(20), icon.sizes);
}
validateCatalog(JSON.parse(await text('data/catalogo.json')));
const shellSize = (await Promise.all([...shell].map(file => readFile(new URL(file, web))))).reduce((total, data) => total + data.length, 0);
assert(shellSize < 286_720, 'La precarga superó el presupuesto de 280 KiB.');
console.log(`${links} referencias locales y ${shell.size} archivos de precaché (${shellSize} bytes). Manifiesto y catálogo validados.`);
