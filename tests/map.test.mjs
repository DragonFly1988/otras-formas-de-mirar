import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { activeRouteOptions, fetchWalkingChoices, fetchWalkingDetour, mapCoordinates, routeContext, walkingDirections } from '../web/js/map-view.js';

const data = JSON.parse(await readFile(new URL('../web/data/walking.json', import.meta.url), 'utf8'));
const garden = { id: 'place.jardin-botanico', address: 'Av. Santa Fe 3951', coordinates: [-58.4172564, -34.5825933] };
const plaza = { id: 'place.plaza-primero-de-mayo', coordinates: [-58.3981153, -34.6115121] };

test('conserva las tres rutas reales y todas terminan junto a la puerta cartografiada', () => {
  assert.deepEqual(data.routes.map(({ id }) => id), ['route.direct', 'route.with-reale', 'route.with-xul-solar']);
  assert.deepEqual(data.access.coordinates, [-58.4189779, -34.5829095]);
  assert.equal(data.access.osm_id, 3237239994);
  const [direct] = data.routes;
  assert.deepEqual(direct.geometry.coordinates[0].map(n => n.toFixed(3)), ['-58.398', '-34.612']);
  for (const route of data.routes) {
    assert.equal(route.destination_id, garden.id);
    assert.equal(route.coordinate_order, 'request lat/lon; output GeoJSON [lon,lat]');
    assert.ok(route.distance_m > 4000 && route.distance_m < 7000);
    assert.ok(route.duration_seconds > 45 * 60 && route.duration_seconds < 120 * 60);
    assert.ok(route.waypoints.at(-1).snap_distance_m < 30);
    assert.deepEqual(route.geometry.coordinates.at(-1).map(n => n.toFixed(3)), ['-58.419', '-34.583']);
  }
});

test('respeta el orden GeoJSON, usa la entrada del Botánico y permite destinos sin coordenadas', () => {
  assert.deepEqual(mapCoordinates(garden, data.access), { lat: -34.5829095, lng: -58.4189779 });
  assert.equal(mapCoordinates({ coordinates: null }), null);
  assert.equal(mapCoordinates({ coordinates: [-58.4, 91] }), null);
  const url = new URL(walkingDirections({ lat: -34.61, lng: -58.39 }, garden, [], data.access));
  assert.equal(url.searchParams.get('travelmode'), 'walking');
  assert.equal(url.searchParams.get('destination'), 'Av. Santa Fe 3951, Buenos Aires');
  const address = new URL(walkingDirections(null, { title: 'Helado', address: 'Laprida 1200' }, []));
  assert.equal(address.searchParams.get('destination'), 'Laprida 1200, Buenos Aires');
  assert.ok(!address.searchParams.has('origin'));
});

test('ordena los desvíos comprobados por intención y mantiene respaldo directo', () => {
  const direct = activeRouteOptions(data.routes, plaza.id, garden.id, 'directo');
  assert.equal(direct[0].id, 'route.direct');
  assert.equal(activeRouteOptions(data.routes, plaza.id, garden.id, 'gastronomia')[0].id, 'route.with-reale');
  assert.equal(activeRouteOptions(data.routes, plaza.id, garden.id, 'arquitectura')[0].id, 'route.with-xul-solar');
  assert.equal(activeRouteOptions(data.routes, plaza.id, garden.id, 'libros')[0].id, 'route.direct');
  assert.equal(activeRouteOptions(data.routes, 'manual', garden.id, 'directo').length, 0);
});

test('consulta alternativas en una única solicitud y descarta geometrías inválidas', async () => {
  const raw = {
    code: 'Ok',
    routes: [
      { distance: 4400, duration: 3480, geometry: { type: 'LineString', coordinates: [[-58.398, -34.611], [-58.419, -34.583]] } },
      { distance: 4550, duration: 3660, geometry: { type: 'LineString', coordinates: [[-58.398, -34.611], [-58.401, -34.605], [-58.419, -34.583]] } },
      { distance: 4680, duration: 3680, geometry: { type: 'LineString', coordinates: [[40, 140]] } },
    ],
  };
  let calls = 0;
  const result = await fetchWalkingChoices({ lat: -34.611, lng: -58.398 }, { lat: -34.583, lng: -58.419 }, async url => {
    calls += 1;
    assert.match(url, /routed-foot/);
    assert.equal(new URL(url).searchParams.get('alternatives'), '2');
    return new Response(JSON.stringify(raw));
  });
  assert.equal(calls, 1);
  assert.equal(result.length, 2);
  assert.equal(result[1].distanceM - result[0].distanceM, 150);
});

test('expone sólo el recorrido seleccionado y compara desvíos guardados contra su directa', () => {
  const [direct, viaReale, viaXul] = data.routes;
  const selected = routeContext(viaXul, data.routes, garden.id);
  assert.equal(selected.id, viaXul.id);
  assert.equal(selected.destinationId, garden.id);
  assert.equal(selected.originId, plaza.id);
  assert.equal(selected.geometry.length, viaXul.geometry.coordinates.length);
  assert.deepEqual(selected.stops, ['place.museo-xul-solar']);
  assert.ok(Math.abs(selected.detours['place.reale-gourmet'].distanceM - (viaReale.distance_m - direct.distance_m)) < .1);
  const live = routeContext({
    id: 'live.0', live: true, distance_m: 2000, duration_seconds: 1900, stop_ids: [],
    geometry: [{lat: -34.61, lng: -58.39}, {lat: -34.58, lng: -58.41}],
  }, [], garden.id);
  assert.deepEqual(live.geometry[1], {lat: -34.58, lng: -58.41});
  assert.deepEqual(live.detours, {});
});

test('compara en la misma red la ruta directa y la ruta pasando por una parada', async () => {
  const calls = [];
  const origin = { lat: -34.61, lng: -58.398 };
  const destination = { lat: -34.58, lng: -58.419 };
  const stop = { lat: -34.60, lng: -58.403 };
  const result = await fetchWalkingDetour(origin, destination, stop, async url => {
    calls.push(new URL(url));
    const direct = calls.length === 1;
    return new Response(JSON.stringify({
      code: 'Ok', routes: [{
        distance: direct ? 4200 : 4320, duration: direct ? 3100 : 3220,
        geometry: { type: 'LineString', coordinates: [[-58.398,-34.61],[-58.419,-34.58]] },
      }],
    }));
  }, async () => {});
  assert.equal(calls.length, 2);
  assert.match(calls[1].pathname, /-58\.398,-34\.61;-58\.403,-34\.6;-58\.419,-34\.58/);
  assert.equal(calls[0].searchParams.get('alternatives'), 'false');
  assert.equal(result.distanceM, 120);
  assert.equal(result.durationS, 120);
  assert.equal(result.basis, 'direct');
  assert.deepEqual(result.origin, origin);
});
