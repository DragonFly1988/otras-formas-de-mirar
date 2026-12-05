import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { distance, nearRoute } from '../web/js/geometry.js';
import { loadGraph, walk, drift, sameWalk, sharedShare, shapes } from '../web/js/streets.js';
import { addStop, advance, findUtils, keepWalk, loadUtils, markStop, moveStop, pendingStops, publishedOpen, savedWalk,
  sequence, trackProgress } from '../web/js/walk.js';
import { createContext } from '../web/js/context.js';
import { recommend } from '../web/js/recommendations.js';

const json = async name => JSON.parse(await readFile(new URL('../web/data/' + name, import.meta.url), 'utf8'));
const graph = loadGraph(await json('calles.json'));
const utils = loadUtils(await json('utiles.json'));
const plaza = { lat: -34.6115121, lng: -58.3981153 };
const garden = { lat: -34.5829095, lng: -58.4189779 };

// Cada tramo del recorrido, salvo el primer y último trecho hasta la calle, pisa la red cartografiada.
function onStreets(path) {
  for (let i = 1; i < path.line.length; i += 1) {
    const a = path.line[i - 1];
    const b = path.line[i];
    const middle = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
    const gap = Math.min(...path.edges.map(({ edge }) => nearRoute(middle, edge.line).offsetM));
    assert.ok(gap < 3, `tramo fuera de la red: ${gap.toFixed(1)} m`);
  }
}

test('cada forma de caminar usa sólo calles, llega al destino y explica sus medidas', () => {
  const direct = walk(graph, [plaza, garden]);
  assert.ok(direct.distanceM > 3800 && direct.distanceM < 5000, String(direct.distanceM));
  for (const [shape] of shapes) {
    // La deriva siempre se pide a través de la búsqueda de semillas, como hace la aplicación.
    const path = shape === 'deriva' ? drift(graph, [plaza, garden], { budget: '30', seed: 5 }) : walk(graph, [plaza, garden], { shape, budget: '30' });
    assert.ok(path, shape);
    onStreets(path);
    assert.ok(distance(path.line[0], plaza) < 120 && distance(path.line.at(-1), garden) < 120, shape);
    assert.ok(path.within, shape + ' supera el presupuesto');
    assert.ok(path.extraS <= 30 * 60 + 30);
    assert.ok(Number.isInteger(path.turns) && path.streetCount > 0);
    if (shape !== 'directo') assert.ok(path.shared < .75, `${shape} comparte ${path.shared}`);
  }
});

test('los patrones difieren entre sí y el tiempo elegido limita el desvío', () => {
  const options = ['escalonado', 'zigzag', 'largos', 'otro'].map(shape => walk(graph, [plaza, garden], { shape, budget: '30' }));
  for (let i = 0; i < options.length; i += 1) {
    for (let j = i + 1; j < options.length; j += 1) assert.ok(!sameWalk(options[i], options[j]), `${i} y ${j} iguales`);
  }
  assert.ok(options[1].turns > options[2].turns * 1.5, 'zigzag dobla bastante más que tramos largos');
  const short = walk(graph, [plaza, garden], { shape: 'zigzag', budget: 'similar' });
  assert.ok(!short.within || short.extraS <= 5 * 60 + 30);
});

test('la deriva se reproduce con la misma semilla y ofrece otra distinta', () => {
  const first = drift(graph, [plaza, garden], { budget: '20', seed: 11 });
  const again = walk(graph, [plaza, garden], { shape: 'deriva', budget: '20', seed: first.seed });
  assert.equal(sharedShare(again.edges, first.edges), 1);
  const next = drift(graph, [plaza, garden], { budget: '20', seed: first.seed + 1, previous: [first] });
  assert.ok(!sameWalk(first, next));
});

test('las paradas se recorren en orden y fuera del callejero no se inventa camino', () => {
  const stop = { lat: -34.5947334, lng: -58.4078939 };
  const path = walk(graph, [plaza, stop, garden]);
  onStreets(path);
  assert.ok(nearRoute(stop, path.line).offsetM < 60);
  assert.equal(walk(graph, [plaza, { lat: -34.65, lng: -58.52 }]), null);
});

const line = walk(graph, [plaza, garden]).line;
const along = metres => {
  let walked = 0;
  for (let i = 1; i < line.length; i += 1) {
    const step = distance(line[i - 1], line[i]);
    if (walked + step >= metres) {
      const t = (metres - walked) / step;
      return { lat: line[i - 1].lat + (line[i].lat - line[i - 1].lat) * t, lng: line[i - 1].lng + (line[i].lng - line[i - 1].lng) * t };
    }
    walked += step;
  }
  return line.at(-1);
};
const fix = (p, at, extra = {}) => ({ ...p, kind: 'gps', accuracy: 10, at, ...extra });
const aside = (p, metres) => ({ lat: p.lat, lng: p.lng + metres / 91500 });
// Un punto apartado una distancia clara de todo el trazado.
const away = (metres, offset) => {
  for (const side of [1, -1]) {
    const p = aside(along(metres), side * offset);
    if (nearRoute(p, line).offsetM > offset * .6) return p;
  }
  return { lat: along(metres).lat - offset / 111000, lng: along(metres).lng - offset / 91500 };
};

test('el avance distingue sobre el trazado, apartado, afuera e imprecisión sin volver al comienzo', () => {
  let state = trackProgress(null, fix(along(1500), 1000), line, 1000);
  assert.equal(state.status, 'sobre');
  assert.ok(Math.abs(state.alongM - 1500) < 40);
  const imprecise = trackProgress(state, fix(away(1500, 600), 2000, { accuracy: 800 }), line, 2000);
  assert.equal(imprecise.status, 'imprecisa');
  assert.equal(imprecise.alongM, state.alongM);
  const one = trackProgress(state, fix(away(1600, 220), 30_000), line, 30_000);
  assert.equal(one.status, 'leve', 'una sola lectura apartada no declara el desvío');
  const two = trackProgress(one, fix(away(1700, 240), 60_000), line, 60_000);
  assert.equal(two.status, 'fuera');
  assert.equal(two.alongM, state.alongM);
  const back = trackProgress(two, fix(along(1900), 90_000), line, 90_000);
  assert.equal(back.status, 'sobre');
  assert.ok(back.alongM > 1850);
});

test('sin posición propia no se supone avance', () => {
  const state = { activeRoute: { id: 'a', geometry: line }, location: fix(along(900), 1) };
  advance(state, 1);
  const reopened = { activeRoute: { id: 'a', geometry: line }, location: null, progress: state.progress };
  assert.equal(advance(reopened, 9e6).status, 'sin-gps');
  assert.ok(reopened.activeRoute.progress.alongM > 850);
});

test('las propuestas de camino usan el avance seguido por el mapa', () => {
  const at = along(2000);
  const item = (id, p) => ({ id, type: 'place', title: id, coordinates: [p.lng, p.lat], categories: ['curiosidades'] });
  const context = createContext({
    location: { ...away(2000, 300), kind: 'gps', accuracy: 10 }, destination: 'x',
    activeRoute: { destinationId: 'x', geometry: line, durationS: 3200, detours: {}, progress: { status: 'fuera', alongM: 2000, offsetM: 280 } },
  });
  const rows = recommend([item('atras', along(300)), item('adelante', along(2400))], context, 'camino');
  assert.equal(rows[0].item.id, 'adelante');
  assert.ok(!rows.some(row => row.item.id === 'atras'));
  assert.ok(at);
});

test('la secuencia ordena por avance y separa lo que quedó atrás', () => {
  const entries = [2500, 400, 1200].map(metres => ({ place: { id: 'p' + metres, title: 'p' }, coords: along(metres) }));
  const found = sequence(line, entries, { alongM: 1000 });
  assert.deepEqual(found.map(item => item.place.id), ['p400', 'p1200', 'p2500']);
  assert.deepEqual(found.map(item => item.passed), [true, false, false]);
  assert.deepEqual(found.map(item => item.number), [1, 2, 3]);
});

test('varias paradas conviven: se ordenan, se marcan y no se reemplazan', () => {
  const state = {};
  const stop = (id, metres) => ({ id, title: id, ...along(metres) });
  const ends = [plaza, garden];
  assert.equal(addStop(state, stop('lejos', 3500), { ends }), 'agregada');
  assert.equal(addStop(state, stop('cerca', 600), { ends }), 'agregada');
  assert.deepEqual(pendingStops(state).map(item => item.id), ['cerca', 'lejos']);
  assert.equal(addStop(state, stop('cerca', 600), { ends }), 'repetida');
  assert.ok(moveStop(state, 'lejos', -1));
  markStop(state, 'lejos', 'visitada');
  assert.deepEqual(pendingStops(state).map(item => item.id), ['cerca']);
  for (let i = 0; i < 5; i += 1) addStop(state, stop('otra' + i, 1000 + i));
  assert.equal(addStop(state, stop('séptima', 100)), 'lleno');
});

test('el recorrido guardado vence y, sin permiso de recordar, no conserva el punto de partida', () => {
  const state = {};
  keepWalk(state, { id: 'live.1', geometry: line }, 'x', { trimStart: 200, now: 0 });
  assert.ok(distance(state.walk.route.geometry[0], line[0]) > 195);
  assert.ok(savedWalk(state, 'x', 1000));
  assert.equal(savedWalk(state, 'y', 1000), null);
  assert.equal(savedWalk(state, 'x', 13 * 3600_000), null);
});

test('los horarios publicados sólo se interpretan cuando son claros', () => {
  assert.equal(publishedOpen('24/7', 6, 0), true);
  assert.equal(publishedOpen('Mo-Sa 09:00-13:00,17:00-21:00; Su off', 6, 11 * 60), true);
  assert.equal(publishedOpen('Mo-Sa 09:00-13:00,17:00-21:00; Su off', 0, 11 * 60), false);
  assert.equal(publishedOpen('Mo-Fr 09:00-18:00', 6, 600), false);
  assert.equal(publishedOpen('sunrise-sunset', 6, 600), null);
  assert.equal(publishedOpen('', 6, 600), null);
});

test('los puntos útiles conservan su origen y priorizan el tramo que queda', () => {
  assert.ok(utils.length > 800);
  for (const item of utils) assert.match(item.id, /^osm\.[nwr]\d+$/);
  for (const need of ['kiosco', 'super', 'panaderia']) {
    const found = findUtils(utils, need, { line, alongM: 2000, location: along(2000) });
    assert.ok(found.length, need);
    assert.ok(found.every(entry => entry.item.kind === need));
    assert.ok(found.filter(entry => entry.offsetM !== null).every(entry => entry.offsetM <= 220));
  }
});
