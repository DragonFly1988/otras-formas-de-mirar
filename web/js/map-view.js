import { distance, point } from './geometry.js';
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

export async function fetchWalkingChoices(origin, destination, fetcher = fetch) {
  const coordinates = [origin, destination].map(({ lat, lng }) => {
    const coordinate = point(lat, lng);
    return coordinate.lng + ',' + coordinate.lat;
  }).join(';');
  const url = walkingRouter + coordinates + '?overview=full&geometries=geojson&alternatives=2';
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

export function createMapView({ data, walking: initialWalking, state, save, open, record, notify }) {
  const places = new Map([plaza, garden, ...(data.places || []), ...(data.events || [])].map(entry => [entry.id, entry]));
  const publicPoints = [...places.values()].sort((a, b) => collator.compare(a.title, b.title));
  const aliases = new Map(publicPoints.flatMap(item => (item.alias_ids || []).map(alias => [alias, item])));
  const placeFor = id => places.get(id) || aliases.get(id);
  const last = createLastPosition(browserStore, namespace);
  let walking = initialWalking;
  let walkingPromise;
  let activeMap;
  let layer;
  let category = Object.hasOwn(categories, state.mapCategory) ? state.mapCategory : 'all';
  let profile = Object.hasOwn(profiles, state.walkingProfile) ? state.walkingProfile : 'directo';
  let selectedRouteId = state.walkingRoute;
  let liveRoutes = [];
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
    activeMap?.remove();
    activeMap = null;
    layer = null;
  }

  function render(container) {
    destroy();
    const current = generation;
    const activeOrigin = () => state.location || { ...mapCoordinates(plaza), label: plaza.title, kind: 'public', id: plaza.id };
    const activeDestination = () => placeFor(state.destination) || places.get(garden.id);
    const isCurrent = () => current === generation;

    const title = element('h1', 'Mapa');
    const controls = element('div', '', 'ofdm-map-controls');
    const originPanel = element('section', '', 'panel');
    originPanel.append(element('h2', 'Punto de partida'));
    const originSummary = element('p', '', 'ofdm-map-location');
    const originError = element('p', '', 'muted');
    originError.setAttribute('role', 'status');
    const originActions = element('div', '', 'actions');

    const rememberLabel = element('label', '', 'ofdm-map-check');
    const remember = element('input');
    remember.type = 'checkbox';
    rememberLabel.append(remember, ' Recordar la última posición aproximada por 24 h');
    const gps = action('Usar mi ubicación', locate);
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
        if (state.location?.kind === 'saved') setOrigin(null);
        else updateLocation();
        originError.textContent = 'Borraste la última ubicación guardada.';
      } catch {
        originError.textContent = 'El navegador impidió borrar la ubicación guardada.';
      }
    });
    const reset = action('Usar Plaza Primero de Mayo', () => setOrigin(null));
    originActions.append(gps, reset, recover, forget);
    originPanel.append(originSummary, originActions, rememberLabel, originError);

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
    destinationPanel.append(element('h2', 'Destino'));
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
    const showStreets = action('Ver calles en línea', toggleStreets);
    const tileHint = element('span', 'OpenStreetMap recibe el área que estás viendo.', 'muted ofdm-map-hint');
    const tileActions = element('div', '', 'actions ofdm-map-tiles');
    tileActions.append(showStreets, tileHint);
    mapPanel.append(mapElement, caption, tileActions, pointFilter.field);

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
    routePanel.append(routeFilter.field, routeExplanation, routeList, routeStatus, online, onlineHint);

    const nearby = element('section', '', 'section');
    const listTitle = element('h2', 'Puntos en el entorno');
    const listExplanation = element('p', 'Distancias en línea recta desde el punto de partida.', 'muted');
    const pointsList = element('ul', '', 'ofdm-point-list');
    nearby.append(listTitle, listExplanation, pointsList);

    container.replaceChildren(title, mapPanel, controls, routePanel, nearby);
    const leaflet = globalThis.L;
    if (leaflet) {
      activeMap = leaflet.map(mapElement, { scrollWheelZoom: false, zoomAnimation: false, tapHold: false, attributionControl: false });
      leaflet.control.scale({ imperial: false, maxWidth: 95 }).addTo(activeMap);
      layer = leaflet.layerGroup().addTo(activeMap);
    } else {
      mapElement.hidden = true;
      tileActions.hidden = true;
    }

    let routeRequestOptions = null;
    let tileLayer;

    function hideStreets() {
      tileLayer?.remove();
      tileLayer = null;
      showStreets.textContent = 'Ver calles en línea';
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
      mapMode.textContent = 'Calles de OpenStreetMap · Norte arriba';
    }

    function resetRoutes() {
      selectedRouteId = null;
      delete state.walkingRoute;
      liveRoutes = [];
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
      gps.disabled = !globalThis.isSecureContext || !navigator.geolocation;
    }

    function setOrigin(origin, message = '') {
      locationRequest += 1;
      originError.textContent = message;
      state.location = origin;
      if (remember.checked && origin && ['manual', 'gps'].includes(origin.kind)) {
        try {
          last.save(origin);
        } catch {
          originError.textContent = 'El navegador impidió guardar la posición.';
        }
      }
      resetRoutes();
      save();
      update();
    }

    function locate() {
      if (!globalThis.isSecureContext || !navigator.geolocation) return;
      const requestId = ++locationRequest;
      gps.disabled = true;
      originError.textContent = 'Buscando tu ubicación…';
      navigator.geolocation.getCurrentPosition(position => {
        if (!isCurrent() || requestId !== locationRequest) return;
        const { latitude, longitude, accuracy } = position.coords;
        const message = accuracy > 400 ? 'El GPS devolvió una ubicación imprecisa.' : '';
        setOrigin({
          ...point(latitude, longitude), label: 'Ubicación del dispositivo', kind: 'gps', accuracy, at: position.timestamp,
        }, message);
      }, error => {
        if (!isCurrent() || requestId !== locationRequest) return;
        gps.disabled = false;
        originError.textContent = error.code === 1
          ? 'Permiso de ubicación denegado. Podés elegir un punto manualmente.'
          : 'No se pudo obtener la ubicación. Podés elegir un punto manualmente.';
      }, { enableHighAccuracy: false, maximumAge: 30_000, timeout: 10_000 });
    }

    function showMap(origin, destination, geometry, pins, stops) {
      if (!activeMap) return;
      layer.clearLayers();
      const drawn = [];
      if (geometry?.length > 1) {
        const path = leaflet.polyline(geometry.map(toLeaflet), { className: 'ofdm-route-line', weight: 5, interactive: false });
        path.addTo(layer);
        drawn.push(...geometry.map(toLeaflet));
      }
      function marker(location, title, className, id) {
        const pin = leaflet.circleMarker(toLeaflet(location), { radius: id ? 5 : 8, className, weight: 2, fillOpacity: 1 });
        pin.bindTooltip(element('span', title));
        if (id) pin.on('click', () => open(id));
        pin.addTo(layer);
      }
      for (const { place, coords } of pins) marker(coords, place.title, 'ofdm-map-point', place.id);
      for (const stop of stops) {
        const coords = mapCoordinates(stop, walking?.access);
        if (coords) marker(coords, stop.title, 'ofdm-map-stop', stop.id);
      }
      marker(origin, origin.label, 'ofdm-map-origin');
      drawn.push(toLeaflet(origin));
      const place = mapCoordinates(destination, walking?.access);
      if (place) {
        marker(place, destination.title, 'ofdm-map-destination-pin');
        drawn.push(toLeaflet(place));
      }
      if (drawn.length === 1) drawn.push(...pins.slice(0, 5).map(({ coords }) => toLeaflet(coords)));
      if (drawn.length > 1) activeMap.fitBounds(drawn, { animate: false, maxZoom: 16, padding: [20, 20] });
      else activeMap.setView(toLeaflet(origin), 15, { animate: false });
    }

    function update() {
      updateLocation();
      const origin = activeOrigin();
      const destination = activeDestination();
      const destinationCoords = mapCoordinates(destination, walking?.access);
      const from = origin.kind === 'public' ? origin.id : null;
      if (!routeRequestOptions) {
        routeRequestOptions = activeRouteOptions(walking?.routes || [], from, destination.id, profile);
      }
      const options = routeRequestOptions;
      const direct = options.find(option => !option.stop_ids.length);
      const allOptions = [...options, ...liveRoutes];
      const selected = allOptions.find(option => option.id === selectedRouteId) || allOptions[0];
      const stops = (selected?.stop_ids || []).map(placeFor).filter(Boolean);
      const geometry = selected?.live
        ? selected.geometry : selected?.geometry.coordinates.map(([lon, latitude]) => point(latitude, lon));

      const routeDestination = destination.id === garden.id
        ? (walking?.access.address || garden.address)
        : destination.address;
      destinationSummary.textContent = [routeDestination, destination.neighborhood, destination.date].filter(Boolean).join(' · ');
      maps.href = walkingDirections(origin, destination, stops, walking?.access);
      routeExplanation.textContent = options.length
        ? 'Compará distancia y tiempo estimados. Sumá el tiempo de cada parada.'
        : 'Las rutas guardadas conectan Plaza Primero de Mayo con la entrada del Jardín Botánico.';
      if (options.length && profile === 'libros') {
        routeExplanation.textContent = 'Todavía no hay un desvío de librerías verificado para este tramo. Podés comparar las rutas guardadas.';
      }
      routeList.replaceChildren(...allOptions.map(option => {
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

      const pins = publicPoints.flatMap(place => {
        const coords = mapCoordinates(place, walking?.access);
        return coords && categoryMatches(place, category) && place.id !== destination.id && place.id !== origin.id
          ? [{ place, coords, separation: distance(origin, coords) }] : [];
      }).sort((a, b) => a.separation - b.separation);
      pointsList.replaceChildren(...pins.slice(0, 6).map(({ place, separation }) => {
        const row = element('li');
        const button = action(place.title, () => open(place.id));
        row.append(button, element('span', separation >= 1000 ? km(separation) : m(separation), 'muted'));
        return row;
      }));
      if (!pins.length) pointsList.append(element('li', 'Todavía no hay puntos cartográficos en esta categoría.'));
      showMap(origin, destination, geometry, pins, stops);
    }

    async function getLiveRoute() {
      const destination = mapCoordinates(activeDestination(), walking?.access);
      if (!destination || online.disabled || performance.now() - lastNetworkRequest < 1100) return;
      lastNetworkRequest = performance.now();
      const request = ++routingRequest;
      routing = true;
      online.disabled = true;
      routeStatus.textContent = 'Consultando la red peatonal…';
      try {
        const results = await fetchWalkingChoices(activeOrigin(), destination);
        if (!isCurrent() || request !== routingRequest) return;
        routing = false;
        liveRoutes = results.map((result, index) => ({
          id: 'live.' + index,
          title: index > 0 ? 'Alternativa en línea ' + index : 'Directa en línea',
          live: true,
          stop_ids: [],
          distance_m: result.distanceM,
          duration_seconds: result.durationS,
          geometry: result.geometry,
        }));
        selectedRouteId = liveRoutes[0].id;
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
        online.disabled = false;
      }
    }

    update();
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
