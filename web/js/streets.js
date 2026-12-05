// Red local de calles (OpenStreetMap) y formas de caminarla. Todo se calcula en el dispositivo:
// cada tramo de un recorrido es un tramo cartografiado, nunca una línea trazada entre puntos.
import { distance, nearRoute } from './geometry.js';

export const walkSpeed = 1.33; // metros por segundo, como las rutas guardadas; no cuenta esperas
const snapLimit = 220;
const rad = Math.PI / 180;

export const shapes = [
  ['directo', 'Directo', 'El camino más corto por las calles.'],
  ['escalonado', 'Escalonado', 'Tres cuadras para un lado, una para el otro, una, dos.'],
  ['zigzag', 'Zigzag', 'Doblar casi en cada esquina.'],
  ['largos', 'Tramos largos', 'Pocas dobladas y trechos de distinto largo.'],
  ['otro', 'Por otro lado', 'Lejos del corredor del camino directo.'],
  ['tranquilo', 'Calles tranquilas', 'Evita avenidas cuando se puede.'],
  ['deriva', 'Deriva', 'Una variante al azar. Se puede pedir otra.'],
];
// Cuadras seguidas que busca cada patrón antes de doblar.
const runs = { escalonado: [3, 1, 1, 2], zigzag: [1, 1, 2, 1], largos: [4, 9, 2, 7] };

export const budgets = [
  ['similar', 'Parecido al directo', 5],
  ['10', 'Hasta 10 min más', 10],
  ['20', 'Hasta 20 min más', 20],
  ['30', 'Hasta 30 min más', 30],
  ['libre', 'Sin apuro', Infinity],
];

const bearing = (a, b) => Math.atan2((b.lng - a.lng) * Math.cos(a.lat * rad), b.lat - a.lat) / rad;
const turn = (from, to) => ((to - from + 540) % 360) - 180;

export function loadGraph(raw) {
  if (raw?.version !== 1 || !raw.nodes?.length || !raw.edges?.length) throw new Error('La red de calles no es válida.');
  const [south, west] = raw.bbox;
  const at = (lat, lng) => ({ lat: south + lat / raw.scale, lng: west + lng / raw.scale });
  const nodes = [];
  for (let i = 0; i < raw.nodes.length; i += 2) nodes.push(at(raw.nodes[i], raw.nodes[i + 1]));
  const out = nodes.map(() => []);
  const edges = raw.edges.map(([a, b, name, avenue, shape = []], id) => {
    const line = [nodes[a]];
    for (let i = 0; i < shape.length; i += 2) line.push(at(shape[i], shape[i + 1]));
    line.push(nodes[b]);
    return { id, a, b, name: raw.names[name], avenue, line, length: lineLength(line) };
  });
  for (const edge of edges) {
    for (const forward of [true, false]) {
      const line = forward ? edge.line : [...edge.line].reverse();
      out[forward ? edge.a : edge.b].push({
        edge, line, from: forward ? edge.a : edge.b, to: forward ? edge.b : edge.a, index: edge.id * 2 + (forward ? 0 : 1),
        start: bearing(line[0], line[1]), end: bearing(line.at(-2), line.at(-1)),
      });
    }
  }
  const arcs = [];
  for (const list of out) for (const arc of list) arcs[arc.index] = arc;
  const graph = { nodes, edges, out, arcs, bbox: raw.bbox, date: raw.date, source: raw.source };
  graph.covers = p => covers(graph, p);
  return graph;
}

export function lineLength(line) {
  let total = 0;
  for (let i = 1; i < line.length; i += 1) total += distance(line[i - 1], line[i]);
  return total;
}

export function covers(graph, p) {
  const [south, west, north, east] = graph.bbox;
  return p.lat >= south && p.lat <= north && p.lng >= west && p.lng <= east;
}

// El punto más cercano sobre la red, partido en las dos mitades de su tramo.
function snap(graph, p) {
  if (!covers(graph, p)) return null;
  let best = null;
  for (const edge of graph.edges) {
    const middle = edge.line[0];
    if (Math.abs(middle.lat - p.lat) > .012 || Math.abs(middle.lng - p.lng) > .014) continue;
    const hit = nearRoute(p, edge.line);
    if (!best || hit.offsetM < best.offsetM) best = { edge, ...hit };
  }
  if (!best || best.offsetM > snapLimit) return null;
  const { edge, alongM } = best;
  let walked = 0;
  for (let i = 1; i < edge.line.length; i += 1) {
    const a = edge.line[i - 1];
    const b = edge.line[i];
    const length = distance(a, b);
    if (walked + length >= alongM || i === edge.line.length - 1) {
      const t = length ? Math.min(1, Math.max(0, (alongM - walked) / length)) : 0;
      const at = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
      return {
        edge, point: at, gap: best.offsetM,
        ends: [
          { node: edge.a, line: [at, ...edge.line.slice(0, i).reverse()], length: alongM },
          { node: edge.b, line: [at, ...edge.line.slice(i)], length: edge.length - alongM },
        ],
      };
    }
    walked += length;
  }
  return null;
}

function heap() {
  const items = [];
  return {
    get size() { return items.length; },
    push(cost, value) {
      let i = items.length;
      items.push([cost, value]);
      while (i) {
        const up = (i - 1) >> 1;
        if (items[up][0] <= cost) break;
        items[i] = items[up];
        i = up;
      }
      items[i] = [cost, value];
    },
    pop() {
      const top = items[0];
      const last = items.pop();
      if (items.length) {
        let i = 0;
        for (;;) {
          let child = i * 2 + 1;
          if (child >= items.length) break;
          if (child + 1 < items.length && items[child + 1][0] < items[child][0]) child += 1;
          if (items[child][0] >= last[0]) break;
          items[i] = items[child];
          i = child;
        }
        items[i] = last;
      }
      return top;
    },
  };
}

// Dijkstra sobre tramos recorridos en un sentido. El estado recuerda cuántas cuadras seguidas
// van y en qué paso del patrón se está, para poder pedir dobladas sin romper la red.
function search(graph, start, end, style) {
  const pattern = style.pattern;
  const states = new Map();
  const queue = heap();
  const goals = new Map(end.ends.map(side => [side.node, side]));
  const open = (key, cost, state) => {
    const known = states.get(key);
    if (known && known.cost <= cost) return;
    states.set(key, state);
    state.cost = cost;
    queue.push(cost, key);
  };
  for (const side of start.ends) {
    open('start' + side.node, side.length, { node: side.node, arc: null, run: 0, step: 0, parent: null, entry: side });
  }
  if (start.edge === end.edge) {
    const forward = start.ends[0].length <= end.ends[0].length;
    open('same', Math.abs(start.ends[0].length - end.ends[0].length), { same: forward, parent: null });
  }
  let best = null;
  while (queue.size) {
    const [cost, key] = queue.pop();
    const state = states.get(key);
    if (state.cost !== cost) continue;
    if (best && cost >= best.total) break;
    if (state.same !== undefined) {
      best = { total: cost, state };
      break;
    }
    const goal = goals.get(state.node);
    if (goal && state.arc?.edge !== end.edge && (!best || cost + goal.length < best.total)) best = { total: cost + goal.length, state, goal };
    for (const arc of graph.out[state.node]) {
      // Sin media vuelta, ni siquiera sobre el tramo del que se parte.
      if (arc.edge === (state.arc ? state.arc.edge : state.entry && start.edge)) continue;
      let next = cost + arc.edge.length * style.weight(arc);
      let run = 1;
      let step = state.step;
      if (state.arc) {
        const angle = Math.abs(turn(state.arc.end, arc.start));
        if (angle > 150) continue;
        const turned = angle > 40;
        if (pattern) {
          const wanted = pattern.blocks[step];
          if (turned) {
            next += Math.abs(wanted - state.run) * pattern.penalty;
            step = (step + 1) % pattern.blocks.length;
          } else {
            run = Math.min(state.run + 1, 12);
            if (state.run >= wanted) next += pattern.penalty;
          }
        } else if (turned) next += style.turnCost;
      }
      const id = pattern ? arc.index + ':' + run + ':' + step : arc.index;
      open(id, next, { node: arc.to, arc, run, step, parent: key });
    }
  }
  if (!best) return null;
  if (best.state.same !== undefined) {
    return { arcs: [], line: [start.point, end.point], edges: [{ edge: start.edge, length: best.total }] };
  }
  const arcs = [];
  let state = best.state;
  while (state.arc) {
    arcs.unshift(state.arc);
    state = states.get(state.parent);
  }
  // Si el patrón pasó dos veces por la misma esquina, el rulo se recorta.
  const trail = [state.node];
  const kept = [];
  for (const arc of arcs) {
    const seen = trail.indexOf(arc.to);
    if (seen >= 0) {
      trail.length = seen + 1;
      kept.length = seen;
    } else {
      trail.push(arc.to);
      kept.push(arc);
    }
  }
  const first = state.entry;
  const line = [...first.line];
  for (const arc of kept) line.push(...arc.line.slice(1));
  line.push(...[...best.goal.line].reverse().slice(1));
  return {
    arcs: kept, line,
    edges: [{ edge: start.edge, length: first.length }, ...kept.map(arc => ({ edge: arc.edge, length: arc.edge.length })),
      { edge: end.edge, length: best.goal.length }],
  };
}

function seeded(seed, id) {
  let x = (Math.imul(id + 1, 2654435761) ^ Math.imul(seed + 7, 1597334677)) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 2246822519) >>> 0;
  return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
}

// strength entre 0 y 1: cuanto más chico, más se parece al camino directo.
function styleFor(shape, { strength = 1, seed = 1, avoid = null, attract = null, ends = [] }) {
  const weights = [];
  const names = new Map();
  const weight = arc => {
    const edge = arc.edge;
    if (weights[edge.id] !== undefined) return weights[edge.id];
    let value = 1;
    if (shape === 'tranquilo' && edge.avenue) value += 1.1 * strength;
    if (shape === 'deriva') {
      if (!names.has(edge.name)) names.set(edge.name, names.size);
      let hash = 0;
      for (const char of edge.name) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0;
      value += strength * (1.1 * seeded(seed, hash) + .9 * seeded(seed + 1, edge.id));
    }
    if (shape === 'otro' && avoid) {
      const middle = edge.line[edge.line.length >> 1];
      const off = nearRoute(middle, avoid).offsetM;
      if (off < 260) value += 1.6 * strength * (1 - off / 320);
    }
    // Al salir y al llegar no se castiga ninguna calle: si no, aparecen vueltas para entrar por el otro lado.
    if (value > 1 && ends.some(p => distance(p, edge.line[edge.line.length >> 1]) < 230)) value = 1;
    if (attract?.length) {
      const middle = edge.line[edge.line.length >> 1];
      if (attract.some(p => Math.abs(p.lat - middle.lat) < .0013 && distance(p, middle) < 110)) value *= .62;
    }
    weights[edge.id] = value;
    return value;
  };
  const blocks = runs[shape];
  return {
    weight,
    pattern: blocks ? { blocks, penalty: (shape === 'zigzag' ? 55 : 75) * strength } : null,
    turnCost: shape === 'directo' ? 4 : shape === 'tranquilo' ? 12 : 0,
  };
}

// Medidas que permiten explicar en qué se diferencia un recorrido.
export function describe(path) {
  let turns = 0;
  for (let i = 1; i < path.arcs.length; i += 1) {
    if (Math.abs(turn(path.arcs[i - 1].end, path.arcs[i].start)) > 40) turns += 1;
  }
  const streets = [];
  const byName = new Map();
  let avenueM = 0;
  for (const { edge, length } of path.edges) {
    if (edge.avenue) avenueM += length;
    if (edge.name && length > 15) byName.set(edge.name, (byName.get(edge.name) || 0) + length);
    if (edge.name && length > 60 && streets.at(-1) !== edge.name) streets.push(edge.name);
  }
  return { turns, streets, streetCount: byName.size, avenueM };
}

export function sharedShare(a, b) {
  const lengths = new Map();
  for (const { edge, length } of b) lengths.set(edge.id, Math.max(length, lengths.get(edge.id) || 0));
  let shared = 0;
  let total = 0;
  for (const { edge, length } of a) {
    total += length;
    shared += Math.min(length, lengths.get(edge.id) || 0);
  }
  return total ? shared / total : 1;
}

function chain(graph, points, style) {
  const snapped = points.map(p => snap(graph, p));
  if (snapped.some(item => !item)) return null;
  const legs = [];
  for (let i = 1; i < snapped.length; i += 1) {
    const leg = search(graph, snapped[i - 1], snapped[i], typeof style === 'function' ? style(i - 1) : style);
    if (!leg) return null;
    legs.push(leg);
  }
  const line = [];
  for (const leg of legs) line.push(...leg.line.slice(line.length ? 1 : 0));
  const path = { arcs: legs.flatMap(leg => leg.arcs), edges: legs.flatMap(leg => leg.edges) };
  // El trecho desde el punto hasta la calle se declara aparte: no es una calle cartografiada.
  const gaps = [snapped[0].gap, snapped.at(-1).gap];
  const length = lineLength(line) + gaps[0] + gaps[1];
  return { ...path, line, distanceM: length, durationS: length / walkSpeed, gaps, ...describe(path) };
}

// points: partida, paradas elegidas en orden y destino. Devuelve null fuera de la red local.
export function walk(graph, points, { shape = 'directo', budget = '20', seed = 1, attract = null } = {}) {
  const direct = chain(graph, points, styleFor('directo', {}));
  if (!direct) return null;
  if (shape === 'directo' && !attract?.length) return { ...direct, shape, shared: 1, extraM: 0, extraS: 0, within: true, direct };
  const limit = (budgets.find(([id]) => id === budget)?.[2] ?? 20) * 60;
  const corridors = points.slice(1).map((_, i) => chain(graph, points.slice(i, i + 2), styleFor('directo', {}))?.line);
  let found = null;
  // Se empieza con el patrón marcado y se lo suaviza hasta entrar en el tiempo elegido.
  for (const strength of [1, .65, .4, .22, .1]) {
    const result = chain(graph, points, leg => styleFor(shape, { strength, seed, avoid: corridors[leg], attract, ends: points.slice(leg, leg + 2) }));
    if (!result) break;
    const extraS = result.durationS - direct.durationS;
    found = { ...result, shape, strength, shared: sharedShare(result.edges, direct.edges),
      extraM: result.distanceM - direct.distanceM, extraS, within: extraS <= limit + 30, direct };
    if (found.within) break;
  }
  return found;
}

// Dos caminos que comparten casi todo no son dos propuestas.
export const sameWalk = (a, b) => sharedShare(a.edges, b.edges) > .85 && sharedShare(b.edges, a.edges) > .85;

// Deriva: prueba semillas hasta hallar una variante distinta de las ya mostradas.
export function drift(graph, points, { budget = '20', seed = 1, previous = [], attract = null } = {}) {
  let fallback = null;
  for (let tries = 0; tries < 7; tries += 1) {
    const result = walk(graph, points, { shape: 'deriva', budget, seed: seed + tries, attract });
    if (!result) return null;
    result.seed = seed + tries;
    if (result.within && result.shared < .8 && !previous.some(other => sameWalk(result, other))) return result;
    if (result.within && !fallback) fallback = result;
  }
  return fallback;
}
