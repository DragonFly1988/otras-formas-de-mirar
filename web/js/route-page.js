import { appBase, get } from './shell.js';
import { distance, nearRoute, chooseDetours } from './geometry.js';
import { fetchPublicWalkingRoute, googleMapsURL } from './routing.js';

const status = get('route-status');
const summary = get('route-detail');
const live = get('live-route');
const options = get('options');
const optionStatus = get('options-status');
const maps = get('maps');
const locale = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const meters = value => `${locale.format(value)} m`;
const toLeaflet = ({ lat, lng }) => [lat, lng];
const L = globalThis.L;
let map;
let layer;
let sample;

function renderRoute(route, label) {
  const selected = (route.stops || []).map(id => sample.candidates.find(candidate => candidate.id === id));
  status.textContent = label;
  summary.textContent = `${meters(route.distanceM)} · ${Math.round(route.durationS / 60)} min estimados
    · Paradas: ${selected.length ? selected.map(stop => stop.title).join(', ') : 'ninguna'}.`;
  maps.href = googleMapsURL(sample.origin, sample.destination, selected);
  maps.hidden = false;
  if (!map) return;

  layer.clearLayers();
  const path = L.polyline(route.geometry.map(toLeaflet), { className: 'route-base', weight: 4, interactive: false }).addTo(layer);
  for (const endpoint of [sample.origin, sample.destination, ...sample.candidates]) {
    const isSelected = selected.includes(endpoint) || !sample.candidates.includes(endpoint);
    const name = document.createElement('span');
    name.textContent = endpoint.title;
    L.circleMarker(toLeaflet(endpoint), {
      className: isSelected ? 'route-selected' : 'route-stop', radius: 6, weight: 2, fillOpacity: 1,
    }).bindTooltip(name).addTo(layer);
  }
  map.fitBounds(path.getBounds().pad(0.15), { animate: false, maxZoom: 17 });
}

function showDistances() {
  for (const place of sample.candidates) {
    const row = document.createElement('li');
    const offset = nearRoute(place, sample.base.geometry).offsetM;
    row.textContent = `${place.title} · ${meters(distance(sample.origin, place))} desde el origen · ${meters(offset)} de la ruta base.`;
    get('distances').append(row);
  }
}

get('detours').addEventListener('submit', event => {
  event.preventDefault();
  if (!sample) return;
  const limits = { maxOffsetM: get('max-offset').valueAsNumber, maxExtraM: get('max-extra').valueAsNumber };
  const results = chooseDetours(sample.base, sample.candidates, sample.alternatives, limits);
  optionStatus.textContent = results.length ? `${results.length} opciones sobre la captura guardada.` : 'Ninguna opción cumple ambos límites.';
  options.replaceChildren(...results.map(result => {
    const row = document.createElement('li');
    const label = document.createElement('p');
    const names = result.stops.map(id => sample.candidates.find(candidate => candidate.id === id).title);
    label.textContent = `${names.join(' → ')} · ${meters(result.extraM)} adicionales en total.`;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Usar estas paradas';
    button.setAttribute('aria-description', names.join(' y '));
    button.addEventListener('click', () => renderRoute(result, 'Captura peatonal con las paradas seleccionadas.'));
    row.append(label, button);
    return row;
  }));
});

live.addEventListener('click', async () => {
  if (!sample || live.disabled) return;
  live.disabled = true;
  status.textContent = 'Consultando el servicio peatonal…';
  try {
    const route = await fetchPublicWalkingRoute(sample.origin, sample.destination);
    renderRoute(route, 'Ruta peatonal en línea.');
  } catch {
    renderRoute(sample.base, 'No se pudo consultar el servicio. Se conserva la captura peatonal.');
  } finally {
    // Give the public provider at most one request per second from this view.
    setTimeout(() => { live.disabled = false; }, 1100);
  }
});

async function init() {
  const response = await fetch(new URL('data/recorrido.json', appBase));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  sample = await response.json();
  if (L) {
    map = L.map('map', { scrollWheelZoom: false, zoomAnimation: false, attributionControl: false });
    layer = L.layerGroup().addTo(map);
  } else {
    get('map').hidden = true;
  }
  renderRoute(sample.base, 'Captura peatonal de la red OpenStreetMap.');
  showDistances();
  live.disabled = false;
  get('calculate').disabled = false;
}

init().catch(() => {
  status.textContent = 'No se pudo abrir la captura peatonal.';
});
