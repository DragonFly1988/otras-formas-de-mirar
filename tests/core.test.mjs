import test from 'node:test';
import assert from 'node:assert/strict';
import { point, distance, nearRoute, chooseDetours } from '../web/js/geometry.js';
import { validateCatalog, loadCatalog } from '../web/js/catalog.js';
import { createEventLog, createLastPosition } from '../web/js/storage.js';
import { createContext } from '../web/js/context.js';
import { googleMapsURL, routeFromOSRM } from '../web/js/routing.js';

const a = point(0, 0);
const b = point(0, 0.01);
const c = point(0.001, 0.005);
const catalog = { version: 1, items: [{ id: 'a', title: 'Ejemplo', lat: 0, lng: 0 }] };
const storage = () => {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
};

test('coordenadas válidas, polos y longitudes límite', () => {
  assert.deepEqual(point('90', '-180'), { lat: 90, lng: -180 });
  for (const invalid of ['', null, true, '0x20', Infinity, -91]) assert.throws(() => point(invalid, 0));
  assert.throws(() => point(0, 181));
});

test('distancia, segmento interior, segmento degenerado y antimeridiano', () => {
  assert.ok(Math.abs(distance(a, b) - 1112) < 2);
  const projected = nearRoute(c, [a, a, b]);
  assert.ok(Math.abs(projected.offsetM - 111) < 1);
  assert.ok(Math.abs(projected.alongM - 556) < 2);
  assert.equal(nearRoute(c, [a]), null);
  assert.ok(nearRoute(point(0.001, 180), [point(0, 179.99), point(0, -179.99)]).offsetM < 112);
  assert.ok(nearRoute(point(0, 0), [point(0, 179.99), point(0, -179.99)]).offsetM > 19_000_000);
});

test('desvío total de red, corredor y orden de ruta', () => {
  const base = { distanceM: 1112, geometry: [a, b] };
  const stops = [{ id: 'a', ...a }, { id: 'b', ...c }, { id: 'c', ...point(0.01, 0.005) }];
  const alternatives = [
    { stops: ['a', 'b'], distanceM: 1250 },
    { stops: ['b', 'a'], distanceM: 1200 },
    { stops: ['c'], distanceM: 1112 },
    { stops: ['b'], distanceM: 1200 },
  ];
  assert.deepEqual(chooseDetours(base, stops, alternatives, { maxOffsetM: 130, maxExtraM: 100 }).map(x => x.stops), [['b']]);
  assert.deepEqual(chooseDetours(base, stops, alternatives, { maxOffsetM: 130, maxExtraM: 150 }).map(x => x.stops), [['a', 'b'], ['b']]);
});

test('contrato JSON, HTTP inválido y rechazo de duplicados', async () => {
  assert.deepEqual(validateCatalog(catalog).items[0], catalog.items[0]);
  assert.throws(() => validateCatalog({ version: 2, items: [] }));
  assert.throws(() => validateCatalog({ version: 1, items: [...catalog.items, ...catalog.items] }));
  assert.throws(() => validateCatalog({ version: 1, items: [{ ...catalog.items[0], lat: '0' }] }));
  await assert.rejects(loadCatalog('https://example.test/catalog.json', async () => new Response('{}', { status: 503 })), /503/);
  await assert.rejects(loadCatalog('https://example.test/catalog.json', async () => new Response('{')), /JSON/);
});

test('bitácora acotada, lista de campos permitidos y borrado', () => {
  const store = storage();
  const log = createEventLog(store, 'test', () => new Date('2026-12-05T00:00:00Z'), 5);
  for (const type of ['mostrar', 'consultar', 'seleccionar', 'descartar', 'completar']) log.record(type, 'item-1', { lat: -34 });
  assert.throws(() => log.record('otro', 'item-1'));
  assert.throws(() => log.record('mostrar', '-34.60,-58.30'));
  assert.deepEqual(Object.keys(log.read()[0]).sort(), ['at', 'itemId', 'type']);
  log.record('mostrar', 'item-2');
  assert.equal(log.read().length, 5);
  assert.equal(log.read()[0].type, 'consultar');
  log.clear();
  assert.deepEqual(log.read(), []);
});

test('última posición redondeada, caducidad y separación de la bitácora', () => {
  let now = 1_000;
  const last = createLastPosition(storage(), 'test', () => now);
  last.save(point(-34.12345, -58.12345));
  assert.deepEqual(last.read(), { lat: -34.123, lng: -58.123, at: 1_000 });
  now += 86_400_001;
  assert.equal(last.read(), null);
});

test('hora contextual inyectable en el huso de Buenos Aires', () => {
  const context = createContext({ now: new Date('2026-12-05T02:59:00Z'), availabilityMinutes: 30 });
  assert.equal(context.local.hour, 23);
  assert.equal(context.local.date, '2026-12-04');
  assert.equal(context.availabilityMinutes, 30);
  assert.equal(createContext({ now: new Date('2026-12-05T03:00:00Z') }).local.hour, 0);
});

test('Google Maps peatonal, límite de paradas y adaptador OSRM', () => {
  const url = new URL(googleMapsURL(a, b, [c]));
  assert.equal(url.origin, 'https://www.google.com');
  assert.equal(url.searchParams.get('api'), '1');
  assert.equal(url.searchParams.get('travelmode'), 'walking');
  assert.equal(url.searchParams.get('waypoints'), '0.001,0.005');
  assert.throws(() => googleMapsURL(a, b, [c,c,c,c]));
  const route = routeFromOSRM({ code: 'Ok', routes: [{ distance: 1200, duration: 1000, geometry: { type: 'LineString', coordinates: [[0,0],[0.01,0]] } }] });
  assert.deepEqual(route.geometry, [a, b]);
  assert.throws(() => routeFromOSRM({ code: 'NoRoute' }));
});
