import { get, namespace } from './shell.js';
import { point } from './geometry.js';
import { browserStore, createLastPosition } from './storage.js';

const last = createLastPosition(browserStore, namespace);
const status = get('geo-status');
const permission = get('permission');
const storageStatus = get('storage-status');
const start = get('start');
const stop = get('stop');
const remember = get('remember');
let watchId = null;
let active = null;
let expiryTimer = null;

function syncLast() {
  clearTimeout(expiryTimer);
  let saved = null;
  try {
    saved = last.read();
  } catch {
    storageStatus.textContent = 'El navegador impide leer el almacenamiento local.';
  }
  get('restore').disabled = !saved;
  get('forget').disabled = !saved;
  if (saved) expiryTimer = setTimeout(syncLast, Math.max(0, saved.at + 86_400_000 - Date.now()));
  return saved;
}

function saveActive() {
  if (!remember.checked || !active || active.source === 'guardada') return;
  try {
    last.save(active.location);
    storageStatus.textContent = 'Posición aproximada guardada en este navegador.';
    syncLast();
  } catch {
    storageStatus.textContent = 'No se pudo guardar la posición.';
  }
}

function display(location, source, accuracy = null, at = Date.now()) {
  active = { location, source };
  const decimals = source === 'guardada' ? 3 : 5;
  const precision = accuracy === null ? '' : ` · precisión ±${Math.round(accuracy)} m`;
  const coordinates = `${location.lat.toFixed(decimals)}, ${location.lng.toFixed(decimals)}`;
  get('position').textContent = `${coordinates} · ${source}${precision} · ${new Date(at).toLocaleTimeString('es-AR')}`;
  saveActive();
}

function endWatch() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  start.disabled = !window.isSecureContext || !navigator.geolocation;
  stop.disabled = true;
}

start.addEventListener('click', () => {
  if (watchId !== null) return;
  start.disabled = true;
  stop.disabled = false;
  status.textContent = 'Esperando la ubicación del dispositivo…';
  watchId = navigator.geolocation.watchPosition(
    position => {
      if (watchId === null) return;
      const { latitude, longitude, accuracy } = position.coords;
      display(point(latitude, longitude), 'en tiempo real', accuracy, position.timestamp);
      status.textContent = 'Seguimiento activo.';
    },
    error => {
      if (watchId === null) return;
      const messages = {
        1: 'Ubicación rechazada. Revisá el permiso del sitio o ingresá coordenadas.',
        2: 'El dispositivo todavía no pudo determinar la ubicación.',
        3: 'Se agotó la espera. El seguimiento puede recibir otra lectura.',
      };
      status.textContent = messages[error.code] || 'No se pudo obtener la ubicación.';
      if (error.code === 1) endWatch();
    },
    { enableHighAccuracy: false, maximumAge: 0, timeout: 12_000 },
  );
});

stop.addEventListener('click', () => {
  endWatch();
  status.textContent = 'Seguimiento detenido.';
});
window.addEventListener('pagehide', endWatch);
window.addEventListener('storage', syncLast);
window.addEventListener('pageshow', syncLast);

get('manual').addEventListener('submit', event => {
  event.preventDefault();
  try {
    const location = point(get('lat').value.replace(',', '.'), get('lng').value.replace(',', '.'));
    endWatch();
    display(location, 'manual');
    status.textContent = 'Ubicación manual aplicada.';
  } catch (error) {
    status.textContent = error.message;
  }
});

function clearPosition() {
  try {
    last.clear();
    storageStatus.textContent = 'Posición guardada borrada.';
    if (active?.source === 'guardada') {
      active = null;
      get('position').textContent = 'Sin ubicación activa.';
    }
  } catch {
    storageStatus.textContent = 'No se pudo borrar la posición.';
  }
  syncLast();
}

remember.addEventListener('change', () => {
  if (remember.checked) saveActive();
  else clearPosition();
});
get('restore').addEventListener('click', () => {
  const saved = syncLast();
  if (!saved) return;
  endWatch();
  display(saved, 'guardada', null, saved.at);
  status.textContent = 'Última posición aproximada aplicada.';
});
get('forget').addEventListener('click', () => {
  remember.checked = false;
  clearPosition();
});

async function observePermission() {
  endWatch();
  if (start.disabled) {
    permission.textContent = 'La ubicación automática requiere un navegador compatible y HTTPS o localhost.';
    return;
  }
  permission.textContent = 'El navegador puede pedir permiso al iniciar el seguimiento.';
  try {
    const query = await navigator.permissions.query({ name: 'geolocation' });
    const labels = { granted: 'concedido', denied: 'rechazado', prompt: 'pendiente' };
    const update = () => { permission.textContent = `Permiso de ubicación: ${labels[query.state]}.`; };
    update();
    query.addEventListener('change', update);
  } catch {
    // The location API still handles the consent dialog and denial.
  }
}

syncLast();
observePermission();
