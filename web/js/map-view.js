import { distance, nearRoute, point } from './geometry.js';
import { gpsLocation } from './location-tracking.js';
import { browserStore, createLastPosition } from './storage.js';
import { routeFromOSRM } from './routing.js';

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
const categories = { all: 'Todos los puntos', curiosidades: 'Curiosidades', comercios: 'Comercios', eventos: 'Eventos', arte: 'Arte y arquitectura' };
const pinStyles = {
  origin: ['A', 'Partida'], gps: ['◎', 'Estás acá'], destination: ['B', 'Destino'],
  stop: ['★','Parada'], discovery: ['✦','En el recorrido'],
  curiosidades: ['◆','Curiosidad'], comercios: ['■','Comercio'],
  eventos: ['●','Agenda'], arte: ['▲','Arte'], all: ['·','Lugar'],
};

function pinBadge(kind) {
  const badge=element('span',pinStyles[kind][0],`map-pin pin-${kind}`);
  badge.setAttribute('aria-hidden','true');
  return badge;
}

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

function categoryMatches(item, category) {
  if (category === 'all') return true;
  if (category === 'eventos') return Boolean(item.date);
  const tags = normalize([item.id, ...(item.categories || [])].join(' '));
  if (category === 'comercios') return /comercial|commercial|helader|librer|fiambr|gourmet|gastrono|aliment|cafe|restaur/.test(tags);
  if (category === 'arte') return /arquitectura|museo|escultur|monumento|arte/.test(tags);
  return !item.date && /curios|curiosidad|inadvertida|observacion|pasaje|monumento|insolito|patrimonio/.test(tags);
}

function locationAge(at) {
  if (!Number.isFinite(at)) return '';
  const elapsed = Math.max(0, Math.floor((Date.now() - at) / 60_000));
  if (elapsed < 1) return 'hace menos de 1 min';
  if (elapsed < 60) return 'hace ' + elapsed + ' min';
  const hours = Math.floor(elapsed / 60);
  return 'hace ' + hours + ' h' + (elapsed % 60 ? ' ' + (elapsed % 60) + ' min' : '');
}

export function createMapView({ data, walking: initialWalking, state, save, open, record, notify,
    tracking, onContextChange = () => {} }) {
  const places = new Map([plaza, garden, ...(data.places || []), ...(data.events || [])].map(entry => [entry.id, entry]));
  const publicPoints = [...places.values()].sort((a, b) => collator.compare(a.title, b.title));
  const aliases = new Map(publicPoints.flatMap(item => (item.alias_ids || []).map(alias => [alias, item])));
  const placeFor = id => places.get(id) || aliases.get(id);
  const last = createLastPosition(browserStore, namespace);
  let walking = initialWalking;
  let walkingPromise;
  let activeMap;
  let layer;
  let unsubscribeTracking;
  let stopNetworkUpdates;
  let category = Object.hasOwn(categories, state.mapCategory) ? state.mapCategory : 'all';
  let profile = Object.hasOwn(profiles, state.walkingProfile) ? state.walkingProfile : 'directo';
  let selectedRouteId = state.activeRoute?.id ?? state.walkingRoute;
  const rememberedRoutes = routeSessions.get(state);
  const compatibleSession = rememberedRoutes?.destinationId === (state.destination ?? garden.id);
  if (rememberedRoutes && !compatibleSession) routeSessions.delete(state);
  let liveRoutes = compatibleSession ? rememberedRoutes.routes : [];
  let measuredDetours = compatibleSession ? rememberedRoutes.detours : Object.create(null);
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
    layer = null;
  }

  function render(container, shortcut) {
    destroy();
    const current = generation;
    const activeOrigin = () => state.location || { ...mapCoordinates(plaza), label: plaza.title, kind: 'public', id: plaza.id };
    const activeDestination = () => placeFor(state.destination) || places.get(garden.id);
    const isCurrent = () => current === generation;

    const title = element('h1', 'Mapa');
    const controls = element('div', '', 'ofdm-map-controls');
    const originPanel = element('section', '', 'panel');
    const originHeading=element('h2', 'Punto de partida');
    originHeading.tabIndex=-1;
    originPanel.append(originHeading);
    const originSummary = element('p', '', 'ofdm-map-location');
    const originError = element('p', '', 'muted');
    originError.setAttribute('role', 'status');
    const originActions = element('div', '', 'actions');

    const rememberLabel = element('label', '', 'ofdm-map-check');
    const remember = element('input');
    remember.type = 'checkbox';
    rememberLabel.append(remember, ' Recordar la última posición aproximada por 24 h');
    const gps = action('Usar mi ubicación', locate);
    const track = action('Seguir mi ubicación', () => {
      if (tracking.snapshot().enabled) tracking.stop();
      else {
        locationRequest += 1;
        originError.textContent = '';
        tracking.start({ remember: remember.checked });
      }
    }, 'ofdm-map-follow');
    track.hidden = !tracking;
    track.setAttribute('aria-pressed', 'false');
    const trackingStatus = element('p', '', 'muted ofdm-map-hint');
    remember.checked = tracking?.snapshot().remember ?? false;
    remember.addEventListener('change', () => tracking?.setRemember(remember.checked));
    const recover = action('Recuperar última ubicación', () => {
      const saved = savedPosition();
      if (!saved) {
        updateLocation();
        return;
      }
      setOrigin({ ...saved, kind: 'saved', label: 'Última ubicación aproximada' });
    });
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
    });
    const reset = action('Usar Plaza Primero de Mayo', () => setOrigin(null));
    originActions.append(gps, track, reset, recover, forget);
    originPanel.append(originSummary, originActions, trackingStatus, rememberLabel, originError);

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
    const apply = element('button', 'Aplicar coordenadas');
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
    originPanel.append(manual);

    const destinationPanel = element('section', '', 'panel ofdm-map-destination');
    const destinationHeading=element('h2', 'Destino');
    destinationHeading.tabIndex=-1;
    destinationPanel.append(destinationHeading);
    const selector = selectField(
      'Elegí un destino',
      publicPoints.filter(place => place.id !== plaza.id).map(place => [place.id, place.title + (place.neighborhood ? ' · ' + place.neighborhood : '')]),
      activeDestination().id,
      id => {
        state.destination = id;
        resetRoutes();
        save();
        record('cambiar-destino', id);
        update();
        onContextChange('destination');
        notify('Destino: ' + activeDestination().title);
      },
    );
    const destinationSummary = element('p', '', 'muted');
    const destinationActions = element('div', '', 'actions');
    const details = action('Ver ficha', () => open(activeDestination().id));
    const maps = link('Abrir Google Maps', '', 'button primary');
    destinationActions.append(details, maps);
    const transfer = element('p', 'Google Maps recibe la ubicación de partida, el destino y las paradas seleccionadas.', 'muted ofdm-map-hint');
    destinationPanel.append(selector.field, destinationSummary, destinationActions, transfer);
    controls.append(originPanel, destinationPanel);

    const mapPanel = element('section', '', 'ofdm-map-panel section');
    const pointFilter = selectField('Puntos en el mapa', Object.entries(categories), category, value => {
      category = value;
      state.mapCategory = value;
      save();
      update();
    });
    const mapElement = element('div', '', 'ofdm-map-canvas');
    mapElement.setAttribute('role', 'region');
    mapElement.setAttribute('aria-label', 'Mapa de recorridos y puntos');
    const tileAttribution = link('© OpenStreetMap contributors · ODbL', 'https://www.openstreetmap.org/copyright');
    const caption = element('div', '', 'ofdm-map-caption muted');
    const mapMode = element('span', 'Mapa esquemático · Norte arriba');
    const credit = element('span', '', 'ofdm-map-credit');
    credit.append(tileAttribution, link('Avisar de un error en el mapa', 'https://www.openstreetmap.org/fixthemap'));
    caption.append(mapMode, credit);
    const showStreets = action('Ver calles en línea', toggleStreets,'button primary');
    showStreets.setAttribute('aria-pressed','false');
    const tileHint = element('span', 'OpenStreetMap recibe el área que estás viendo.', 'muted ofdm-map-hint');
    const tileActions = element('div', '', 'actions ofdm-map-tiles');
    tileActions.append(showStreets, tileHint);
    const routeStrip=element('div','','map-trip');
    const routeOrigin=element('div','','map-trip-point');
    const routeEnd=element('div','','map-trip-point');
    routeStrip.append(routeOrigin,routeEnd);
    const legend=element('details','','map-legend');
    const symbols=element('ul');
    for (const kind of ['gps','discovery','stop','curiosidades','comercios','eventos','arte']) {
      const item=element('li');
      item.append(pinBadge(kind),pinStyles[kind][1]);
      symbols.append(item);
    }
    legend.append(element('summary','Referencias del mapa'),symbols);
    mapPanel.append(tileActions,mapElement,routeStrip,caption,legend,pointFilter.field);

    const routePanel = element('section', '', 'panel ofdm-route-panel section');
    routePanel.append(element('h2', 'Recorridos a pie'));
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
    const routeList = element('div', '', 'ofdm-route-options');
    const routeStatus = element('p', '', 'muted');
    routeStatus.setAttribute('role', 'status');
    const online = action('Consultar ruta a pie en línea', getLiveRoute);
    const onlineHint = element('p', '', 'muted ofdm-map-hint');
    const detourPanel = element('details', '', 'ofdm-map-detour');
    const detourSelector = selectField('Punto para la parada', [], '', () => {
      detourStatus.textContent = '';
      compare.disabled = routing || !detourSelector.select.value;
    });
    const compare = action('Comparar este desvío en línea', getDetour);
    const detourStatus = element('p', '', 'muted');
    detourStatus.setAttribute('role', 'status');
    detourPanel.append(element('summary', '¿Cuánto suma pasar por un punto?'), detourSelector.field, compare, detourStatus,
      element('p', 'FOSSGIS recibe el origen, el destino y el punto elegido. La comparación usa la ruta directa a pie y el camino pasando por el punto.', 'muted ofdm-map-hint'));
    routePanel.append(routeFilter.field, routeExplanation, routeList, routeStatus, online, onlineHint, detourPanel);

    const nearby = element('section', '', 'section');
    const listTitle = element('h2', 'Puntos en el entorno');
    const listExplanation = element('p', 'Distancias en línea recta desde el punto de partida.', 'muted');
    const pointsList = element('ul', '', 'ofdm-point-list');
    nearby.append(listTitle, listExplanation, pointsList);

    container.replaceChildren(title, mapPanel, controls, routePanel, nearby);
    let drawPins;
    let pinLayer;
    const leaflet = globalThis.L;
    if (leaflet) {
      activeMap = leaflet.map(mapElement, { scrollWheelZoom: false, zoomAnimation: false, tapHold: false, attributionControl: false, zoomSnap: .5 });
      leaflet.control.scale({ imperial: false, maxWidth: 95 }).addTo(activeMap);
      layer = leaflet.layerGroup().addTo(activeMap);
      pinLayer = leaflet.layerGroup().addTo(activeMap);
      activeMap.on('moveend',()=>drawPins?.());
    } else {
      mapElement.hidden = true;
      tileActions.hidden = true;
    }

    let routeRequestOptions = null;
    let tileLayer;
    function updateStreetButton() {
      if (!navigator.onLine) hideStreets();
      showStreets.disabled=!navigator.onLine;
      tileHint.textContent=navigator.onLine?'OpenStreetMap recibe el área visible.':'Sin conexión · mapa esquemático disponible.';
    }
    addEventListener('online',updateStreetButton);
    addEventListener('offline',updateStreetButton);
    stopNetworkUpdates=()=>{
      removeEventListener('online',updateStreetButton);
      removeEventListener('offline',updateStreetButton);
    };
    updateStreetButton();

    function hideStreets() {
      tileLayer?.remove();
      tileLayer = null;
      showStreets.textContent = 'Ver calles en línea';
      showStreets.setAttribute('aria-pressed','false');
      mapMode.textContent = 'Mapa esquemático · Norte arriba';
    }

    function toggleStreets() {
      if (tileLayer) {
        hideStreets();
        return;
      }
      const base = leaflet.tileLayer(streetTiles, { maxZoom: 19, keepBuffer: 1 });
      base.on('tileerror', () => {
        if (base !== tileLayer || !isCurrent()) return;
        mapMode.textContent = 'Algunas calles no están disponibles en línea.';
      });
      tileLayer = base;
      tileLayer.addTo(activeMap);
      showStreets.textContent = 'Volver al mapa esquemático';
      showStreets.setAttribute('aria-pressed','true');
      mapMode.textContent = 'Calles de OpenStreetMap · Norte arriba';
    }

    function resetRoutes() {
      selectedRouteId = null;
      delete state.walkingRoute;
      delete state.activeRoute;
      liveRoutes = [];
      measuredDetours = Object.create(null);
      routeSessions.delete(state);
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
      gps.disabled = !globalThis.isSecureContext || !navigator.geolocation || Boolean(status?.enabled);
      track.disabled = !globalThis.isSecureContext || !status?.available;
      track.setAttribute('aria-pressed', String(Boolean(status?.enabled)));
      track.textContent = status?.enabled ? 'Dejar de seguir mi ubicación' : 'Seguir mi ubicación';
      trackingStatus.textContent = status?.error || (status?.paused ? 'Seguimiento pausado mientras la página está oculta.'
        : status?.waiting ? 'Buscando una señal de GPS…'
        : status?.enabled ? 'Seguimiento activo mientras usás el paseo.' : '');
      remember.checked = status?.remember ?? remember.checked;
      if (track.hidden) trackingStatus.hidden = true;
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

    function locate() {
      if (!globalThis.isSecureContext || !navigator.geolocation) return;
      const requestId = ++locationRequest;
      gps.disabled = true;
      originError.textContent = 'Buscando tu ubicación…';
      navigator.geolocation.getCurrentPosition(position => {
        if (!isCurrent() || requestId !== locationRequest) return;
        const fix = gpsLocation(position);
        const message = fix.accuracy > 400 ? 'El GPS devolvió una ubicación imprecisa.' : '';
        setOrigin(fix, message);
      }, error => {
        if (!isCurrent() || requestId !== locationRequest) return;
        gps.disabled = false;
        originError.textContent = error.code === 1
          ? 'Permiso de ubicación denegado. Podés elegir un punto manualmente.'
          : 'No se pudo obtener la ubicación. Podés elegir un punto manualmente.';
      }, { enableHighAccuracy: false, maximumAge: 30_000, timeout: 10_000 });
    }

    function showMap(origin, destination, geometry, pins, stops, movement) {
      if (!activeMap) return;
      layer.clearLayers();
      const drawn = [];
      if (geometry?.length > 1) {
        const path = leaflet.polyline(geometry.map(toLeaflet), { className: 'ofdm-route-line', weight: 5, interactive: false });
        path.addTo(layer);
        drawn.push(...geometry.map(toLeaflet));
      }
      function marker(location, title, kind, id, target=layer) {
        const size=['origin','gps','destination','stop'].includes(kind) ? 26 : kind==='discovery' ? 22 : 16;
        const pin=leaflet.marker(toLeaflet(location),{
          icon:leaflet.divIcon({className:'map-pin-wrapper',html:pinBadge(kind),iconSize:[size,size]}),
          keyboard:false,interactive:Boolean(id),zIndexOffset:size*10,
        });
        pin.bindTooltip(element('span',title));
        if (id) pin.on('click',()=>open(id));
        pin.addTo(target);
        return pin;
      }
      const anchors=[origin];
      const destinationPoint=mapCoordinates(destination,walking?.access);
      if (destinationPoint) anchors.push(destinationPoint);
      const stopPoints=stops.map(stop=>({stop,coords:mapCoordinates(stop,walking?.access)})).filter(entry=>entry.coords);
      anchors.push(...stopPoints.map(entry=>entry.coords));
      drawPins=()=>{
        pinLayer.clearLayers();
        const occupied=anchors.map(coords=>activeMap.latLngToContainerPoint(toLeaflet(coords)));
        const size=activeMap.getSize();
        const spacing=category==='all' ? 27 : 18;
        for (const {place,coords,kind} of pins) {
          const pixel=activeMap.latLngToContainerPoint(toLeaflet(coords));
          if (pixel.x<5 || pixel.y<5 || pixel.x>size.x-5 || pixel.y>size.y-5) continue;
          if (occupied.some(other=>pixel.distanceTo(other)<spacing)) continue;
          occupied.push(pixel);
          marker(coords,place.title,kind,place.id,pinLayer);
        }
      };
      for (const {stop,coords} of stopPoints) marker(coords,stop.title,'stop',stop.id);
      marker(origin,origin.label,origin.kind==='gps'?'gps':'origin');
      drawn.push(toLeaflet(origin));
      if (destinationPoint) {
        marker(destinationPoint,destination.title,'destination');
        drawn.push(toLeaflet(destinationPoint));
      }
      if (!movement) {
        if (drawn.length===1) drawn.push(...pins.slice(0,5).map(({coords})=>toLeaflet(coords)));
        if (drawn.length>1) activeMap.fitBounds(drawn,{animate:false,maxZoom:16,padding:[20,20]});
        else activeMap.setView(toLeaflet(origin),15,{animate:false});
      }
      drawPins();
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

    function update({ movement = false } = {}) {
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
      const stops = (selected?.stop_ids || []).map(placeFor).filter(Boolean);
      publishRoute(selected, options, destination.id);
      const geometry = state.activeRoute?.geometry;

      const routeDestination = destination.id === garden.id
        ? (walking?.access?.address || garden.address)
        : destination.address;
      destinationSummary.textContent = [routeDestination, destination.neighborhood, destination.date].filter(Boolean).join(' · ');
      maps.href = walkingDirections(origin, destination, stops, walking?.access);
      routeExplanation.textContent = options.length
        ? 'Compará distancia y tiempo estimados. Sumá el tiempo de cada parada.'
        : 'Las rutas guardadas conectan Plaza Primero de Mayo con la entrada del Jardín Botánico.';
      if (options.length && profile === 'libros') {
        routeExplanation.textContent = 'Todavía no hay un desvío de librerías verificado para este tramo. Podés comparar las rutas guardadas.';
      }
      if (!movement) routeList.replaceChildren(...allOptions.map(option => {
        const stopTitles = option.stop_ids.map(id => placeFor(id)?.title).filter(Boolean);
        const title = option.live ? option.title : (stopTitles.length ? 'Vía ' + stopTitles.join(' y ') : 'Directa guardada');
        const summary = [km(option.distance_m), mins(option.duration_seconds)];
        const baseline = option.live ? liveRoutes[0] : direct;
        if (baseline && option !== baseline) {
          const deltaM = option.distance_m - baseline.distance_m;
          const deltaS = option.duration_seconds - baseline.duration_seconds;
          if (Math.abs(deltaM) >= 1) summary.push((deltaM < 0 ? '−' : '+') + m(Math.abs(deltaM)));
          if (Math.abs(deltaS) >= 30) summary.push((deltaS < 0 ? '−' : '+') + mins(Math.abs(deltaS)));
        }
        const button = action(title + ' · ' + summary.join(' · '), () => {
          selectedRouteId = option.id;
          if (!option.live) {
            state.walkingRoute = option.id;
            save();
            record('seleccionar', option.id);
          }
          routeStatus.textContent = '';
          update();
          routeList.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
        }, 'ofdm-route-option');
        button.setAttribute('aria-pressed', String(option === selected));
        return button;
      }));
      online.disabled = routing || !destinationCoords || distance(origin, destinationCoords) < 15;
      onlineHint.textContent = destinationCoords ? 'FOSSGIS recibe y registra las coordenadas de partida y destino al consultar.'
        : 'Para este destino hay una dirección para Maps. Su posición cartográfica está pendiente.';

      const onRoute=geometry?.length>1;
      const progress=onRoute ? nearRoute(origin,geometry) : null;
      const passed=progress?.offsetM<300 ? progress.alongM : 0;
      const stopIds=new Set(stops.map(stop=>stop.id));
      routeOrigin.replaceChildren(pinBadge(origin.kind==='gps'?'gps':'origin'),element('span',origin.label));
      routeEnd.replaceChildren(pinBadge('destination'),element('span',destination.title));
      const pins = publicPoints.flatMap(place => {
        const coords = mapCoordinates(place, walking?.access);
        if (!coords || !categoryMatches(place,category) || place.id===destination.id || place.id===origin.id
          || stopIds.has(place.id)) return [];
        const projected=onRoute ? nearRoute(coords,geometry) : null;
        const offset=projected?.alongM>=passed-100 && projected.offsetM<=230 ? projected.offsetM : null;
        const kind=offset!=null ? 'discovery' :
          ['eventos','comercios','arte','curiosidades'].find(type=>categoryMatches(place,type)) ?? 'all';
        return [{place,coords,kind,offset,separation:distance(origin,coords)}];
      }).sort((a,b)=>(a.offset ?? Infinity)-(b.offset ?? Infinity) || a.separation-b.separation);
      if (!movement || !pointsList.contains(document.activeElement)) {
        const discoveries=pins.some(pin=>pin.offset!=null);
        listTitle.textContent=discoveries?'Descubrimientos cerca del recorrido':'Puntos en el entorno';
        listExplanation.textContent=discoveries?'Distancia al trazado para los puntos de paso y en línea recta para los demás.':'Distancias en línea recta desde el punto de partida.';
        pointsList.replaceChildren(...pins.slice(0, 6).map(({ place, separation, offset, kind }) => {
          const row = element('li');
          const button = action(place.title, () => open(place.id));
          button.prepend(pinBadge(kind));
          row.append(button, element('span', offset!=null ? m(offset)+' del trazado' : separation>=1000 ? km(separation) : m(separation), 'muted'));
          return row;
        }));
        if (!pins.length) pointsList.append(element('li', 'Todavía no hay puntos cartográficos en esta categoría.'));
      }
      if (!movement) refreshDetourCandidates(origin, destination, geometry);
      showMap(origin, destination, geometry, pins, stops, movement);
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
      const optionFor = (id, title) => {
        const option = element('option', title);
        option.value = id;
        return option;
      };
      const preferredCandidate = candidates.find(item => item.place.id === preferred);
      if (preferredCandidate && !first.includes(preferredCandidate)) first.push(preferredCandidate);
      detourSelector.select.replaceChildren(optionFor('', 'Elegí un punto próximo'), ...first.map(({ place }) => optionFor(place.id, place.title)));
      detourSelector.select.value = preferredCandidate?.place.id ?? '';
      compare.disabled = routing || !detourSelector.select.value;
      if (requested) {
        detourPanel.open = true;
        delete state.detourCandidateId;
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
          routeSessions.set(state, { destinationId: active.destinationId, routes: liveRoutes, detours: measuredDetours });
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
          update();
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
        const results = await fetchWalkingChoices(requestOrigin, destination);
        if (!isCurrent() || request !== routingRequest) return;
        routing = false;
        const sequence = ++liveSequence;
        liveRoutes = results.map((result, index) => ({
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
        routeSessions.set(state, { destinationId, routes: liveRoutes, detours: measuredDetours });
        update();
        routeStatus.textContent = liveRoutes.length > 1
          ? 'El servicio devolvió ' + liveRoutes.length + ' recorridos a pie.'
          : 'El servicio devolvió un recorrido directo.';
      } catch {
        if (!isCurrent() || request !== routingRequest) return;
        routing = false;
        routeStatus.textContent = routeRequestOptions?.length
          ? 'El servicio no respondió. Podés usar las rutas guardadas o abrir Google Maps.'
          : 'El servicio no devolvió un recorrido. Podés abrir Google Maps o cambiar el destino.';
        update();
      }
    }

    update();
    if (shortcut==='ubicacion') originHeading.focus();
    if (shortcut==='destino') destinationHeading.focus();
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
