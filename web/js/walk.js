// Estado del paseo: avance y desvíos, secuencia de hallazgos, paradas elegidas y puntos útiles.
// Es la única interpretación del progreso: la usan el mapa y las propuestas de Inicio.
import { distance, nearRoute, point } from './geometry.js';

export const maxStops = 6;
export const mapsStops = 3; // Google Maps en navegador de teléfono admite hasta tres puntos intermedios.
export const walkLife = 12 * 60 * 60 * 1000;
const imprecise = 100;

// Proyección sobre el trazado que prefiere seguir cerca de donde iban, para que los cruces
// o los tramos paralelos no los hagan saltar hacia adelante o al comienzo.
export function project(p, line, around = null) {
  const global = nearRoute(p, line);
  if (around === null || !global) return global;
  let walked = 0;
  let local = null;
  for (let i = 1; i < line.length; i += 1) {
    const length = distance(line[i - 1], line[i]);
    if (walked + length >= around - 150 && walked <= around + 600) {
      const hit = nearRoute(p, [line[i - 1], line[i]]);
      if (!local || hit.offsetM < local.offsetM) local = { offsetM: hit.offsetM, alongM: walked + hit.alongM };
    }
    walked += length;
  }
  return local && local.offsetM <= Math.max(global.offsetM + 25, 40) ? local : global;
}

export function trackProgress(previous, fix, line, now = Date.now()) {
  const state = previous ?? { alongM: 0, offsetM: null, status: 'sin-gps', offSince: null, offCount: 0, fixAt: null };
  if (!line?.length || line.length < 2 || !fix) return state;
  if (fix.kind !== 'gps') {
    const hit = nearRoute(fix, line);
    return { ...state, status: 'sin-gps', offsetM: Math.round(hit.offsetM), offSince: null, offCount: 0,
      alongM: hit.offsetM <= 150 ? hit.alongM : state.alongM };
  }
  const accuracy = fix.accuracy ?? 50;
  const at = fix.at ?? now;
  // Una lectura imprecisa no mueve el avance ni declara un desvío.
  if (accuracy > imprecise) return { ...state, status: 'imprecisa', fixAt: at };
  const hit = project(fix, line, previous ? state.alongM : null);
  const offsetM = Math.round(hit.offsetM);
  const close = Math.max(40, accuracy);
  const away = state.status === 'fuera';
  if (offsetM <= close || away && offsetM <= 70) {
    return { alongM: hit.alongM, offsetM, status: 'sobre', offSince: null, offCount: 0, fixAt: at };
  }
  if (!away && offsetM <= Math.max(110, accuracy * 1.5)) {
    return { alongM: hit.alongM, offsetM, status: 'leve', offSince: null, offCount: 0, fixAt: at };
  }
  const offSince = state.offSince ?? at;
  const offCount = state.offSince === null ? 1 : state.offCount + (at !== state.fixAt ? 1 : 0);
  const confirmed = away || offCount >= 2 && at - offSince >= 20_000 || now - offSince >= 60_000
    || offsetM > 350 && accuracy <= 50;
  // El avance logrado se conserva: salir del trazado no los devuelve al comienzo.
  return { alongM: state.alongM, offsetM, status: confirmed ? 'fuera' : 'leve', offSince, offCount, fixAt: at };
}

export const statusText = {
  sobre: 'Van sobre el recorrido.',
  leve: 'Un poco apartados del trazado.',
  fuera: 'Están explorando fuera del recorrido.',
  imprecisa: 'La posición llega imprecisa: el avance queda donde estaba.',
};

// Actualiza el avance del recorrido elegido y lo deja a la vista de todos los que lo consultan.
export function advance(state, now = Date.now()) {
  const route = state.activeRoute;
  if (!route?.geometry?.length) return null;
  const previous = state.progress?.routeId === route.id ? state.progress : null;
  // Sin posición propia no se supone dónde están: se conserva lo que había.
  if (!state.location) {
    route.progress = previous ? { ...previous, status: 'sin-gps' } : null;
    return route.progress;
  }
  const data = trackProgress(previous, state.location, route.geometry, now);
  const next = { ...data, routeId: route.id, quiet: data.status === 'fuera' && Boolean(previous?.quiet) };
  state.progress = next;
  route.progress = next;
  if (state.walk?.route?.id === route.id) state.walk.at = now;
  return next;
}

// Hallazgos junto a un trazado, en el orden en que aparecen al caminarlo.
export function sequence(line, entries, { alongM = 0, within = 180, skip = new Set(), limit = 30 } = {}) {
  if (!line?.length || line.length < 2) return [];
  const found = entries.flatMap(entry => {
    if (skip.has(entry.place.id)) return [];
    const hit = nearRoute(entry.coords, line);
    return hit && hit.offsetM <= within ? [{ ...entry, alongM: hit.alongM, offsetM: Math.round(hit.offsetM) }] : [];
  }).sort((a, b) => a.alongM - b.alongM || a.offsetM - b.offsetM);
  // Si hay demasiados, quedan los más pegados al camino, sin perder el orden.
  const kept = found.length > limit
    ? [...found].sort((a, b) => a.offsetM - b.offsetM).slice(0, limit).sort((a, b) => a.alongM - b.alongM) : found;
  return kept.map((item, index) => ({ ...item, number: index + 1, aheadM: item.alongM - alongM, passed: item.alongM < alongM - 40 }));
}

/* ---------- Paradas elegidas ---------- */
export function readStops(state) {
  if (!Array.isArray(state.stops)) return [];
  return state.stops.filter(stop => stop && typeof stop.id === 'string' && Number.isFinite(stop.lat) && Number.isFinite(stop.lng));
}

export const pendingStops = state => readStops(state).filter(stop => stop.status === 'pendiente');

// Sin indicación en contra, la parada nueva entra donde menos alarga el paseo entre partida y destino.
function bestPosition(pending, entry, ends) {
  if (!ends?.every(Boolean)) return pending.length;
  const total = list => [ends[0], ...list, ends[1]].reduce((sum, p, i, all) => i ? sum + distance(all[i - 1], p) : 0, 0);
  let best = pending.length;
  let shortest = Infinity;
  for (let i = 0; i <= pending.length; i += 1) {
    const length = total([...pending.slice(0, i), entry, ...pending.slice(i)]);
    if (length < shortest - 1) { shortest = length; best = i; }
  }
  return best;
}

export function addStop(state, stop, { ends = null } = {}) {
  const stops = readStops(state);
  const known = stops.find(item => item.id === stop.id);
  if (known?.status === 'pendiente') return 'repetida';
  if (pendingStops(state).length >= maxStops) return 'lleno';
  const entry = { id: stop.id, title: stop.title, ...point(stop.lat, stop.lng), status: 'pendiente' };
  const others = stops.filter(item => item.id !== stop.id);
  const pending = others.filter(item => item.status === 'pendiente');
  const at = bestPosition(pending, entry, ends);
  const index = at < pending.length ? others.indexOf(pending[at]) : others.length;
  state.stops = [...others.slice(0, index), entry, ...others.slice(index)];
  return 'agregada';
}

export function removeStop(state, id) {
  state.stops = readStops(state).filter(stop => stop.id !== id);
}

export function markStop(state, id, status) {
  state.stops = readStops(state).map(stop => stop.id === id ? { ...stop, status } : stop);
}

// Sube o baja una parada pendiente respecto de las otras pendientes.
export function moveStop(state, id, direction) {
  const stops = readStops(state);
  const pending = stops.filter(stop => stop.status === 'pendiente');
  const index = pending.findIndex(stop => stop.id === id);
  const other = pending[index + direction];
  if (index < 0 || !other) return false;
  const a = stops.indexOf(pending[index]);
  const b = stops.indexOf(other);
  [stops[a], stops[b]] = [stops[b], stops[a]];
  state.stops = stops;
  return true;
}

/* ---------- Recorrido que sobrevive a una recarga ---------- */
export function keepWalk(state, route, destinationId, { trimStart = 0, now = Date.now() } = {}) {
  let geometry = route.geometry;
  if (trimStart) {
    const origin = geometry[0];
    const first = geometry.findIndex(p => distance(origin, p) > trimStart);
    geometry = first > 0 && first < geometry.length - 1 ? geometry.slice(first) : geometry.slice(-2);
  }
  const round = p => ({ lat: Math.round(p.lat * 1e5) / 1e5, lng: Math.round(p.lng * 1e5) / 1e5 });
  state.walk = { at: now, destinationId, route: { ...route, geometry: geometry.map(round) } };
}

export function savedWalk(state, destinationId, now = Date.now()) {
  const walk = state.walk;
  if (!walk || walk.destinationId !== destinationId || !(now - walk.at < walkLife)) return null;
  return walk.route?.geometry?.length > 1 ? walk : null;
}

/* ---------- Puntos útiles ---------- */
export const utilKinds = {
  super: 'Supermercado', kiosco: 'Kiosco', almacen: 'Almacén o autoservicio', panaderia: 'Panadería',
  farmacia: 'Farmacia', bano: 'Baño público', agua: 'Bebedero', plaza: 'Plaza o parque',
};

export const needs = [
  ['agua', 'Agua', ['agua', 'kiosco', 'almacen', 'super']],
  ['kiosco', 'Kiosco', ['kiosco']],
  ['super', 'Supermercado', ['super']],
  ['panaderia', 'Panadería', ['panaderia']],
  ['picada', 'Para la picada', ['almacen', 'super', 'panaderia']],
  ['sentarse', 'Sentarse', ['plaza']],
  ['bano', 'Baño', ['bano']],
  ['farmacia', 'Farmacia', ['farmacia']],
];

export function loadUtils(raw) {
  if (raw?.version !== 1 || !Array.isArray(raw.rows)) throw new Error('La capa de puntos útiles no es válida.');
  const [south, west] = raw.bbox;
  return raw.rows.map(([kind, lat, lng, osm, name = '', hours = '', address = '', note = '']) => ({
    id: 'osm.' + osm, kind, hours, address, note,
    title: name || utilKinds[kind] + (address ? ' de ' + address : ' sin nombre cargado'),
    lat: south + lat / raw.scale, lng: west + lng / raw.scale,
  }));
}

const days = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

// Interpreta sólo horarios simples. Ante cualquier duda devuelve null en vez de adivinar.
export function publishedOpen(hours, day, minute) {
  if (!hours) return null;
  if (hours.trim() === '24/7') return true;
  let result = false;
  let understood = false;
  for (const raw of hours.split(';')) {
    const rule = raw.trim();
    if (!rule || /^PH\b/.test(rule)) continue;
    const match = /^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)(?:,(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)*)?\s*(off|closed|(?:\d\d:\d\d-\d\d:\d\d)(?:\s*,\s*\d\d:\d\d-\d\d:\d\d)*)$/.exec(rule);
    if (!match) return null;
    understood = true;
    const covered = !match[1] || match[1].split(',').some(range => {
      const [from, to = from] = range.split('-').map(name => days.indexOf(name));
      return from <= to ? day >= from && day <= to : day >= from || day <= to;
    });
    if (!covered) continue;
    result = !/off|closed/.test(match[2]) && match[2].split(',').some(range => {
      const [open, close] = range.trim().split('-').map(time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3)));
      return close > open ? minute >= open && minute < close : minute >= open || minute < close;
    });
  }
  return understood ? result : null;
}

export function hoursLine(item, day, minute) {
  if (!item.hours) return item.kind === 'plaza' || item.kind === 'agua' ? '' : 'Sin horario cargado';
  const open = publishedOpen(item.hours, day, minute);
  const when = open === null ? 'Horario publicado' : open ? 'Abierto a esta hora según el horario publicado' : 'Cerrado a esta hora según el horario publicado';
  return `${when}: ${item.hours}`;
}

// Primero lo que queda sobre el tramo restante y exige apartarse poco; sin recorrido, lo cercano.
export function findUtils(utils, need, { line = null, alongM = 0, location = null, day, minute, limit = 6 } = {}) {
  const kinds = needs.find(([id]) => id === need)?.[2];
  if (!kinds) return [];
  return utils.flatMap(item => {
    if (!kinds.includes(item.kind)) return [];
    const straightM = location ? distance(location, item) : null;
    const hit = line?.length > 1 ? nearRoute(item, line) : null;
    const onWay = hit && hit.offsetM <= 220 && hit.alongM >= alongM - 40;
    if (!onWay && (straightM === null || straightM > 900)) return [];
    const open = day === undefined ? null : publishedOpen(item.hours, day, minute);
    const score = (onWay ? hit.offsetM * 3 + Math.max(0, hit.alongM - alongM) * .25 : 250 + straightM * 1.2)
      + (open === false ? 900 : open === true ? -40 : 0) + kinds.indexOf(item.kind) * 60;
    return [{ item, score, straightM, offsetM: onWay ? Math.round(hit.offsetM) : null,
      aheadM: onWay ? Math.max(0, hit.alongM - alongM) : null, open }];
  }).sort((a, b) => a.score - b.score).slice(0, limit);
}
