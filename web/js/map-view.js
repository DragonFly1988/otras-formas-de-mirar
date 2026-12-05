import { distance, nearRoute, point } from './geometry.js';
import { gpsLocation } from './location-tracking.js';
import { browserStore, createLastPosition } from './storage.js';
import { routeFromOSRM } from './routing.js';
import { availability } from './recommendations.js';
import { distanceLabel, kindLabels, matchesKind, observationTime, placeKind, svgIcon, usefulSummary } from './places.js';
import { loadGraph, walk as planWalk, drift, sameWalk, lineLength, shapes, walkSpeed } from './streets.js';
import { addStop as pushStop, advance, findUtils, hoursLine, keepWalk, loadUtils, markStop, mapsStops, moveStop,
  pendingStops, readStops, removeStop as dropStop, savedWalk, sequence, utilKinds } from './walk.js';
import { deviationPanel, formsPanel, minutes as walkMinutes, needsPanel, sequenceRows, stopsPanel, themes } from './walk-panels.js';

const plaza = {
  id: 'place.plaza-primero-de-mayo',
  title: 'Plaza Primero de Mayo',
  coordinates: [-58.3981153, -34.6115121],
};
const garden = {
  id: 'place.jardin-botanico',
  title: 'Jardín Botánico',
  address: 'Av. Santa Fe 3951',
};
const namespace = 'ofdm:' + new URL('../', import.meta.url).pathname;
const walkingFile = new URL('../data/walking.json', import.meta.url);
const streetTiles = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const walkingRouter = 'https://routing.openstreetmap.de/routed-foot/route/v1/driving/';
const walkingRequestInterval = 1_100;
const routeSessions = new WeakMap();
// Parte del reloj para que un recorrido recuperado tras recargar no repita identificador.
let liveSequence = Date.now() % 1e9;
// La temática ordena además los recorridos guardados que pasan por algo afín.
const themeProfiles = { arquitectura: 'arquitectura', arte: 'arquitectura', libros: 'libros', gastronomia: 'gastronomia', fotografia: 'fotografia', curiosidades: 'insolito' };
const graphFile = new URL('../data/calles.json', import.meta.url);
const utilsFile = new URL('../data/utiles.json', import.meta.url);
const layers = new Map();
function layer(file, read) {
  if (!layers.has(file.href)) {
    layers.set(file.href, fetch(file, { credentials: 'omit' }).then(response => {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.json();
    }).then(read).catch(error => {
      layers.delete(file.href);
      throw error;
    }));
  }
  return layers.get(file.href);
}
const utilBadges = { super: 'S', kiosco: 'K', almacen: 'Al', panaderia: 'P', farmacia: 'F', bano: 'WC', agua: 'Ag', plaza: 'Pz' };
const shortDate = value => value.split('-').reverse().map(Number).join('/');
const signed = (value, units) => (value < 0 ? '−' : '+') + units(Math.abs(value));
const featuredStops = {
  explorar: ['place.museo-xul-solar', 'place.reale-gourmet'],
  arquitectura: ['place.museo-xul-solar'],
  gastronomia: ['place.reale-gourmet'],
  fotografia: ['place.museo-xul-solar'],
  insolito: ['place.museo-xul-solar'],
};
const formatKm = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const formatM = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const km = metres => formatKm.format(metres / 1000) + ' km';
const m = metres => formatM.format(metres) + ' m';
const mins = seconds => Math.round(seconds / 60) + ' min';
const toLeaflet = ({ lat, lng }) => [lat, lng];
const collator = new Intl.Collator('es-AR');
const normalize = value => String(value || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function mapCoordinates(item, access) {
  const coordinates = access && item?.id === access.id ? access.coordinates : item?.coordinates;
  if (!Array.isArray(coordinates) || !coordinates.every(Number.isFinite)) return null;
  try {
    const [lng, lat] = coordinates;
    return point(lat, lng);
  } catch {
    return null;
  }
}

function cityAddress(address) {
  return /buenos aires|caba/i.test(address) ? address : address + ', Buenos Aires';
}

function navTarget(place, access) {
  if (!place) return '';
  if (place.id === garden.id) return cityAddress(access?.address || garden.address);
  const coordinate = mapCoordinates(place);
  return coordinate ? coordinate.lat + ',' + coordinate.lng : cityAddress(place.address || place.title);
}

export function walkingDirections(origin, destination, stops, access) {
  const url = new URL('https://www.google.com/maps/dir/');
  url.searchParams.set('api', '1');
  url.searchParams.set('travelmode', 'walking');
  if (origin) url.searchParams.set('origin', origin.lat + ',' + origin.lng);
  url.searchParams.set('destination', navTarget(destination, access));
  if (stops.length) url.searchParams.set('waypoints', stops.map(stop => navTarget(stop)).join('|'));
  return url.href;
}

export function activeRouteOptions(routes, from, to, profile, random = Math.random) {
  const matches = routes.filter(route => route.origin_id === from && route.destination_id === to);
  const direct = matches.find(route => !route.stop_ids.length);
  if (!direct) return [];
  const alternatives = matches.filter(route => route.stop_ids.length).sort((a, b) => a.distance_m - b.distance_m);
  if (profile === 'azar' && alternatives.length) {
    const picked = alternatives[Math.floor(random() * alternatives.length)];
    return [picked, direct, ...alternatives.filter(route => route !== picked)];
  }
  const stops = featuredStops[profile] || [];
  const relevant = alternatives.filter(route => route.stop_ids.some(id => stops.includes(id)));
  return relevant.length
    ? [...relevant, direct, ...alternatives.filter(route => !relevant.includes(route))]
    : [direct, ...alternatives];
}

export function routeContext(route, options, destinationId) {
  const geometry = route.live
    ? route.geometry : route.geometry.coordinates.map(([lng, lat]) => point(lat, lng));
  const direct = options.find(option => !option.stop_ids.length);
  const detours = {};
  if (!route.live && direct) {
    for (const option of options) {
      if (option.stop_ids.length !== 1) continue;
      detours[option.stop_ids[0]] = {
        distanceM: option.distance_m - direct.distance_m,
        durationS: option.duration_seconds - direct.duration_seconds,
        provider: 'Valhalla',
        basis: 'direct',
        origin: direct.geometry.coordinates.length ? point(direct.geometry.coordinates[0][1], direct.geometry.coordinates[0][0]) : null,
      };
    }
  }
  return {
    id: route.id, destinationId, originId: route.origin_id ?? null, geometry,
    distanceM: route.distance_m, durationS: route.duration_seconds,
    stops: route.stop_ids, detours,
  };
}

async function fetchWalkingOptions(points, variants, fetcher = fetch) {
  const coordinates = points.map(({ lat, lng }) => {
    const coordinate = point(lat, lng);
    return coordinate.lng + ',' + coordinate.lat;
  }).join(';');
  const url = walkingRouter + coordinates + '?overview=full&geometries=geojson&alternatives=' + variants;
  const response = await fetcher(url, {
    credentials: 'omit', signal: AbortSignal.timeout(7000), referrerPolicy: 'strict-origin-when-cross-origin',
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const data = await response.json();
  const choices = (data.routes || []).slice(0, 3).flatMap(route => {
    try {
      return [routeFromOSRM({ code: data.code, routes: [route] })];
    } catch {
      return [];
    }
  });
  if (!choices.length) throw new Error('El servicio no devolvió un recorrido válido.');
  return choices;
}

export function fetchWalkingChoices(origin, destination, fetcher = fetch) {
  return fetchWalkingOptions([origin, destination], 2, fetcher);
}

export async function fetchWalkingDetour(origin, destination, stop, fetcher = fetch,
    pause = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  const started = performance.now();
  const [direct] = await fetchWalkingOptions([origin, destination], false, fetcher);
  await pause(Math.max(0, walkingRequestInterval - (performance.now() - started)));
  const [via] = await fetchWalkingOptions([origin, stop, destination], false, fetcher);
  return {
    distanceM: via.distanceM - direct.distanceM, durationS: via.durationS - direct.durationS,
    basis: 'direct', provider: 'FOSSGIS', origin: point(origin.lat, origin.lng),
  };
}

function element(tag, label, className) {
  const node = document.createElement(tag);
  if (label) node.textContent = label;
  if (className) node.className = className;
  return node;
}

function action(label, listener, className) {
  const button = element('button', label, className);
  button.type = 'button';
  button.addEventListener('click', listener);
  return button;
}

function link(label, href, className) {
  const a = element('a', label, className);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function selectField(label, options, selected, listener) {
  const field = element('label', label);
  const select = element('select');
  for (const [value, title] of options) {
    const option = element('option', title);
    option.value = value;
    select.append(option);
  }
  select.value = selected;
  select.addEventListener('change', () => listener(select.value));
  field.append(select);
  return { field, select };
}

function locationAge(at) {
  if (!Number.isFinite(at)) return '';
  const elapsed = Math.max(0, Math.floor((Date.now() - at) / 60_000));
  if (elapsed < 1) return 'hace menos de 1 min';
  if (elapsed < 60) return 'hace ' + elapsed + ' min';
  const hours = Math.floor(elapsed / 60);
  return 'hace ' + hours + ' h' + (elapsed % 60 ? ' ' + (elapsed % 60) + ' min' : '');
}

const streetsKey = namespace + ':streets:v1';
const mapMemory = new WeakMap();

const filters = [
  ['all', 'Todo'], ['helado', 'Helado'], ['libros', 'Libros'], ['gastronomia', 'Comida'], ['arte', 'Arte'],
  ['arquitectura', 'Arquitectura'], ['curiosidades', 'Curiosidades'], ['eventos', 'Agenda'], ['naturaleza', 'Naturaleza'],
];

function readStreetPreference() {
  try {
    const value = localStorage.getItem(streetsKey);
    return value === 'on' || value === 'off' ? value : null;
  } catch {
    return null;
  }
}

function writeStreetPreference(value) {
  try { localStorage.setItem(streetsKey, value); } catch { /* La elección vale para esta visita. */ }
}

function pinBadge(kind, label) {
  const badge = element('span', '', `map-pin pin-${kind}`);
  badge.setAttribute('aria-hidden', 'true');
  if (label) badge.textContent = label;
  else badge.append(svgIcon(kind === 'discovery' ? 'curiosidades' : kind, 'glyph'));
  return badge;
}

function iconButton(icon, label, listener, className) {
  const button = action('', listener, className);
  button.append(svgIcon(icon), element('span', label));
  return button;
}

export function createMapView({ data, walking: initialWalking, state, save, open, record, notify,
    tracking, context: getContext, onContextChange = () => {} }) {
  const places = new Map([plaza, garden, ...(data.places || []), ...(data.events || [])].map(entry => [entry.id, entry]));
  const publicPoints = [...places.values()].sort((a, b) => collator.compare(a.title, b.title));
  const aliases = new Map(publicPoints.flatMap(item => (item.alias_ids || []).map(alias => [alias, item])));
  const placeFor = id => places.get(id) || aliases.get(id);
  const assets = new Map((data.assets || []).map(asset => [asset.id, asset]));
  const photoFor = place => (place.asset_ids || []).map(id => assets.get(id)).find(Boolean)
    ?? (data.assets || []).find(asset => asset.related_ids?.includes(place.id));
  const searchIndex = publicPoints.filter(place => place.id !== plaza.id).map(place => ({
    place,
    title: normalize(place.title),
    words: normalize([place.title, place.address, place.neighborhood, place.venue, ...(place.categories || [])].join(' ')),
  }));
  const last = createLastPosition(browserStore, namespace);
  // Contexto que se conserva al ir a una ficha y volver: vista, punto elegido y parada agregada.
  const memory = mapMemory.get(state) ?? { selected: null, view: null, viewKey: '', moreNearby: false, need: '', adjust: false, replan: false, drifts: [] };
  mapMemory.set(state, memory);
  let walking = initialWalking;
  let walkingPromise;
  let activeMap;
  let unsubscribeTracking;
  let stopNetworkUpdates;
  let rememberView;
  let category = filters.some(([id]) => id === state.mapCategory) ? state.mapCategory : 'all';
  let theme = themes.some(([id]) => id === state.walkTheme) ? state.walkTheme : '';
  let budget = state.walkBudget ?? '20';
  let graph = null;
  let utils = null;
  let selectedRouteId = state.activeRoute?.id ?? state.walkingRoute;
  const rememberedRoutes = routeSessions.get(state);
  const compatibleSession = rememberedRoutes?.destinationId === (state.destination ?? garden.id);
  if (rememberedRoutes && !compatibleSession) routeSessions.delete(state);
  let liveRoutes = compatibleSession ? rememberedRoutes.routes : [];
  let measuredDetours = compatibleSession ? rememberedRoutes.detours : Object.create(null);
  if (compatibleSession && rememberedRoutes.selected) selectedRouteId = rememberedRoutes.selected;
  // El recorrido elegido sobrevive a cerrar la aplicación durante el paseo.
  const kept = savedWalk(state, state.destination ?? garden.id);
  if (kept && !liveRoutes.some(route => route.id === kept.route.id)) {
    liveRoutes = [...liveRoutes, kept.route];
    selectedRouteId = kept.route.id;
  }
  const registerUtil = item => {
    if (!places.has(item.id)) places.set(item.id, { ...item, coordinates: [item.lng, item.lat], categories: [], util: item.kind ?? 'lugar' });
    return places.get(item.id);
  };
  for (const extra of [state.destinationExtra, ...readStops(state)]) {
    if (extra && !placeFor(extra.id)) registerUtil(extra);
  }
  let generation = 0;
  let locationRequest = 0;
  let routingRequest = 0;
  let lastNetworkRequest = -Infinity;
  let routing = false;

  function savedPosition() {
    try {
      return last.read();
    } catch {
      return null;
    }
  }

  function destroy() {
    rememberView?.();
    rememberView = null;
    generation += 1;
    locationRequest += 1;
    routingRequest += 1;
    routing = false;
    unsubscribeTracking?.();
    unsubscribeTracking = null;
    stopNetworkUpdates?.();
    stopNetworkUpdates = null;
    activeMap?.remove();
    activeMap = null;
  }

  function render(container, shortcut) {
    destroy();
    const current = generation;
    const activeOrigin = () => state.location || { ...mapCoordinates(plaza), label: plaza.title, kind: 'public', id: plaza.id };
    const activeDestination = () => placeFor(state.destination) || places.get(garden.id);
    const isCurrent = () => current === generation;
    const contextNow = () => getContext?.();
    let drawPins;
    let picking = false;
    let centerOnNextFix = false;

    const title = element('h1', 'Mapa', 'sr-only');

    /* ---------- Escenario cartográfico ---------- */
    const stage = element('section', '', 'map-stage');
    stage.setAttribute('aria-label', 'Explorar en el mapa');
    const mapElement = element('div', '', 'ofdm-map-canvas');
    mapElement.setAttribute('role', 'region');
    mapElement.setAttribute('aria-label', 'Mapa de recorridos y puntos');

    const search = element('input', '', 'map-search-input');
    search.type = 'search';
    search.placeholder = '¿A dónde vamos?';
    search.autocomplete = 'off';
    search.setAttribute('aria-label', 'Buscar destino');
    const results = element('ul', '', 'map-search-results');
    results.hidden = true;
    results.setAttribute('aria-label', 'Resultados de la búsqueda');
    const chips = element('div', '', 'map-chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Mostrar en el mapa');
    const chipButtons = filters.map(([id, label]) => {
      const chip = iconButton(id, label, () => {
        category = id;
        state.mapCategory = id;
        save();
        closePreview();
        update({ keepView: true });
      }, 'map-chip');
      chip.dataset.kind = id;
      return chip;
    });
    chips.append(...chipButtons);
    const top = element('div', '', 'map-top');
    top.append(search, results, chips);

    const follow = iconButton('follow', '', toggleFollow, 'map-tool map-follow');
    const recenter = iconButton('route', '', () => fitAll(), 'map-tool');
    recenter.setAttribute('aria-label', 'Ver todo el recorrido');
    recenter.title = 'Ver todo el recorrido';
    const streets = iconButton('layers', '', () => {
      writeStreetPreference(streetPreference === 'on' ? 'off' : 'on');
      streetPreference = streetPreference === 'on' ? 'off' : 'on';
      applyStreets();
    }, 'map-tool');
    streets.setAttribute('aria-label', 'Calles reales');
    streets.title = 'Calles reales';
    const tools = element('div', '', 'map-tools');
    tools.append(follow, recenter, streets);

    const banner = element('div', '', 'map-banner');
    banner.setAttribute('role', 'status');
    const preview = element('aside', '', 'map-preview');
    preview.hidden = true;
    preview.setAttribute('aria-label', 'Vista previa del punto');
    const attribution = element('div', '', 'map-attribution');
    attribution.append(link('© OpenStreetMap', 'https://www.openstreetmap.org/copyright'));
    stage.append(mapElement, top, tools, banner, preview, attribution);

    /* ---------- Hoja de recorrido ---------- */
    const sheet = element('section', '', 'map-sheet');
    sheet.setAttribute('aria-label', 'Recorrido');
    const trip = element('div', '', 'map-trip');
    const tripOrigin = action('', () => focusSection(originHeading), 'map-trip-point');
    const tripEnd = action('', () => focusSection(destinationHeading), 'map-trip-point');
    trip.append(tripOrigin, tripEnd);
    const routeList = element('div', '', 'ofdm-route-options');
    routeList.setAttribute('role', 'group');
    routeList.setAttribute('aria-label', 'Alternativas a pie');
    const routeEmpty = element('p', '', 'muted map-route-empty');
    const routeStatus = element('p', '', 'muted map-route-status');
    routeStatus.setAttribute('role', 'status');
    const maps = link('Abrir Google Maps', '', 'button primary');
    const online = action('Consultar ruta a pie en línea', getLiveRoute, 'button');
    const tripActions = element('div', '', 'actions map-trip-actions');
    tripActions.append(maps, online);
    const onlineHint = element('p', '', 'muted ofdm-map-hint');
    const glance = element('a', 'Una mirada para el camino', 'inline-action map-glance');
    glance.href = '#juegos/mazo/caminando';
    const away = element('div', '', 'walk-slot');
    const forms = element('div', '', 'walk-slot');
    const stopsBox = element('div', '', 'walk-slot');
    const needsBox = element('div', '', 'walk-slot');
    const end = action('Borrar paradas y recorrido guardado', endWalk, 'inline-button walk-end');
    sheet.append(trip, away, routeEmpty, routeList, routeStatus, tripActions, onlineHint, forms, stopsBox, needsBox, glance, end);

    /* ---------- Cerca del recorrido ---------- */
    const nearby = element('section', '', 'section map-nearby');
    const listTitle = element('h2', 'Puntos en el entorno');
    const listExplanation = element('p', '', 'muted ofdm-map-hint');
    const pointsList = element('ul', '', 'ofdm-point-list');
    const passedBox = element('details', '', 'walk-passed');
    const passedList = element('ul', '', 'ofdm-point-list');
    const passedTitle = element('summary', '');
    passedBox.append(passedTitle, passedList);
    const moreNearby = action('', () => {
      memory.moreNearby = !memory.moreNearby;
      update({ keepView: true });
    }, 'chip');
    nearby.append(listTitle, listExplanation, pointsList, moreNearby, passedBox);

    /* ---------- Destino ---------- */
    const destinationPanel = element('section', '', 'panel section ofdm-map-destination');
    const destinationHeading = element('h2', 'Destino');
    destinationHeading.tabIndex = -1;
    const selector = selectField(
      'Elegí un destino',
      publicPoints.filter(place => place.id !== plaza.id).map(place => [place.id, place.title + (place.neighborhood ? ' · ' + place.neighborhood : '')]),
      activeDestination().id,
      id => chooseDestination(id),
    );
    const destinationSummary = element('p', '', 'muted');
    const destinationActions = element('div', '', 'actions');
    const details = action('Ver ficha', () => open(activeDestination().id), 'button');
    const saveDestination = action('', () => { toggleFavorite(activeDestination()); update({ keepView: true }); }, 'button');
    destinationActions.append(details, saveDestination);
    const transfer = element('p', 'Google Maps recibe la ubicación de partida, el destino y las paradas seleccionadas.', 'muted ofdm-map-hint');
    destinationPanel.append(destinationHeading, selector.field, destinationSummary, destinationActions, transfer);

    /* ---------- Punto de partida ---------- */
    const originPanel = element('section', '', 'panel section');
    const originHeading = element('h2', 'Punto de partida');
    originHeading.tabIndex = -1;
    const originSummary = element('p', '', 'ofdm-map-location');
    const originError = element('p', '', 'muted');
    originError.setAttribute('role', 'status');
    const originActions = element('div', '', 'actions');
    const pickButton = action('Elegir en el mapa', () => setPicking(true), 'button');
    const reset = action('Usar Plaza Primero de Mayo', () => setOrigin(null), 'button');
    const recover = action('Recuperar última ubicación', () => {
      const saved = savedPosition();
      if (!saved) {
        updateLocation();
        return;
      }
      setOrigin({ ...saved, kind: 'saved', label: 'Última ubicación aproximada' });
    }, 'button');
    const forget = action('Borrar última ubicación', () => {
      try {
        last.clear();
        remember.checked = false;
        tracking?.setRemember(false);
        if (state.location?.kind === 'saved') setOrigin(null);
        else updateLocation();
        originError.textContent = 'Borraste la última ubicación guardada.';
      } catch {
        originError.textContent = 'El navegador impidió borrar la ubicación guardada.';
      }
    }, 'button');
    originActions.append(pickButton, reset, recover, forget);
    const rememberLabel = element('label', '', 'ofdm-map-check');
    const remember = element('input');
    remember.type = 'checkbox';
    rememberLabel.append(remember, ' Recordar la última posición aproximada por 24 h');
    remember.checked = tracking?.snapshot().remember ?? false;
    remember.addEventListener('change', () => tracking?.setRemember(remember.checked));
    const manual = element('details', '', 'ofdm-map-manual');
    manual.append(element('summary', 'Elegir ubicación manual'));
    const publicOrigin = selectField(
      'Punto público',
      [['', 'Elegí un punto'], ...publicPoints.filter(place => !place.date && mapCoordinates(place, walking?.access)).map(place => [place.id, place.title])],
      state.location?.id || '',
      id => {
        const place = places.get(id);
        if (!place) return;
        setOrigin({ ...mapCoordinates(place, walking?.access), id, label: place.title, kind: 'public' });
      },
    );
    manual.append(publicOrigin.field);
    const coordinates = element('form', '', 'ofdm-map-form');
    const fields = element('div', '', 'ofdm-map-coordinates');
    function coordinateField(label, sample) {
      const field = element('label', label);
      const input = element('input');
      input.inputMode = 'decimal';
      input.placeholder = sample;
      input.required = true;
      field.append(input);
      fields.append(field);
      return input;
    }
    const lat = coordinateField('Latitud', '−34,61151');
    const lng = coordinateField('Longitud', '−58,39812');
    const apply = element('button', 'Aplicar coordenadas', 'button');
    apply.type = 'submit';
    coordinates.append(fields, apply);
    coordinates.addEventListener('submit', event => {
      event.preventDefault();
      try {
        const decimal = value => value.replace(',', '.').replace('−', '-');
        setOrigin({ ...point(decimal(lat.value), decimal(lng.value)), label: 'Coordenadas manuales', kind: 'manual' });
      } catch {
        originError.textContent = 'Revisá las coordenadas. La latitud va de −90 a 90 y la longitud de −180 a 180.';
      }
    });
    manual.append(coordinates);
    originPanel.append(originHeading, originSummary, originActions, rememberLabel, originError, manual);

    /* ---------- Opciones de recorrido ---------- */
    const routePanel = element('details', '', 'section details ofdm-route-panel');
    const routeBody = element('div', '', 'details-body');
    const routeExplanation = element('p', '', 'muted');
    const detourPanel = element('div', '', 'ofdm-map-detour');
    const detourSelector = selectField('Punto para la parada', [], '', () => {
      detourStatus.textContent = '';
      compare.disabled = routing || !detourSelector.select.value;
    });
    const compare = action('Comparar este desvío en línea', getDetour, 'button');
    const detourStatus = element('p', '', 'muted');
    detourStatus.setAttribute('role', 'status');
    detourPanel.append(element('h3', '¿Cuánto suma pasar por un punto?'), detourSelector.field, compare, detourStatus,
      element('p', 'FOSSGIS recibe el origen, el destino y el punto elegido. La comparación usa la ruta directa a pie y el camino pasando por el punto.', 'muted ofdm-map-hint'));
    routeBody.append(routeExplanation, detourPanel);
    routePanel.append(element('summary', 'Opciones de recorrido'), routeBody);

    const legend = element('details', '', 'map-legend');
    const symbols = element('ul');
    const references = [['origin', 'Partida', 'A'], ['destination', 'Destino', 'B'], ['gps', 'Estás acá'],
      ['discovery', 'Cerca del recorrido'], ['stop', 'Parada'], ['util', 'Punto útil', 'S'],
      ...Object.entries(kindLabels).filter(([kind]) => kind !== 'all')];
    for (const [kind, label, letter] of references) {
      const item = element('li');
      item.append(pinBadge(kind, letter), label);
      symbols.append(item);
    }
    legend.append(element('summary', 'Referencias del mapa'), symbols);
    const caption = element('div', '', 'ofdm-map-caption muted');
    const mapMode = element('span', 'Mapa esquemático · Norte arriba');
    const credit = element('span', '', 'ofdm-map-credit');
    credit.append(link('© OpenStreetMap contributors · ODbL', 'https://www.openstreetmap.org/copyright'),
      link('Avisar de un error en el mapa', 'https://www.openstreetmap.org/fixthemap'));
    caption.append(mapMode, credit);

    container.replaceChildren(title, stage, sheet, nearby, destinationPanel, originPanel, routePanel, legend, caption);

    /* ---------- Leaflet ---------- */
    const leaflet = globalThis.L;
    let routeLayer;
    let anchorLayer;
    let pinLayer;
    let fitted = [];
    let fitFallback;
    if (leaflet) {
      activeMap = leaflet.map(mapElement, { scrollWheelZoom: false, zoomAnimation: false, tapHold: false, attributionControl: false, zoomControl: false, zoomSnap: .5 });
      // En pantallas bajas no entran los controles y el zoom: queda el gesto de pellizco.
      if (matchMedia('(min-height: 701px)').matches) {
        leaflet.control.zoom({ position: 'bottomright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(activeMap);
      }
      leaflet.control.scale({ imperial: false, maxWidth: 70, position: 'bottomleft' }).addTo(activeMap);
      routeLayer = leaflet.layerGroup().addTo(activeMap);
      pinLayer = leaflet.layerGroup().addTo(activeMap);
      anchorLayer = leaflet.layerGroup().addTo(activeMap);
      activeMap.on('moveend', () => drawPins?.());
      activeMap.on('click', event => {
        results.hidden = true;
        if (picking) {
          setPicking(false);
          setOrigin({ ...point(event.latlng.lat, event.latlng.lng), label: 'Punto elegido en el mapa', kind: 'manual' });
        } else if (!preview.hidden) closePreview();
      });
      rememberView = () => {
        if (!activeMap) return;
        const center = activeMap.getCenter();
        memory.view = { center: [center.lat, center.lng], zoom: activeMap.getZoom() };
        memory.viewKey = contextKey();
      };
    } else {
      mapElement.hidden = true;
      tools.hidden = true;
      pickButton.hidden = true;
    }

    const contextKey = () => [activeOrigin().kind, activeOrigin().id ?? activeOrigin().label, activeDestination().id, selectedRouteId ?? ''].join('|');
    const moment = () => {
      const local = contextNow()?.local;
      if (!local) return {};
      return { day: new Date(local.date + 'T12:00:00Z').getUTCDay(), minute: local.hour * 60 + local.minute };
    };

    /* ---------- Calles reales ---------- */
    let streetPreference = readStreetPreference();
    let tileLayer;
    function applyStreets() {
      const wanted = streetPreference === 'on' && navigator.onLine && Boolean(activeMap);
      if (wanted && !tileLayer) {
        const base = leaflet.tileLayer(streetTiles, { maxZoom: 19, keepBuffer: 1 });
        base.on('tileerror', () => {
          if (base !== tileLayer || !isCurrent()) return;
          mapMode.textContent = 'Algunas calles no están disponibles en línea.';
        });
        tileLayer = base.addTo(activeMap);
      } else if (!wanted && tileLayer) {
        tileLayer.remove();
        tileLayer = null;
      }
      streets.disabled = !navigator.onLine;
      streets.setAttribute('aria-pressed', String(Boolean(tileLayer)));
      stage.classList.toggle('with-streets', Boolean(tileLayer));
      mapMode.textContent = tileLayer ? 'Calles de OpenStreetMap · Norte arriba'
        : navigator.onLine ? 'Mapa esquemático · Norte arriba' : 'Sin conexión · mapa esquemático · Norte arriba';
      drawBanner();
    }

    function chooseStreets(value) {
      streetPreference = value;
      writeStreetPreference(value);
      applyStreets();
      fitAll();
    }

    /* ---------- Avisos sobre el mapa ---------- */
    function drawBanner() {
      const status = tracking?.snapshot();
      const parts = [];
      if (picking) {
        parts.push(element('p', 'Tocá el mapa para marcar desde dónde salen.'), action('Cancelar', () => setPicking(false), 'chip'));
      } else if (status?.error) {
        parts.push(element('p', status.error), action('Elegir en el mapa', () => setPicking(true), 'chip'));
      } else if (status?.waiting) {
        parts.push(element('p', 'Buscando tu ubicación…'));
      } else if (status?.paused) {
        parts.push(element('p', 'Seguimiento en pausa.'));
      } else if (!navigator.onLine) {
        parts.push(element('p', 'Sin conexión · mapa esquemático.'));
      } else if (streetPreference === null && activeMap) {
        parts.push(element('p', '¿Mostrar las calles? OpenStreetMap recibe la zona que mirás.'),
          action('Mostrar calles', () => chooseStreets('on'), 'chip map-banner-accept'),
          action('Ahora no', () => chooseStreets('off'), 'chip'));
      }
      const signature = parts.map(node => node.textContent).join('|');
      if (banner.dataset.signature === signature) return;
      banner.dataset.signature = signature;
      banner.replaceChildren(...parts);
      banner.hidden = !parts.length;
      drawPins?.();
    }

    function setPicking(value) {
      picking = value;
      stage.classList.toggle('picking', picking);
      if (picking) {
        closePreview();
        results.hidden = true;
        stage.scrollIntoView({ block: 'start' });
      }
      drawBanner();
    }

    function toggleFollow() {
      if (!tracking) return;
      if (tracking.snapshot().enabled) tracking.stop();
      else {
        locationRequest += 1;
        originError.textContent = '';
        setPicking(false);
        centerOnNextFix = true;
        tracking.start({ remember: remember.checked });
      }
    }

    function focusSection(heading) {
      heading.focus({ preventScroll: true });
      heading.parentElement.scrollIntoView({ block: 'start' });
    }

    /* ---------- Búsqueda ---------- */
    function drawResults() {
      const terms = normalize(search.value).match(/[\p{L}\p{N}]+/gu) ?? [];
      const matches = terms.length
        ? searchIndex.filter(entry => terms.every(term => entry.words.includes(term)))
          .sort((a, b) => Number(!a.title.includes(terms[0])) - Number(!b.title.includes(terms[0])))
          .slice(0, 8).map(entry => entry.place)
        : [garden.id, 'place.cadore', 'place.reale-gourmet', 'place.museo-xul-solar', 'place.el-arbol-parque-thays']
          .map(placeFor).filter(Boolean);
      results.replaceChildren(...matches.map(place => {
        const row = element('li');
        const button = action('', () => {
          results.hidden = true;
          search.value = '';
          selectPlace(place.id, { pan: true, focus: true });
        });
        const words = element('span', '', 'map-result-text');
        words.append(element('strong', place.title), element('span', [kindLabels[placeKind(place)], place.neighborhood || place.address].filter(Boolean).join(' · ')));
        button.append(pinBadge(placeKind(place)), words);
        row.append(button);
        return row;
      }));
      if (!matches.length) results.append(element('li', 'No encontré ese lugar. Probá con otro nombre o barrio.', 'muted map-result-empty'));
      results.hidden = false;
    }
    search.addEventListener('input', drawResults);
    search.addEventListener('focus', drawResults);
    top.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        results.hidden = true;
        search.blur();
      } else if (event.key === 'Enter' && event.target === search) {
        event.preventDefault();
        results.querySelector('button')?.click();
      }
    });
    top.addEventListener('focusout', event => {
      if (event.relatedTarget && !top.contains(event.relatedTarget)) results.hidden = true;
    });

    /* ---------- Acciones sobre un punto ---------- */
    const isFavorite = place => (state.favorites || []).includes(place.id);
    function toggleFavorite(place) {
      const saved = isFavorite(place);
      state.favorites = saved ? state.favorites.filter(id => id !== place.id) : [...(state.favorites || []), place.id];
      if (!saved) record('guardar', place.id);
      save();
      notify(saved ? 'Quitado de tu cuaderno.' : 'Guardado en este dispositivo.');
    }

    function chooseDestination(id) {
      const place = placeFor(id);
      state.destination = place?.id ?? id;
      if (place?.util) state.destinationExtra = { id: place.id, title: place.title, lat: place.lat, lng: place.lng };
      else delete state.destinationExtra;
      selector.select.value = state.destination;
      dropStop(state, state.destination);
      resetRoutes();
      save();
      record('cambiar-destino', state.destination);
      update();
      onContextChange('destination');
      notify('Destino: ' + activeDestination().title);
    }

    function selectPlace(id, { pan = false, focus = false } = {}) {
      const place = placeFor(id);
      if (!place) return;
      memory.selected = place.id;
      setPicking(false);
      results.hidden = true;
      const coords = mapCoordinates(place, walking?.access);
      if (pan) stage.scrollIntoView({ block: 'start' });
      if (pan && coords && activeMap) {
        activeMap.setView(toLeaflet(coords), Math.max(activeMap.getZoom(), 16), { animate: false });
        activeMap.panBy([0, activeMap.getSize().y * .22], { animate: false });
      }
      drawPreview();
      drawPins?.();
      markSelected();
      if (focus) preview.querySelector('h2')?.focus({ preventScroll: true });
    }

    function closePreview() {
      if (!memory.selected && preview.hidden) return;
      memory.selected = null;
      preview.hidden = true;
      preview.replaceChildren();
      stage.classList.remove('previewing');
      drawPins?.();
      markSelected();
    }

    function detourTo(coords) {
      const destination = mapCoordinates(activeDestination(), walking?.access);
      if (!graph || !destination || !coords) return null;
      const base = planWalk(graph, [activeOrigin(), destination]);
      const via = base && planWalk(graph, [activeOrigin(), coords, destination]);
      return via ? { distanceM: via.distanceM - base.distanceM, durationS: via.durationS - base.durationS } : null;
    }

    function relationLines(place, coords) {
      const lines = [];
      const origin = activeOrigin();
      if (coords) lines.push(distanceLabel(distance(origin, coords)) + ' en línea recta desde la partida');
      const route = state.activeRoute;
      const isDestination = place.id === activeDestination().id;
      if (coords && route?.geometry?.length > 1 && !isDestination) {
        const hit = nearRoute(coords, route.geometry);
        if (hit && hit.offsetM <= 600) {
          const ahead = hit.alongM - (route.progress?.alongM ?? 0);
          lines.push('A ' + m(hit.offsetM) + ' del trazado elegido, medido en línea recta');
          lines.push(ahead < -40 ? 'Ya pasaron su altura en el recorrido' : 'Sobre el recorrido faltan ' + distanceLabel(Math.max(0, ahead)) + ' hasta su altura');
        }
      }
      const measured = route?.detours?.[place.id];
      const local = measured?.distanceM != null || isDestination ? null : detourTo(coords);
      if (measured?.distanceM != null) {
        lines.push('Desvío a pie calculado: ' + signed(measured.distanceM, m) + ' · ' + signed(measured.durationS, mins));
      } else if (local) {
        lines.push('Pasar por acá, por calles: ' + signed(local.distanceM, m) + ' · ' + signed(local.durationS, mins) + ' frente al camino directo (calculado en el teléfono)');
      }
      return lines;
    }

    function drawPreview() {
      const place = memory.selected && placeFor(memory.selected);
      if (!place) {
        preview.hidden = true;
        stage.classList.remove('previewing');
        return;
      }
      const coords = mapCoordinates(place, walking?.access);
      const util = place.util;
      const kind = placeKind(place);
      const isDestination = place.id === activeDestination().id;
      const heading = element('h2', place.title);
      heading.tabIndex = -1;
      const close = iconButton('close', '', closePreview, 'map-preview-close');
      close.setAttribute('aria-label', 'Cerrar vista previa');
      const ordinal = numbered.get(place.id);
      const eyebrow = element('p', [util ? utilKinds[util] ?? 'Lugar' : kindLabels[kind], place.neighborhood, isDestination && 'Destino actual',
        ordinal && 'Nº ' + ordinal + ' en el recorrido'].filter(Boolean).join(' · '), 'eyebrow');
      const header = element('div', '', 'map-preview-head');
      const words = element('div');
      words.append(eyebrow, heading);
      header.append(util ? pinBadge('util', utilBadges[util]) : pinBadge(kind), words, close);
      const photo = util ? null : photoFor(place);
      const summary = util ? '' : usefulSummary(place);
      const reason = element('div', '', 'map-preview-reason');
      if (photo?.local_path) {
        const image = element('img');
        image.src = './' + photo.local_path;
        image.alt = photo.alt || place.title;
        image.loading = 'lazy';
        reason.append(image);
      }
      if (summary) reason.append(element('p', summary));
      const facts = element('ul', '', 'map-preview-facts');
      const when = place.date ? [place.date, place.start_times?.join(' y ') || place.start_time].filter(Boolean).join(' · ') : '';
      const now = contextNow();
      const status = !util && now ? availability(place, now).label : '';
      const { day, minute } = moment();
      const known = util ? [hoursLine({ kind: util, hours: place.hours }, day, minute), place.note,
        utils && 'Dato de OpenStreetMap del ' + shortDate(utils.date) + ': puede haber cambiado.'] : [status, observationTime(place)];
      for (const line of [place.address, ...relationLines(place, coords), when, ...known,
        !coords && 'Sin punto en el mapa: se llega por la dirección.']) {
        if (line) facts.append(element('li', line));
      }
      const actions = element('div', '', 'actions map-preview-actions');
      const isStop = pendingStops(state).some(stop => stop.id === place.id);
      if (!isDestination) {
        actions.append(action('Ir hasta acá', () => {
          closePreview();
          chooseDestination(place.id);
          sheet.scrollIntoView({ block: 'start' });
          routeList.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
        }, 'button primary'));
        if (isStop) actions.append(action('Quitar parada', () => removeStop(place.id), 'button'));
        else if (coords && place.id !== activeOrigin().id) actions.append(action('Pasar por acá', () => addStop(place), 'button'));
      }
      if (!util) {
        actions.append(action('Descubrir', () => open(place.id), isDestination ? 'button primary' : 'button'));
        const keep = action(isFavorite(place) ? 'Guardado ✓' : 'Guardar', () => {
          toggleFavorite(place);
          drawPreview();
          preview.querySelector('[data-save]')?.focus({ preventScroll: true });
        }, 'button');
        keep.dataset.save = '';
        keep.setAttribute('aria-pressed', String(isFavorite(place)));
        actions.append(keep);
      }
      preview.replaceChildren(header, reason, facts, actions);
      if (!isDestination && coords && !graph?.covers(coords)) preview.append(element('p', 'Fuera del callejero guardado, calcular puede consultar a FOSSGIS con la partida, las paradas y el destino.', 'muted map-preview-note'));
      preview.hidden = false;
      stage.classList.add('previewing');
    }

    function markSelected() {
      for (const row of nearby.querySelectorAll('[data-place]')) {
        if (row.dataset.place === memory.selected) row.setAttribute('aria-current', 'true');
        else row.removeAttribute('aria-current');
      }
    }

    /* ---------- Paradas ---------- */
    let selectedStops = [];
    let numbered = new Map();
    const stopIds = () => [...new Set([...selectedStops, ...pendingStops(state).map(stop => stop.id)])];

    // Las paradas elegidas cambian el camino: se vuelve a calcular y no se pierde ninguna.
    function replan(message) {
      memory.replan = true;
      // Quien estaba caminando con una forma la conserva al cambiar las paradas.
      memory.shape = liveRoutes.find(route => route.id === selectedRouteId)?.shape ?? 'directo';
      selectedRouteId = null;
      delete state.walkingRoute;
      routingRequest += 1;
      routing = false;
      save();
      update();
      if (message) routeStatus.textContent = message;
      if (memory.selected) drawPreview();
    }

    function addStop(place) {
      const coords = mapCoordinates(place, walking?.access);
      if (!coords) return;
      const result = pushStop(state, { id: place.id, title: place.title, ...coords },
        { ends: [activeOrigin(), mapCoordinates(activeDestination(), walking?.access)] });
      closePreview();
      sheet.scrollIntoView({ block: 'start' });
      if (result === 'lleno') {
        routeStatus.textContent = 'Ya hay seis paradas pendientes. Quiten o marquen una para sumar otra.';
        return;
      }
      replan('Parada agregada: ' + place.title + '.');
    }

    function removeStop(id) {
      const intrinsic = selectedStops.includes(id) && !pendingStops(state).some(stop => stop.id === id);
      dropStop(state, id);
      if (intrinsic) selectedStops = selectedStops.filter(item => item !== id);
      replan('Parada quitada.');
    }

    function pickRoute(id, live) {
      selectedRouteId = id;
      if (!live) {
        state.walkingRoute = id;
        save();
        record('seleccionar', id);
      }
      const session = routeSessions.get(state);
      if (session) session.selected = id;
    }

    function remember_(routes, selected) {
      routeSessions.set(state, { destinationId: activeDestination().id, routes, detours: measuredDetours, selected });
    }

    function themePoints() {
      if (!theme) return null;
      if (theme === 'utiles') return (utils?.items ?? []).filter(item => ['super', 'kiosco', 'panaderia', 'almacen'].includes(item.kind));
      return themeEntries().map(entry => entry.coords);
    }

    function localRoute(path, title, extra = {}) {
      return {
        id: 'live.' + (++liveSequence) + '.local', origin_id: activeOrigin().id ?? null, title, live: true, local: true,
        stop_ids: pendingStops(state).map(stop => stop.id), distance_m: path.distanceM, duration_seconds: path.durationS,
        geometry: path.line, edges: path.edges, ...extra,
      };
    }

    function shapedRoute(shape, origin = activeOrigin(), seed = null) {
      const destination = mapCoordinates(activeDestination(), walking?.access);
      if (!graph || !destination) return null;
      const points = [origin, ...pendingStops(state), destination];
      const attract = themePoints();
      const previous = liveRoutes.filter(route => route.edges);
      const path = shape === 'deriva' && seed === null
        ? drift(graph, points, { budget, attract, previous, seed: (memory.drifts.at(-1) ?? Math.floor(Math.random() * 9000)) + 1 })
        : planWalk(graph, points, { shape, budget, attract, seed: seed ?? 1 });
      if (!path) return null;
      if (shape === 'deriva' && seed === null) memory.drifts.push(path.seed);
      const name = shapes.find(([id]) => id === shape)[1];
      const title = shape === 'directo'
        ? (pendingStops(state).length ? 'Con sus paradas' : theme ? 'Hacia la temática' : 'Directa por calles')
        : name + (shape === 'deriva' ? ' ' + memory.drifts.length : '');
      return localRoute(path, title, { shape, info: { turns: path.turns, streets: path.streetCount, shared: path.shared, extraM: path.extraM, extraS: path.extraS, within: path.within } });
    }

    function chooseShape(shape) {
      if (!graph) {
        routeStatus.textContent = 'El callejero guardado todavía no está disponible.';
        return;
      }
      const route = shapedRoute(shape);
      if (!route) {
        routeStatus.textContent = 'Las formas de caminar funcionan dentro del callejero guardado (entre Once y Palermo). Acá pueden consultar la ruta en línea o abrir Google Maps.';
        return;
      }
      const direct = planWalk(graph, [activeOrigin(), ...pendingStops(state), mapCoordinates(activeDestination(), walking?.access)]);
      if (direct && sameWalk(route, direct)) {
        routeStatus.textContent = 'En este tramo y con ese tiempo, el patrón da casi el mismo camino que el directo. Prueben otra forma o más tiempo.';
        return;
      }
      const same = liveRoutes.find(other => other.edges && sameWalk(route, other));
      const chosen = same ?? route;
      if (!same) {
        const local = liveRoutes.filter(other => other.shape && other.shape !== 'directo' && (shape === 'deriva' || other.shape !== shape));
        liveRoutes = [...liveRoutes.filter(other => !other.shape || other.shape === 'directo'), ...local.slice(-2), route];
      }
      selectedRouteId = chosen.id;
      remember_(liveRoutes, chosen.id);
      record('seleccionar', 'forma.' + shape);
      closePreview();
      update();
      routeStatus.textContent = chosen.info?.within === false
        ? 'Con este patrón el camino suma ' + mins(chosen.info.extraS) + ', más de lo elegido.'
        : chosen.title + ': recorrido generado sobre las calles guardadas.';
      forms.querySelector(`[data-shape="${shape}"]`)?.focus({ preventScroll: true });
    }

    // Nada cambia solo: estas rutas se calculan cuando las piden.
    function fromHere(mode) {
      const origin = activeOrigin();
      const destination = mapCoordinates(activeDestination(), walking?.access);
      let route = null;
      if (graph && destination && mode === 'retomar') {
        const line = state.activeRoute?.geometry ?? [];
        let walked = 0;
        let best = null;
        line.forEach((vertex, index) => {
          if (index) walked += distance(line[index - 1], vertex);
          if (walked < (state.activeRoute.progress?.alongM ?? 0)) return;
          const gap = distance(origin, vertex);
          if (!best || gap < best.gap) best = { gap, index, vertex };
        });
        const back = best && planWalk(graph, [origin, best.vertex]);
        if (back) {
          const rest = line.slice(best.index);
          const total = back.distanceM + lineLength(rest);
          route = localRoute({ distanceM: total, durationS: total / walkSpeed, line: [...back.line, ...rest.slice(1)] }, 'Retomando el recorrido');
        }
      } else if (graph && destination) {
        route = shapedRoute(mode, origin);
        if (route) route.title = mode === 'directo' ? 'Al destino desde acá' : 'Otro camino desde acá';
      }
      if (!route) {
        routeStatus.textContent = 'Desde acá no alcanza el callejero guardado. Pueden consultar la ruta en línea o abrir Google Maps.';
        return;
      }
      liveRoutes = [...liveRoutes.filter(other => other.id === selectedRouteId), route];
      selectedRouteId = route.id;
      remember_(liveRoutes, route.id);
      update();
      routeStatus.textContent = route.title + ': listo. El anterior sigue entre las alternativas.';
      routeList.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    }

    function endWalk() {
      resetRoutes();
      state.stops = [];
      delete state.progress;
      memory.need = '';
      save();
      update();
      // El camino que se vuelve a dibujar no queda guardado hasta que elijan algo.
      delete state.walk;
      save();
      end.hidden = true;
      routeStatus.textContent = 'Paradas y recorrido guardado borrados.';
    }

    /* ---------- Estado de recorrido ---------- */
    let routeRequestOptions = null;
    function resetRoutes() {
      selectedRouteId = null;
      delete state.walkingRoute;
      delete state.activeRoute;
      liveRoutes = [];
      measuredDetours = Object.create(null);
      routeSessions.delete(state);
      delete state.walk;
      delete state.progress;
      memory.replan = pendingStops(state).length > 0;
      memory.drifts = [];
      memory.shape = null;
      detourStatus.textContent = '';
      routeStatus.textContent = '';
      routeRequestOptions = null;
      routingRequest += 1;
      routing = false;
    }

    function updateLocation() {
      const origin = activeOrigin();
      const fetched = origin.kind === 'gps' || origin.kind === 'saved';
      const age = fetched && origin.at ? ' · ' + locationAge(origin.at) : '';
      const accuracy = Number.isFinite(origin.accuracy) ? ' · precisión ±' + m(origin.accuracy) : '';
      originSummary.textContent = origin.label + age + accuracy;
      const saved = savedPosition();
      recover.hidden = !saved;
      forget.hidden = !saved;
      recover.textContent = saved ? 'Última ubicación (' + locationAge(saved.at) + ')' : 'Recuperar última ubicación';
      publicOrigin.select.value = state.location?.id ?? '';
      const status = tracking?.snapshot();
      follow.hidden = !tracking;
      follow.disabled = !globalThis.isSecureContext || !status?.available;
      follow.setAttribute('aria-pressed', String(Boolean(status?.enabled)));
      const followLabel = status?.enabled ? 'Dejar de seguir mi ubicación' : 'Seguir mi ubicación';
      follow.setAttribute('aria-label', followLabel);
      follow.title = followLabel;
      remember.checked = status?.remember ?? remember.checked;
      drawBanner();
    }

    function setOrigin(origin, message = '') {
      locationRequest += 1;
      if (origin?.kind !== 'gps') tracking?.stop();
      originError.textContent = message;
      state.location = origin;
      if (remember.checked && origin && ['manual', 'gps'].includes(origin.kind)) {
        try {
          last.save(origin);
        } catch {
          originError.textContent = 'El navegador impidió guardar la posición.';
        }
      }
      if (origin?.kind !== 'gps') resetRoutes();
      save();
      update();
      onContextChange('location');
    }

    function fitAll() {
      if (!activeMap) return;
      // El aviso inferior tapa parte del mapa: el recorrido se encuadra por encima.
      const below = banner.hidden ? 36 : Math.min(banner.offsetHeight + 48, activeMap.getSize().y * .4);
      const padding = { paddingTopLeft: [28, 112], paddingBottomRight: [64, below] };
      if (fitted.length > 1) activeMap.fitBounds(fitted, { animate: false, maxZoom: 16, ...padding });
      else if (fitFallback) activeMap.setView(fitFallback, 15, { animate: false });
    }

    function showMap(origin, destination, geometry, pins, stops, alternatives, fit) {
      if (!activeMap) return;
      routeLayer.clearLayers();
      anchorLayer.clearLayers();
      const drawn = [];
      for (const option of alternatives) {
        const path = lineOf(option).map(toLeaflet);
        leaflet.polyline(path, { className: 'ofdm-route-alt', weight: 3, interactive: false }).addTo(routeLayer);
        // Una franja ancha e invisible permite elegir el camino tocándolo.
        const touch = leaflet.polyline(path, { className: 'ofdm-route-hit', weight: 22, opacity: 0, bubblingMouseEvents: false }).addTo(routeLayer);
        touch.on('click', () => {
          if (picking) return;
          chooseRoute(option);
        });
        touch.getElement()?.setAttribute('data-route', option.id);
      }
      if (geometry?.length > 1) {
        leaflet.polyline(geometry.map(toLeaflet), { className: 'ofdm-route-line', weight: 6, interactive: false }).addTo(routeLayer);
        drawn.push(...geometry.map(toLeaflet));
      }
      function marker(location, label, badge, size, id, target) {
        const pin = leaflet.marker(toLeaflet(location), {
          icon: leaflet.divIcon({ className: 'map-pin-wrapper', html: badge, iconSize: [size, size] }),
          keyboard: Boolean(id), interactive: Boolean(id), zIndexOffset: size * 10, title: id ? label : '',
        });
        if (id) {
          pin.on('click', () => selectPlace(id));
          pin.on('add', () => pin.getElement()?.setAttribute('aria-label', label));
        }
        pin.addTo(target);
        return pin;
      }
      const anchors = [origin];
      const destinationPoint = mapCoordinates(destination, walking?.access);
      if (destinationPoint) anchors.push(destinationPoint);
      const stopPoints = stops.map(stop => ({ stop, coords: mapCoordinates(stop, walking?.access) })).filter(entry => entry.coords);
      anchors.push(...stopPoints.map(entry => entry.coords));
      drawPins = () => {
        if (!activeMap) return;
        pinLayer.clearLayers();
        const size = activeMap.getSize();
        const anchored = anchors.map(coords => activeMap.latLngToContainerPoint(toLeaflet(coords)));
        const frame = mapElement.getBoundingClientRect();
        // Los puntos que quedarían debajo de un control no se dibujan: un marcador tapado no se puede tocar.
        const covered = [search, chips, tools, banner, attribution, ...mapElement.querySelectorAll('.leaflet-control')]
          .map(node => node.getBoundingClientRect()).filter(box => box.width && box.height);
        const hidden = pixel => covered.some(box => pixel.x > box.left - frame.left - 18 && pixel.x < box.right - frame.left + 18
          && pixel.y > box.top - frame.top - 18 && pixel.y < box.bottom - frame.top + 18);
        const clusters = [];
        const ordered = [...pins].sort((a, b) => Number(b.place.id === memory.selected) - Number(a.place.id === memory.selected));
        for (const entry of ordered) {
          const pixel = activeMap.latLngToContainerPoint(toLeaflet(entry.coords));
          if (pixel.x < 4 || pixel.y < 4 || pixel.x > size.x - 4 || pixel.y > size.y - 4) continue;
          const selected = entry.place.id === memory.selected;
          if (!selected && (hidden(pixel) || anchored.some(other => pixel.distanceTo(other) < 34))) continue;
          // Los comercios forman su propia capa: no se agrupan con los hallazgos.
          const group = clusters.find(cluster => Boolean(cluster.entries[0].place.util) === Boolean(entry.place.util)
            && cluster.pixel.distanceTo(pixel) < (entry.number ? 30 : 44));
          if (group) group.entries.push(entry);
          else clusters.push({ pixel, entries: [entry] });
        }
        for (const { entries } of clusters) {
          const [first] = entries;
          if (entries.length === 1 || first.place.id === memory.selected) {
            const util = first.place.util;
            const badge = util ? pinBadge('util', utilBadges[util]) : pinBadge(placeKind(first.place));
            if (first.number) {
              badge.classList.add('on-route');
              badge.append(element('b', String(first.number), 'pin-number'));
            }
            if (first.place.id === memory.selected) badge.classList.add('selected');
            // El nombre accesible empieza por lo que el marcador muestra escrito.
            const written = badge.textContent ? badge.textContent + ' · ' : '';
            marker(first.coords, `${written}${first.place.title} · ${util ? utilKinds[util] : kindLabels[placeKind(first.place)]}`, badge, 36, first.place.id, pinLayer);
          } else {
            const badge = pinBadge('cluster', String(entries.length));
            if (first.place.util) badge.classList.add('pin-util');
            if (entries.some(entry => entry.number)) badge.classList.add('on-route');
            const pin = leaflet.marker(toLeaflet(first.coords), {
              icon: leaflet.divIcon({ className: 'map-pin-wrapper', html: badge, iconSize: [38, 38] }),
              title: `${entries.length} puntos juntos`, zIndexOffset: 300,
            });
            pin.on('click', () => openCluster(entries));
            pin.addTo(pinLayer);
            pin.getElement()?.setAttribute('aria-label', `${entries.length} puntos juntos: acercar`);
          }
        }
      };
      for (const { stop, coords } of stopPoints) marker(coords, stop.title + ' · Parada', pinBadge('stop'), 34, stop.id, anchorLayer);
      marker(origin, origin.label, pinBadge(origin.kind === 'gps' ? 'gps' : 'origin', origin.kind === 'gps' ? '' : 'A'), 30, null, anchorLayer);
      drawn.push(toLeaflet(origin));
      if (destinationPoint) {
        marker(destinationPoint, destination.title + ' · Destino', pinBadge('destination', 'B'), 34, destination.id, anchorLayer);
        drawn.push(toLeaflet(destinationPoint));
      }
      if (drawn.length === 1) drawn.push(...pins.slice(0, 5).map(({ coords }) => toLeaflet(coords)));
      fitted = drawn;
      fitFallback = toLeaflet(origin);
      if (fit) fitAll();
      drawPins();
    }

    function openCluster(entries) {
      const bounds = leaflet.latLngBounds(entries.map(entry => toLeaflet(entry.coords)));
      const zoom = activeMap.getZoom();
      const target = Math.min(17, activeMap.getBoundsZoom(bounds.pad(.4)));
      if (zoom < 17 && target > zoom) {
        activeMap.setView(bounds.getCenter(), target, { animate: false });
        return;
      }
      // Puntos en la misma dirección: se eligen desde una lista, sin seguir acercando.
      memory.selected = null;
      const heading = element('h2', `${entries.length} puntos en este lugar`);
      heading.tabIndex = -1;
      const close = iconButton('close', '', closePreview, 'map-preview-close');
      close.setAttribute('aria-label', 'Cerrar vista previa');
      const header = element('div', '', 'map-preview-head');
      header.append(heading, close);
      const list = element('ul', '', 'map-search-list');
      list.append(...entries.map(({ place }) => {
        const row = element('li');
        const button = action('', () => selectPlace(place.id, { focus: true }));
        button.append(pinBadge(placeKind(place)), element('span', place.title));
        row.append(button);
        return row;
      }));
      preview.replaceChildren(header, list);
      preview.hidden = false;
      stage.classList.add('previewing');
      heading.focus({ preventScroll: true });
    }

    function publishRoute(route, options, destinationId) {
      if (state.activeRoute?.id === route?.id && state.activeRoute?.destinationId === destinationId) return;
      if (route?.live) {
        const { edges, ...plain } = route;
        const unremembered = activeOrigin().kind === 'gps' && !tracking?.snapshot().remember;
        keepWalk(state, plain, destinationId, { trimStart: unremembered ? 200 : 0 });
      } else if (route) delete state.walk;
      if (route) {
        const snapshot = routeContext(route, options, destinationId);
        for (const [id, measurement] of Object.entries(snapshot.detours)) {
          const known = placeFor(id);
          if (known && known.id !== id) snapshot.detours[known.id] = measurement;
        }
        Object.assign(snapshot.detours, measuredDetours);
        state.activeRoute = snapshot;
      } else if (state.activeRoute) {
        delete state.activeRoute;
      } else {
        return;
      }
      advance(state);
      save();
      onContextChange('route');
    }

    const lineOf = option => option.live ? option.geometry
      : option.geometry.coordinates.map(([x, y]) => point(y, x));

    const located = publicPoints.filter(place => !place.date && place.id !== plaza.id)
      .map(place => ({ place, coords: mapCoordinates(place) })).filter(entry => entry.coords);
    // Lo que se cuenta en cada camino depende de la temática o, si no hay, de la categoría visible.
    function themeEntries() {
      const kinds = theme === 'fotografia' ? ['arte', 'arquitectura', 'curiosidades'] : theme && theme !== 'utiles' ? [theme] : [category];
      return located.filter(({ place }) => kinds.some(kind => matchesKind(place, kind)));
    }

    function chooseRoute(option) {
      pickRoute(option.id, option.live);
      routeStatus.textContent = '';
      // Elegir un recorrido es querer verlo: la ficha rápida deja de taparlo.
      closePreview();
      update();
      routeList.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    }

    // Rótulos que explican en qué se destaca una alternativa generada frente a las demás.
    function shapeNotes(option) {
      const generated = liveRoutes.filter(route => route.info);
      if (generated.length < 2 || option.shape === 'directo') return '';
      const best = (value, pick) => generated.every(other => other === option || pick(value(option), value(other)));
      const tags = [];
      if (best(route => route.info.turns, (a, b) => a > b)) tags.push('La que más dobla');
      if (best(route => route.info.shared, (a, b) => a < b)) tags.push('La que más se aparta');
      return tags.join(' · ');
    }

    function routeCard(option, selected, baseline) {
      const stopTitles = option.stop_ids.map(id => placeFor(id)?.title).filter(Boolean);
      const name = option.live ? option.title : (stopTitles.length ? 'Vía ' + stopTitles.join(' y ') : 'Directa guardada');
      const button = action('', () => chooseRoute(option), 'ofdm-route-option');
      button.dataset.route = option.id;
      button.setAttribute('aria-pressed', String(option.id === selected?.id));
      button.append(element('strong', name), ' ', element('span', km(option.distance_m) + ' · ' + mins(option.duration_seconds), 'route-measure'));
      const notes = [];
      // Los caminos generados se comparan contra el directo del mismo callejero, no contra otra fuente.
      const generated = option.info && option.shape !== 'directo';
      if (generated || baseline && option !== baseline && !option.local) {
        const deltaM = generated ? option.info.extraM : option.distance_m - baseline.distance_m;
        const deltaS = generated ? option.info.extraS : option.duration_seconds - baseline.duration_seconds;
        const change = [];
        if (Math.abs(deltaM) >= 10) change.push(signed(deltaM, m));
        if (Math.abs(deltaS) >= 30) change.push(signed(deltaS, mins));
        notes.push((change.join(' · ') || 'Casi igual') + ' vs. directa');
      }
      if (option.info) {
        const kinds = shapeNotes(option);
        if (kinds) notes.push(kinds);
        notes.push(option.info.turns + (option.info.turns === 1 ? ' doblada' : ' dobladas') + ' · ' + option.info.streets + ' calles');
        if (option.shape !== 'directo') notes.push(Math.round(option.info.shared * 100) + ' % igual a la directa');
        if (!option.info.within) notes.push('Supera el tiempo elegido');
      }
      const found = sequence(lineOf(option), themeEntries(), { skip: new Set([activeDestination().id, activeOrigin().id]) });
      if (found.length) {
        notes.push(found.length + (found.length === 1 ? ' lugar' : ' lugares') + ' al paso: '
          + found.slice(0, 2).map(item => item.place.title).join(', ') + (found.length > 2 ? '…' : ''));
      }
      for (const note of notes) button.append(' ', element('span', note, 'route-notes'));
      return button;
    }

    function ensureRoute(origin, destinationCoords, options) {
      if (!graph || !destinationCoords || distance(origin, destinationCoords) < 15) return;
      if (!memory.replan && (options.length || liveRoutes.length)) return;
      // Los caminos calculados para otras paradas dejan de servir.
      if (memory.replan) liveRoutes = [];
      memory.replan = false;
      if (!pendingStops(state).length && !theme && options.length && (memory.shape ?? 'directo') === 'directo') return;
      const shape = memory.shape ?? 'directo';
      const route = shapedRoute(shape, origin, shape === 'deriva' ? memory.drifts.at(-1) ?? null : null);
      memory.shape = null;
      if (!route) return;
      liveRoutes = [...liveRoutes, route];
      selectedRouteId = route.id;
      remember_(liveRoutes, route.id);
    }

    function drawPanels(destination) {
      const route = state.activeRoute;
      const deviation = deviationPanel(route?.progress, {
        moving: Boolean(tracking) && !tracking.snapshot().enabled && activeOrigin().kind !== 'manual' && Boolean(state.walk),
        quiet: route?.progress?.quiet,
        onQuiet: value => {
          if (state.progress) state.progress.quiet = value;
          if (route?.progress) route.progress.quiet = value;
          drawPanels(destination);
        },
        onResume: () => fromHere('retomar'), onDirect: () => fromHere('directo'), onOther: () => fromHere('deriva'), onLocate: toggleFollow,
      });
      away.replaceChildren(...[deviation].filter(Boolean));
      const current = liveRoutes.find(option => option.id === selectedRouteId)?.shape;
      const goal = mapCoordinates(destination, walking?.access);
      // Fuera del callejero guardado no se ofrecen formas que no se podrían calcular.
      forms.replaceChildren(...[goal && (!graph || graph.covers(goal) && graph.covers(activeOrigin())) && formsPanel({
        theme, budget, current, driftSeen: memory.drifts.length > 0, open: memory.adjust, onShape: chooseShape,
        onOpen: value => { memory.adjust = value; },
        onTheme: value => {
          theme = state.walkTheme = value;
          routeRequestOptions = null;
          const apply = () => replan(value ? 'El camino se orienta hacia esa temática.' : '');
          if (value === 'utiles' && !utils) loadUseful(apply);
          else apply();
        },
        onBudget: value => { budget = state.walkBudget = value; save(); },
      })].filter(Boolean));
      const intrinsic = selectedStops.filter(id => !pendingStops(state).some(stop => stop.id === id)).map(id => placeFor(id)?.title).filter(Boolean);
      stopsBox.replaceChildren(...[stopsPanel(readStops(state), {
        extraTitles: intrinsic,
        onMove: (id, direction) => { if (moveStop(state, id, direction)) replan('Cambiaron el orden de las paradas.'); },
        onMark: (id, status) => { markStop(state, id, status); replan(status === 'visitada' ? 'Parada visitada. El camino sigue con las pendientes.' : 'Parada omitida.'); },
        onRemove: removeStop,
        onAdd: id => { markStop(state, id, 'pendiente'); replan('Parada sumada otra vez.'); },
      })].filter(Boolean));
      const results = memory.need && utils ? findUtils(utils.items, memory.need, {
        line: route?.geometry, alongM: route?.progress?.alongM ?? 0, location: activeOrigin(), ...moment(),
      }) : [];
      needsBox.replaceChildren(needsPanel(memory.need, results, {
        moment: moment(), date: utils && shortDate(utils.date), loading: !utils, along: Boolean(route),
        onPick: id => selectPlace(id, { pan: true, focus: true }),
        onNeed: value => {
          memory.need = value;
          if (value && !utils) loadUseful();
          closePreview();
          update({ keepView: true });
          needsBox.querySelector(`[data-need="${value || ''}"]`)?.focus({ preventScroll: true });
        },
      }));
      end.hidden = !state.walk && !readStops(state).length;
      return results;
    }

    function loadUseful(then) {
      layer(utilsFile, raw => ({ date: raw.date, items: loadUtils(raw) })).then(result => {
        utils = result;
        for (const item of result.items) registerUtil(item);
        if (!isCurrent()) return;
        if (then) then();
        else update({ keepView: true });
      }).catch(() => {
        if (isCurrent()) routeStatus.textContent = 'La capa de comercios no está disponible en esta copia.';
      });
    }

    function update({ movement = false, keepView = false } = {}) {
      updateLocation();
      const origin = activeOrigin();
      const destination = activeDestination();
      const destinationCoords = mapCoordinates(destination, walking?.access);
      const previousRoute = state.activeRoute;
      const from = origin.kind === 'public' ? origin.id
        : origin.kind === 'gps' && previousRoute?.destinationId === destination.id ? previousRoute.originId : null;
      if (!routeRequestOptions) {
        routeRequestOptions = activeRouteOptions(walking?.routes || [], from, destination.id, themeProfiles[theme] ?? 'directo');
      }
      const options = routeRequestOptions;
      const direct = options.find(option => !option.stop_ids.length);
      if (!movement && walking) ensureRoute(origin, destinationCoords, options);
      const allOptions = [...options, ...liveRoutes];
      const selected = allOptions.find(option => option.id === selectedRouteId) || allOptions[0];
      selectedStops = (selected?.stop_ids || []).map(id => placeFor(id)?.id).filter(Boolean);
      const stops = stopIds().map(placeFor).filter(Boolean);
      publishRoute(selected, options, destination.id);
      advance(state);
      const geometry = state.activeRoute?.geometry;

      const routeDestination = destination.id === garden.id
        ? (walking?.access?.address || garden.address)
        : destination.address;
      selector.select.value = destination.id;
      destinationSummary.textContent = [destination.title, routeDestination, destination.neighborhood, destination.date].filter(Boolean).join(' · ');
      saveDestination.textContent = isFavorite(destination) ? 'Guardado ✓' : 'Guardar';
      saveDestination.setAttribute('aria-pressed', String(isFavorite(destination)));
      maps.href = walkingDirections(origin, destination, stops.slice(0, mapsStops), walking?.access);
      routeExplanation.textContent = 'Las distancias y los tiempos son estimaciones de caminata. Sumá el tiempo de cada parada. Los recorridos generados usan calles de OpenStreetMap, sin comprobar veredas, obras ni semáforos.';
      routeEmpty.textContent = allOptions.length ? ''
        : destinationCoords ? (graph ? 'Este tramo sale del callejero guardado. Consulten la ruta en línea o abran Google Maps.' : 'Preparando el recorrido…')
          : 'Este destino todavía no tiene punto en el mapa. Google Maps lo busca por la dirección.';
      routeEmpty.hidden = Boolean(allOptions.length);
      if (!movement) {
        const online_ = liveRoutes.find(route => !route.stop_ids.length && !route.local);
        routeList.replaceChildren(...allOptions.map(option => routeCard(option, selected, option.live ? direct ?? online_ : direct)));
        const pressed = routeList.querySelector('[aria-pressed="true"]');
        if (pressed) routeList.scrollLeft = Math.max(0, pressed.offsetLeft - routeList.offsetLeft - 8);
      }
      online.disabled = routing || !destinationCoords || distance(origin, destinationCoords) < 15;
      online.hidden = !destinationCoords;
      online.classList.toggle('primary', !allOptions.length && Boolean(destinationCoords));
      maps.classList.toggle('primary', Boolean(allOptions.length) || !destinationCoords);
      const generated = selected?.local ? 'Google Maps calcula su propio camino: recibe partida, destino y paradas, no este trazado. ' : '';
      onlineHint.textContent = generated + (destinationCoords ? 'FOSSGIS recibe y registra las coordenadas de partida, paradas y destino al consultar.'
        : 'Google Maps recibe la dirección del destino.');

      const onRoute = geometry?.length > 1;
      const progress = state.activeRoute?.progress;
      const passed = progress?.alongM ?? 0;
      const stopSet = new Set(stops.map(stop => stop.id));
      tripOrigin.replaceChildren(pinBadge(origin.kind === 'gps' ? 'gps' : 'origin', origin.kind === 'gps' ? '' : 'A'), element('span', 'Cambiar partida: ', 'sr-only'), element('span', origin.label));
      tripEnd.replaceChildren(pinBadge('destination', 'B'), element('span', 'Cambiar destino: ', 'sr-only'), element('span', destination.title));
      for (const chip of chipButtons) chip.setAttribute('aria-pressed', String(chip.dataset.kind === category));
      const useful = drawPanels(destination);
      const skip = new Set([destination.id, origin.id, ...stopSet]);
      const found = onRoute ? sequence(geometry, [
        ...themeEntries().filter(entry => !skip.has(entry.place.id)),
        ...stops.flatMap(place => { const coords = mapCoordinates(place, walking?.access); return coords ? [{ place, coords, stop: true }] : []; }),
      ], { alongM: passed }) : [];
      numbered = new Map(found.map(item => [item.place.id, item.number]));
      const usefulIds = new Set(useful.map(entry => entry.item.id));
      const shown = [...publicPoints, ...useful.map(entry => placeFor(entry.item.id))];
      if (memory.selected && placeFor(memory.selected)?.util && !usefulIds.has(memory.selected)) shown.push(placeFor(memory.selected));
      const pins = shown.flatMap(place => {
        const coords = mapCoordinates(place, walking?.access);
        if (!coords || place.id === destination.id || place.id === origin.id || place.id === plaza.id || stopSet.has(place.id)) return [];
        if (!place.util && !matchesKind(place, category) && !numbered.has(place.id) && place.id !== memory.selected) return [];
        return [{ place, coords, number: numbered.get(place.id) ?? (usefulIds.has(place.id) ? 0 : null), separation: distance(origin, coords) }];
      }).sort((a, b) => (a.number || (a.number === 0 ? -1 : 999)) - (b.number || (b.number === 0 ? -1 : 999)) || a.separation - b.separation);
      if (!movement || !nearby.contains(document.activeElement)) {
        drawList(found, pins, destination);
      }
      if (!movement) refreshDetourCandidates(origin, destination, geometry);
      const alternatives = allOptions.filter(option => option.id !== selected?.id);
      showMap(origin, destination, geometry, pins, stops, alternatives, !movement && !keepView);
      if (movement && centerOnNextFix && origin.kind === 'gps') {
        centerOnNextFix = false;
        activeMap?.setView(toLeaflet(origin), 16, { animate: false });
      }
      if (memory.selected && !preview.contains(document.activeElement)) drawPreview();
    }

    function drawList(found, pins, destination) {
      const route = state.activeRoute;
      const badge = entry => pinBadge(entry.stop ? 'stop' : placeKind(entry.place));
      const kind = place => place.util ? utilKinds[place.util] : kindLabels[placeKind(place)];
      const paceM = route?.durationS > 0 ? route.distanceM / (route.durationS / 60) : walkSpeed * 60;
      const rows = entries => sequenceRows(entries, { selected: memory.selected, paceM, badge, kind, onPick: id => selectPlace(id, { pan: true, focus: true }) });
      if (route?.geometry?.length > 1) {
        const ahead = found.filter(item => !item.passed);
        const behind = found.filter(item => item.passed);
        const left = Math.max(0, lineLength(route.geometry) - (route.progress?.alongM ?? 0));
        listTitle.textContent = 'En el camino, en orden';
        listExplanation.textContent = 'La distancia “de recorrido” se mide sobre el trazado; “del trazado” es la separación en línea recta, no un desvío a pie. El orden orienta: no hay que verlo todo.';
        pointsList.replaceChildren(...rows(ahead.slice(0, memory.moreNearby ? 30 : 5)));
        if (!ahead.length) pointsList.append(element('li', 'No hay lugares cargados junto a lo que queda de este camino.'));
        const finish = element('li', 'Destino: ' + destination.title + ' · faltan ' + distanceLabel(left) + ' de recorrido · unos ' + Math.max(1, Math.round(left / paceM)) + ' min', 'walk-finish');
        pointsList.append(finish);
        moreNearby.hidden = ahead.length <= 5;
        moreNearby.textContent = memory.moreNearby ? 'Ver menos' : 'Ver los ' + ahead.length + ' lugares';
        passedBox.hidden = !behind.length;
        passedTitle.textContent = 'Ya quedaron atrás (' + behind.length + ')';
        passedList.replaceChildren(...rows(behind));
        return;
      }
      passedBox.hidden = true;
      const near = pins.filter(pin => !pin.place.util);
      listTitle.textContent = 'Puntos en el entorno';
      listExplanation.textContent = 'Distancias en línea recta desde el punto de partida.';
      pointsList.replaceChildren(...near.slice(0, memory.moreNearby ? 20 : 5).map(({ place, separation }) => {
        const row = element('li');
        const button = action('', () => selectPlace(place.id, { pan: true, focus: true }), 'map-point-row');
        button.dataset.place = place.id;
        const words = element('span', '', 'map-result-text');
        words.append(element('strong', place.title), ' ', element('span', distanceLabel(separation) + ' en línea recta'));
        button.append(pinBadge(placeKind(place)), words);
        row.append(button);
        return row;
      }));
      if (!near.length) pointsList.append(element('li', 'Todavía no hay puntos cartográficos en esta categoría.'));
      moreNearby.hidden = near.length <= 5;
      moreNearby.textContent = memory.moreNearby ? 'Ver menos' : 'Ver más puntos';
    }

    function refreshDetourCandidates(origin, destination, geometry) {
      detourPanel.hidden = !geometry || !mapCoordinates(destination, walking?.access);
      if (detourPanel.hidden) return;
      const previous = detourSelector.select.value;
      const requested = placeFor(state.detourCandidateId)?.id;
      const projectedOrigin = nearRoute(origin, geometry);
      const progress = projectedOrigin?.offsetM < 300 ? projectedOrigin.alongM : 0;
      const candidates = publicPoints.flatMap(place => {
        const coords = mapCoordinates(place, walking?.access);
        if (!coords || place.id === destination.id || distance(origin, coords) < 15) return [];
        const projection = nearRoute(coords, geometry);
        if (place.id === requested || place.id === previous || (projection?.offsetM < 450 && projection.alongM >= progress - 120)) {
          return [{ place, offset: projection?.offsetM ?? Infinity }];
        }
        return [];
      }).sort((a, b) => a.offset - b.offset);
      const preferred = requested || previous;
      const first = candidates.slice(0, 25);
      const optionFor = (id, label) => {
        const option = element('option', label);
        option.value = id;
        return option;
      };
      const preferredCandidate = candidates.find(item => item.place.id === preferred);
      if (preferredCandidate && !first.includes(preferredCandidate)) first.push(preferredCandidate);
      detourSelector.select.replaceChildren(optionFor('', 'Elegí un punto próximo'), ...first.map(({ place }) => optionFor(place.id, place.title)));
      detourSelector.select.value = preferredCandidate?.place.id ?? '';
      compare.disabled = routing || !detourSelector.select.value;
      if (requested) {
        routePanel.open = true;
        delete state.detourCandidateId;
        queueMicrotask(() => { if (isCurrent()) detourPanel.scrollIntoView({ block: 'center' }); });
      }
    }

    async function getDetour() {
      if (compare.disabled || routing || performance.now() - lastNetworkRequest < walkingRequestInterval) return;
      const active = state.activeRoute;
      const place = placeFor(detourSelector.select.value);
      const origin = { ...activeOrigin() };
      const destination = mapCoordinates(activeDestination(), walking?.access);
      const stop = mapCoordinates(place, walking?.access);
      if (!active || !destination || !stop) return;
      lastNetworkRequest = performance.now();
      const request = ++routingRequest;
      routing = true;
      online.disabled = compare.disabled = true;
      detourStatus.textContent = 'Comparando las dos caminatas…';
      try {
        const fetchCurrent = (url, config) => {
          if (!isCurrent() || request !== routingRequest || state.activeRoute !== active) throw new Error('Destinos desactualizados');
          lastNetworkRequest = performance.now();
          return fetch(url, config);
        };
        const result = await fetchWalkingDetour(origin, destination, stop, fetchCurrent);
        if (!isCurrent() || request !== routingRequest) return;
        if (state.activeRoute === active) {
          active.detours[place.id] = result;
          measuredDetours[place.id] = result;
          routeSessions.set(state, { destinationId: active.destinationId, routes: liveRoutes, detours: measuredDetours, selected: selectedRouteId });
          const delta = (value, units) => (value < 0 ? '−' : '+') + units(Math.abs(value));
          detourStatus.textContent = place.title + ' · ' + delta(result.distanceM, m) + ' · ' + delta(result.durationS, mins)
            + ' respecto de la ruta directa en el momento de la consulta.';
          onContextChange('detour');
        } else {
          detourStatus.textContent = 'El recorrido elegido cambió. Podés volver a comparar.';
        }
      } catch {
        if (isCurrent() && request === routingRequest) detourStatus.textContent = 'La red peatonal no devolvió una comparación para este punto.';
      } finally {
        if (isCurrent() && request === routingRequest) {
          routing = false;
          update({ keepView: true });
        }
      }
    }

    async function getLiveRoute() {
      const destination = mapCoordinates(activeDestination(), walking?.access);
      if (!destination || online.disabled || performance.now() - lastNetworkRequest < walkingRequestInterval) return;
      const requestOrigin = activeOrigin();
      const destinationId = activeDestination().id;
      lastNetworkRequest = performance.now();
      const request = ++routingRequest;
      routing = true;
      online.disabled = compare.disabled = true;
      routeStatus.textContent = 'Consultando la red peatonal…';
      try {
        const via = pendingStops(state);
        const found = via.length
          ? await fetchWalkingOptions([requestOrigin, ...via, destination], false)
          : await fetchWalkingChoices(requestOrigin, destination);
        if (!isCurrent() || request !== routingRequest) return;
        routing = false;
        const sequence = ++liveSequence;
        const online_ = found.map((result, index) => ({
          id: 'live.' + sequence + '.' + index,
          origin_id: requestOrigin.id ?? null,
          title: index > 0 ? 'Alternativa en línea ' + index : 'Directa en línea',
          live: true,
          stop_ids: via.map(stop => stop.id),
          distance_m: result.distanceM,
          duration_seconds: result.durationS,
          geometry: result.geometry,
        }));
        liveRoutes = [...liveRoutes.filter(route => route.local), ...online_];
        selectedRouteId = online_[0].id;
        routeSessions.set(state, { destinationId, routes: liveRoutes, detours: measuredDetours, selected: selectedRouteId });
        update();
        routeStatus.textContent = online_.length > 1
          ? 'El servicio devolvió ' + online_.length + ' recorridos a pie.'
          : 'El servicio devolvió un recorrido directo.';
      } catch {
        if (!isCurrent() || request !== routingRequest) return;
        routing = false;
        update({ keepView: true });
        routeStatus.textContent = routeRequestOptions?.length || liveRoutes.length
          ? 'El servicio no respondió. Podés usar las rutas guardadas o calculadas en el teléfono, o abrir Google Maps.'
          : 'El servicio no devolvió un recorrido. Podés abrir Google Maps o cambiar el destino.';
      }
    }

    const onNetwork = () => { applyStreets(); };
    addEventListener('online', onNetwork);
    addEventListener('offline', onNetwork);
    stopNetworkUpdates = () => {
      removeEventListener('online', onNetwork);
      removeEventListener('offline', onNetwork);
    };

    const restoring = memory.view && memory.viewKey === contextKey() ? memory.view : null;
    // La vista recordada se aplica antes de dibujar: sin centro, Leaflet no puede ubicar los puntos.
    if (restoring) activeMap?.setView(restoring.center, restoring.zoom, { animate: false });
    update({ keepView: Boolean(restoring) });
    applyStreets();
    const focus = state.mapFocus;
    delete state.mapFocus;
    if (focus) selectPlace(focus, { pan: true, focus: true });
    else drawPreview();
    // El atajo se usa una sola vez: al volver de una ficha no se reabre la búsqueda.
    if (shortcut) history.replaceState(history.state, '', '#mapa');
    if (shortcut === 'ubicacion') focusSection(originHeading);
    if (shortcut === 'destino') {
      drawResults();
      results.querySelector('button')?.focus({ preventScroll: true });
    }
    unsubscribeTracking = tracking?.subscribe((status, reason) => {
      if (reason === 'location') {
        originError.textContent = '';
        update({ movement: true });
      } else {
        updateLocation();
        // Sin movimiento nuevo, el tiempo transcurrido también puede confirmar un desvío.
        const before = state.activeRoute?.progress?.status;
        if (advance(state)?.status !== before) drawPanels(activeDestination());
      }
    });
    layer(graphFile, loadGraph).then(result => {
      graph = result;
      if (isCurrent()) {
        update({ keepView: Boolean(restoring) || Boolean(memory.selected) });
        if (memory.selected) drawPreview();
      }
    }).catch(() => {
      if (isCurrent()) routeStatus.textContent = 'El callejero guardado no está disponible: quedan las rutas guardadas y la consulta en línea.';
    });
    if (memory.need || theme === 'utiles') loadUseful();
    if (!walking) {
      walkingPromise ||= fetch(walkingFile, { credentials: 'omit' }).then(response => {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      }).then(result => {
        walking = result;
        return result;
      }).catch(error => {
        walkingPromise = null;
        throw error;
      });
      walkingPromise.then(() => {
        if (!isCurrent()) return;
        routeRequestOptions = null;
        if (![...publicOrigin.select.options].some(option => option.value === garden.id)) {
          const option = element('option', places.get(garden.id).title);
          option.value = garden.id;
          publicOrigin.select.append(option);
        }
        update();
      }).catch(() => {
        if (isCurrent()) routeStatus.textContent = 'No se pudieron cargar los recorridos guardados.';
      });
    }
  }

  return { destroy, render };
}
