import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCatalog } from '../web/js/catalog.js';

const web = new URL('../web/', import.meta.url);
const base = 'https://example.test/otras-formas-de-mirar/';
const load = file => readFile(new URL(file, web), 'utf8');
const manifest = JSON.parse(await load('manifest.webmanifest'));
const sw = await load('sw.js');
const files = await readdir(web, {recursive:true,withFileTypes:true});
const paths = files.filter(entry=>entry.isFile()).map(entry=>relative(fileURLToPath(web),join(entry.parentPath,entry.name)).split(sep).join('/'));
const legacy = new Set(['contexto.html','ruta.html','ubicacion.html','css/site.css','data/catalogo.json','data/recorrido.json',
  'js/catalog.js','js/context-page.js','js/location-page.js','js/route-page.js']);
const omitted = new Set(['sw.js','.nojekyll','vendor/leaflet/leaflet.js.map','vendor/leaflet/LICENSE']);
const inventory = new Set([...sw.matchAll(/'([^']+\.(?:html|css|js|json|webmanifest|png|webp))'/g)].map(([,path])=>path));
let links = 0;
for (const path of paths) {
  if (omitted.has(path)) continue;
  if (!legacy.has(path)) assert(inventory.has(path),`Sin precaché: ${path}`);
  if (path.startsWith('vendor/') || !['.html','.js'].includes(extname(path))) continue;
  const source = await load(path);
  const references = extname(path)==='.html'
    ? [...source.matchAll(/(?:href|src)="([^"]+)"/g)].map(([,value])=>value)
    : [...source.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"](\.\/[^'"]+)['"]/g)].map(([,value])=>value);
  for (const reference of references) {
    if (reference.startsWith('https://')) continue;
    assert(!reference.startsWith('/'),`Ruta absoluta: ${path} → ${reference}`);
    const url = new URL(reference,new URL(path,base));
    const target = url.pathname.slice(new URL(base).pathname.length);
    assert(paths.includes(target),`Referencia rota: ${path} → ${reference}`);
    assert(legacy.has(path) || !legacy.has(target), `Dependencia de laboratorio: ${path} → ${target}`);
    const hashRoute = path==='index.html' && /^#(?:inicio|mapa|explorar|miradas|juegos)(?:\/|$)/.test(url.hash);
    if (url.hash && !hashRoute) assert((await load(target)).includes(`id="${url.hash.slice(1)}"`),`Ancla rota: ${path} → ${reference}`);
    links++;
  }
}
for (const path of inventory) assert(paths.includes(path) && !legacy.has(path),`Archivo de precaché incorrecto: ${path}`);
assert(paths.includes('.nojekyll'));
assert.equal(new URL(manifest.scope,base).href,base);
assert.equal(new URL(manifest.start_url,base).href,base);
for (const icon of manifest.icons) {
  const content = await readFile(new URL(icon.src,web));
  assert.equal(content.readUInt32BE(16)+'x'+content.readUInt32BE(20),icon.sizes);
}
validateCatalog(JSON.parse(await load('data/catalogo.json')));
const sizeOf=async entries=>(await Promise.all(entries.map(file=>readFile(new URL(file,web))))).reduce((total,data)=>total+data.length,0);
const core=[...inventory].filter(file=>!file.startsWith('media/') && !file.startsWith('data/'));
const data=[...inventory].filter(file=>file.startsWith('data/'));
const media=[...inventory].filter(file=>file.startsWith('media/'));
const sizes=await Promise.all([sizeOf(core),sizeOf(data),sizeOf(media)]);
// 1.5.0 suma la red de calles y los puntos útiles de OpenStreetMap, y el cálculo local de recorridos.
// 1.4.0 amplió el margen de 420 a 432 KiB: baraja, cartas por contexto y comprobación de versión.
assert(sizes[0] < 500*1024, 'El código y estilos superaron 500 KiB de precaché.');
assert(sizes[1] < 660*1024, 'Los datos esenciales superaron 660 KiB de precaché.');
assert(sizes[2] < 685*1024, 'Las fotos opcionales superaron 685 KiB de precaché.');
console.log(`${links} referencias locales y ${inventory.size} archivos de precaché. Código e interfaz ${sizes[0]} B, datos ${sizes[1]} B, fotografías ${sizes[2]} B.`);
