import { distance, nearRoute, point } from './geometry.js';
import { gpsLocation } from './location-tracking.js';
import { browserStore, createLastPosition } from './storage.js';
import { routeFromOSRM } from './routing.js';
import { availability } from './recommendations.js';
import { distanceLabel, kindLabels, matchesKind, observationTime, placeKind, svgIcon, usefulSummary } from './places.js';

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
let liveSequence = 0;
const profiles = {
  directo: 'Directo',
  explorar: 'Explorar',
  arquitectura: 'Arquitectura',
  libros: 'Libros',
  gastronomia: 'Gastronomía',
  fotografia: 'Fotografía',
  insolito: 'Insólito',
  azar: 'Azar',
};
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
  const memory = mapMemory.get(state) ?? { selected: null, view: null, viewKey: '', stop: null, moreNearby: false };
  mapMemory.set(state, memory);
  let walking = initialWalking;
  let walkingPromise;
  let activeMap;
  let unsubscribeTracking;
  let stopNetworkUpdates;
  let rememberView;
  let category = filters.some(([id]) => id === state.mapCategory) ? state.mapCategory : 'all';
  let profile = Object.hasOwn(profiles, state.walkingProfile) ? state.walkingProfile : 'directo';
  let selectedRouteId = state.activeRoute?.id ?? state.walkingRoute;
  const rememberedRoutes = routeSessions.get(state);
  const compatibleSession = rememberedRoutes?.destinationId === (state.destination ?? garden.id);
  if (rememberedRoutes && !compatibleSession) routeSessions.delete(state);
  let liveRoutes = compatibleSession ? rememberedRoutes.routes : [];
  let measuredDetours = compatibleSession ? rememberedRoutes.detours : Object.create(null);
  if (compatibleSession && rememberedRoutes.selected) selectedRouteId = rememberedRoutes.selected;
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
    const extraStop = element('div', '', 'map-extra-stop');
    const routeStatus = element('p', '', 'muted map-route-status');
    routeStatus.setAttribute('role', 'status');
    const maps = link('Abrir Google Maps', '', 'button primary');
    const online = action('Consultar ruta a pie en línea', getLiveRoute, 'button');
    const tripActions = element('div', '', 'actions map-trip-actions');
    tripActions.append(maps, online);
    const onlineHint = element('p', '', 'muted ofdm-map-hint');
    const glance = element('a', 'Una mirada para el camino', 'inline-action map-glance');
    glance.href = '#juegos/mazo/caminando';
    sheet.append(trip, routeEmpty, routeList, extraStop, routeStatus, tripActions, onlineHint, glance);

    /* ---------- Cerca del recorrido ---------- */
    const nearby = element('section', '', 'section map-nearby');
    const listTitle = element('h2', 'Puntos en el entorno');
    const listExplanation = element('p', '', 'muted ofdm-map-hint');
    const pointsList = element('ul', '', 'ofdm-point-list');
    const moreNearby = action('', () => {
      memory.moreNearby = !memory.moreNearby;
      update({ keepView: true });
    }, 'chip');
    nearby.append(listTitle, listExplanation, pointsList, moreNearby);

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
    const routeFilter = selectField('Intención del recorrido', Object.entries(profiles), profile, value => {
      profile = value;
      state.walkingProfile = value;
      delete state.walkingRoute;
      routeRequestOptions = null;
      selectedRouteId = null;
      save();
      update();
    });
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
    routeBody.append(routeFilter.field, routeExplanation, detourPanel);
    routePanel.append(element('summary', 'Opciones de recorrido'), routeBody);

    const legend = element('details', '', 'map-legend');
    const symbols = element('ul');
    const references = [['origin', 'Partida', 'A'], ['destination', 'Destino', 'B'], ['gps', 'Estás acá'],
      ['discovery', 'Cerca del recorrido'], ['stop', 'Parada'],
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
      state.destination = id;
      selector.select.value = placeFor(id)?.id ?? id;
      resetRoutes();
      save();
      record('cambiar-destino', id);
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
      if (focus) preview.querySelector('h2')?.focus({ preventScroll: true });
    }

    function closePreview() {
      if (!memory.selected && preview.hidden) return;
      memory.selected = null;
      preview.hidden = true;
      preview.replaceChildren();
      stage.classList.remove('previewing');
      drawPins?.();
    }

    function relationLines(place, coords) {
      const lines = [];
      const origin = activeOrigin();
      if (coords) lines.push(distanceLabel(distance(origin, coords)) + ' en línea recta desde la partida');
      const measured = state.activeRoute?.detours?.[place.id];
      if (measured?.distanceM != null) {
        const delta = (value, units) => (value < 0 ? '−' : '+') + units(Math.abs(value));
        lines.push('Desvío a pie calculado: ' + delta(measured.distanceM, m) + ' · ' + delta(measured.durationS, mins));
      } else if (coords && state.activeRoute?.geometry?.length > 1 && place.id !== activeDestination().id) {
        const hit = nearRoute(coords, state.activeRoute.geometry);
        if (hit && hit.offsetM <= 600) lines.push('A ' + m(hit.offsetM) + ' del trazado elegido (no es el desvío a pie)');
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
      const kind = placeKind(place);
      const isDestination = place.id === activeDestination().id;
      const heading = element('h2', place.title);
      heading.tabIndex = -1;
      const close = iconButton('close', '', closePreview, 'map-preview-close');
      close.setAttribute('aria-label', 'Cerrar vista previa');
      const eyebrow = element('p', [kindLabels[kind], place.neighborhood, isDestination && 'Destino actual'].filter(Boolean).join(' · '), 'eyebrow');
      const header = element('div', '', 'map-preview-head');
      const words = element('div');
      words.append(eyebrow, heading);
      header.append(pinBadge(kind), words, close);
      const photo = photoFor(place);
      const summary = usefulSummary(place);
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
      const moment = contextNow();
      const status = moment ? availability(place, moment).label : '';
      for (const line of [place.address, ...relationLines(place, coords), when, status, observationTime(place),
        !coords && 'Sin punto en el mapa: se llega por la dirección.']) {
        if (line) facts.append(element('li', line));
      }
      const actions = element('div', '', 'actions map-preview-actions');
      if (!isDestination) {
        actions.append(action('Ir', () => {
          closePreview();
          chooseDestination(place.id);
          sheet.scrollIntoView({ block: 'nearest' });
          routeList.querySelector('button')?.focus({ preventScroll: true });
        }, 'button primary'));
        if (stopIds().includes(place.id)) actions.append(action('Quitar parada', () => removeStop(place.id), 'button'));
        else if (place.id !== activeOrigin().id) actions.append(action('Agregar parada', () => addStop(place), 'button'));
      }
      actions.append(action('Descubrir', () => open(place.id), isDestination ? 'button primary' : 'button'));
      const keep = action(isFavorite(place) ? 'Guardado ✓' : 'Guardar', () => {
        toggleFavorite(place);
        drawPreview();
        preview.querySelector('[data-save]')?.focus({ preventScroll: true });
      }, 'button');
      keep.dataset.save = '';
      keep.setAttribute('aria-pressed', String(isFavorite(place)));
      actions.append(keep);
      preview.replaceChildren(header, reason, facts, actions);
      if (!isDestination && coords) preview.append(element('p', 'Agregar parada puede consultar a FOSSGIS con la partida, la parada y el destino.', 'muted map-preview-note'));
      preview.hidden = false;
      stage.classList.add('previewing');
    }

    /* ---------- Paradas ---------- */
    let selectedStops = [];
    const stopIds = () => [...new Set([...selectedStops, memory.stop].filter(Boolean))];

    function removeStop(id) {
      if (memory.stop === id) memory.stop = null;
      if (selectedStops.includes(id)) {
        selectedRouteId = routeRequestOptions?.find(option => !option.stop_ids.length)?.id
          ?? liveRoutes.find(option => !option.stop_ids.length)?.id ?? null;
        if (selectedRouteId && !selectedRouteId.startsWith('live.')) state.walkingRoute = selectedRouteId;
        else delete state.walkingRoute;
        save();
      }
      routeStatus.textContent = 'Parada quitada.';
      update();
      if (memory.selected) drawPreview();
    }

    function pickRoute(id, live) {
      selectedRouteId = id;
      memory.stop = null;
      if (!live) {
        state.walkingRoute = id;
        save();
        record('seleccionar', id);
      }
      const session = routeSessions.get(state);
      if (session) session.selected = id;
    }

    async function addStop(place) {
      const options = [...(routeRequestOptions || []), ...liveRoutes];
      const known = options.find(option => option.stop_ids.length === 1 && placeFor(option.stop_ids[0])?.id === place.id);
      closePreview();
      sheet.scrollIntoView({ block: 'nearest' });
      if (known) {
        pickRoute(known.id, known.live);
        routeStatus.textContent = 'Parada agregada: ' + place.title + '.';
        update();
        return;
      }
      const origin = { ...activeOrigin() };
      const destinationId = activeDestination().id;
      const destination = mapCoordinates(activeDestination(), walking?.access);
      const stop = mapCoordinates(place, walking?.access);
      const fallback = message => {
        memory.stop = place.id;
        update({ keepView: true });
        routeStatus.textContent = message;
      };
      if (!destination || !stop || !navigator.onLine || routing || performance.now() - lastNetworkRequest < walkingRequestInterval) {
        fallback('Parada sumada a Google Maps: ' + place.title + '. El trazado del paseo no la incluye todavía.');
        return;
      }
      lastNetworkRequest = performance.now();
      const request = ++routingRequest;
      routing = true;
      online.disabled = compare.disabled = true;
      routeStatus.textContent = 'Calculando el camino con la parada…';
      try {
        const [via] = await fetchWalkingOptions([origin, stop, destination], false);
        if (!isCurrent() || request !== routingRequest) return;
        routing = false;
        const route = {
          id: 'live.' + (++liveSequence) + '.stop', origin_id: origin.id ?? null, title: 'Con parada: ' + place.title,
          live: true, stop_ids: [place.id], distance_m: via.distanceM, duration_seconds: via.durationS, geometry: via.geometry,
        };
        liveRoutes = [...liveRoutes.filter(option => !option.stop_ids.length), route];
        selectedRouteId = route.id;
        memory.stop = null;
        routeSessions.set(state, { destinationId, routes: liveRoutes, detours: measuredDetours, selected: route.id });
        routeStatus.textContent = 'Parada agregada: ' + place.title + '.';
        update();
      } catch {
        if (!isCurrent() || request !== routingRequest) return;
        routing = false;
        fallback('La red peatonal no respondió. ' + place.title + ' queda como parada en Google Maps.');
      }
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
      memory.stop = null;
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
      for (const line of alternatives) {
        leaflet.polyline(line.map(toLeaflet), { className: 'ofdm-route-alt', weight: 3, interactive: false }).addTo(routeLayer);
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
          const group = clusters.find(cluster => cluster.pixel.distanceTo(pixel) < 44);
          if (group) group.entries.push(entry);
          else clusters.push({ pixel, entries: [entry] });
        }
        for (const { entries } of clusters) {
          const [first] = entries;
          if (entries.length === 1 || first.place.id === memory.selected) {
            const badge = pinBadge(placeKind(first.place));
            if (first.offset != null) badge.classList.add('on-route');
            if (first.place.id === memory.selected) badge.classList.add('selected');
            marker(first.coords, `${first.place.title} · ${kindLabels[placeKind(first.place)]}`, badge, 36, first.place.id, pinLayer);
          } else {
            const badge = pinBadge('cluster', String(entries.length));
            if (entries.some(entry => entry.offset != null)) badge.classList.add('on-route');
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
      onContextChange('route');
    }

    const lineOf = option => option.live ? option.geometry
      : option.geometry.coordinates.map(([x, y]) => point(y, x));

    const curiosities = publicPoints.filter(place => !place.date && matchesKind(place, 'curiosidades') || !place.date && ['arte', 'arquitectura'].includes(placeKind(place)))
      .map(place => ({ place, coords: mapCoordinates(place) })).filter(entry => entry.coords);
    const countNear = line => curiosities.filter(({ coords }) => nearRoute(coords, line)?.offsetM <= 150).length;

    function routeCard(option, selected, baseline) {
      const stopTitles = option.stop_ids.map(id => placeFor(id)?.title).filter(Boolean);
      const name = option.live ? option.title : (stopTitles.length ? 'Vía ' + stopTitles.join(' y ') : 'Directa guardada');
      const button = action('', () => {
        pickRoute(option.id, option.live);
        routeStatus.textContent = '';
        // Elegir un recorrido es querer verlo: la ficha rápida deja de taparlo.
        closePreview();
        update();
        routeList.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      }, 'ofdm-route-option');
      button.setAttribute('aria-pressed', String(option === selected));
      button.append(element('strong', name), ' ', element('span', km(option.distance_m) + ' · ' + mins(option.duration_seconds), 'route-measure'));
      const notes = [];
      if (baseline && option !== baseline) {
        const deltaM = option.distance_m - baseline.distance_m;
        const deltaS = option.duration_seconds - baseline.duration_seconds;
        const change = [];
        if (Math.abs(deltaM) >= 1) change.push((deltaM < 0 ? '−' : '+') + m(Math.abs(deltaM)));
        if (Math.abs(deltaS) >= 30) change.push((deltaS < 0 ? '−' : '+') + mins(Math.abs(deltaS)));
        if (change.length) notes.push(change.join(' · ') + ' vs. directa');
      }
      const near = countNear(lineOf(option));
      if (near) notes.push(near + (near === 1 ? ' mirada' : ' miradas') + ' al paso');
      if (notes.length) button.append(' ', element('span', notes.join(' · '), 'route-notes'));
      return button;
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
        routeRequestOptions = activeRouteOptions(walking?.routes || [], from, destination.id, profile);
      }
      const options = routeRequestOptions;
      const direct = options.find(option => !option.stop_ids.length);
      const allOptions = [...options, ...liveRoutes];
      const selected = allOptions.find(option => option.id === selectedRouteId) || allOptions[0];
      selectedStops = (selected?.stop_ids || []).map(id => placeFor(id)?.id).filter(Boolean);
      const stops = stopIds().map(placeFor).filter(Boolean);
      publishRoute(selected, options, destination.id);
      const geometry = state.activeRoute?.geometry;

      const routeDestination = destination.id === garden.id
        ? (walking?.access?.address || garden.address)
        : destination.address;
      selector.select.value = destination.id;
      destinationSummary.textContent = [destination.title, routeDestination, destination.neighborhood, destination.date].filter(Boolean).join(' · ');
      saveDestination.textContent = isFavorite(destination) ? 'Guardado ✓' : 'Guardar';
      saveDestination.setAttribute('aria-pressed', String(isFavorite(destination)));
      maps.href = walkingDirections(origin, destination, stops, walking?.access);
      routeExplanation.textContent = options.length
        ? 'Distancia y tiempo estimados de caminata. Sumá el tiempo de cada parada.'
        : 'Las rutas guardadas conectan Plaza Primero de Mayo con la entrada del Jardín Botánico.';
      if (options.length && profile === 'libros') {
        routeExplanation.textContent = 'Todavía no hay un desvío de librerías verificado para este tramo. Podés comparar las rutas guardadas.';
      }
      routeEmpty.textContent = allOptions.length ? ''
        : destinationCoords ? 'Sin trazado guardado para este tramo. Podés consultarlo en línea o abrir Google Maps.'
          : 'Este destino todavía no tiene punto en el mapa. Google Maps lo busca por la dirección.';
      routeEmpty.hidden = Boolean(allOptions.length);
      if (!movement) {
        routeList.replaceChildren(...allOptions.map(option => routeCard(option, selected, option.live ? (direct ?? liveRoutes.find(route => !route.stop_ids.length)) : direct)));
        const pressed = routeList.querySelector('[aria-pressed="true"]');
        if (pressed) routeList.scrollLeft = Math.max(0, pressed.offsetLeft - routeList.offsetLeft - 8);
      }
      extraStop.replaceChildren(...stops.map(stop => {
        const chip = action('Quitar parada: ' + stop.title, () => removeStop(stop.id), 'chip');
        return chip;
      }));
      extraStop.hidden = !stops.length;
      online.disabled = routing || !destinationCoords || distance(origin, destinationCoords) < 15;
      online.hidden = !destinationCoords;
      online.classList.toggle('primary', !allOptions.length && Boolean(destinationCoords));
      maps.classList.toggle('primary', Boolean(allOptions.length) || !destinationCoords);
      onlineHint.textContent = destinationCoords ? 'FOSSGIS recibe y registra las coordenadas de partida y destino al consultar.'
        : 'Google Maps recibe la dirección del destino.';

      const onRoute = geometry?.length > 1;
      const progress = onRoute ? nearRoute(origin, geometry) : null;
      const passed = progress?.offsetM < 300 ? progress.alongM : 0;
      const stopSet = new Set(stops.map(stop => stop.id));
      tripOrigin.replaceChildren(pinBadge(origin.kind === 'gps' ? 'gps' : 'origin', origin.kind === 'gps' ? '' : 'A'), element('span', 'Cambiar partida: ', 'sr-only'), element('span', origin.label));
      tripEnd.replaceChildren(pinBadge('destination', 'B'), element('span', 'Cambiar destino: ', 'sr-only'), element('span', destination.title));
      for (const chip of chipButtons) chip.setAttribute('aria-pressed', String(chip.dataset.kind === category));
      const pins = publicPoints.flatMap(place => {
        const coords = mapCoordinates(place, walking?.access);
        if (!coords || place.id === destination.id || place.id === origin.id || place.id === plaza.id || stopSet.has(place.id)) return [];
        if (!matchesKind(place, category) && place.id !== memory.selected) return [];
        const projected = onRoute ? nearRoute(coords, geometry) : null;
        const offset = projected?.alongM >= passed - 100 && projected.offsetM <= 230 ? projected.offsetM : null;
        return [{ place, coords, offset, separation: distance(origin, coords) }];
      }).sort((a, b) => (a.offset ?? Infinity) - (b.offset ?? Infinity) || a.separation - b.separation);
      if (!movement || !pointsList.contains(document.activeElement)) {
        const discoveries = pins.some(pin => pin.offset != null);
        listTitle.textContent = discoveries ? 'Descubrimientos cerca del recorrido' : 'Puntos en el entorno';
        listExplanation.textContent = discoveries ? 'Distancia al trazado para los puntos de paso y en línea recta para los demás.' : 'Distancias en línea recta desde el punto de partida.';
        pointsList.replaceChildren(...pins.slice(0, memory.moreNearby ? 20 : 5).map(({ place, separation, offset }) => {
          const row = element('li');
          const button = action('', () => selectPlace(place.id, { pan: true, focus: true }), 'map-point-row');
          const words = element('span', '', 'map-result-text');
          words.append(element('strong', place.title), ' ', element('span', offset != null ? 'a ' + m(offset) + ' del trazado' : distanceLabel(separation) + ' en línea recta'));
          button.append(pinBadge(placeKind(place)), words);
          row.append(button);
          return row;
        }));
        if (!pins.length) pointsList.append(element('li', 'Todavía no hay puntos cartográficos en esta categoría.'));
        moreNearby.hidden = pins.length <= 5;
        moreNearby.textContent = memory.moreNearby ? 'Ver menos' : 'Ver más puntos';
      }
      if (!movement) refreshDetourCandidates(origin, destination, geometry);
      const alternatives = movement ? [] : allOptions.filter(option => option !== selected).map(lineOf);
      showMap(origin, destination, geometry, pins, stops, alternatives, !movement && !keepView);
      if (movement && centerOnNextFix && origin.kind === 'gps') {
        centerOnNextFix = false;
        activeMap?.setView(toLeaflet(origin), 16, { animate: false });
      }
      if (memory.selected && !preview.contains(document.activeElement)) drawPreview();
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
        const found = await fetchWalkingChoices(requestOrigin, destination);
        if (!isCurrent() || request !== routingRequest) return;
        routing = false;
        const sequence = ++liveSequence;
        liveRoutes = found.map((result, index) => ({
          id: 'live.' + sequence + '.' + index,
          origin_id: requestOrigin.id ?? null,
          title: index > 0 ? 'Alternativa en línea ' + index : 'Directa en línea',
          live: true,
          stop_ids: [],
          distance_m: result.distanceM,
          duration_seconds: result.durationS,
          geometry: result.geometry,
        }));
        selectedRouteId = liveRoutes[0].id;
        memory.stop = null;
        routeSessions.set(state, { destinationId, routes: liveRoutes, detours: measuredDetours, selected: selectedRouteId });
        update();
        routeStatus.textContent = liveRoutes.length > 1
          ? 'El servicio devolvió ' + liveRoutes.length + ' recorridos a pie.'
          : 'El servicio devolvió un recorrido directo.';
      } catch {
        if (!isCurrent() || request !== routingRequest) return;
        routing = false;
        update({ keepView: true });
        routeStatus.textContent = routeRequestOptions?.length
          ? 'El servicio no respondió. Podés usar las rutas guardadas o abrir Google Maps.'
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
      } else updateLocation();
    });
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
