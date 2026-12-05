const isItemId = value => typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_.-]{0,159}$/.test(value);
import { point } from './geometry.js';

export const eventTypes = Object.freeze(['mostrar', 'consultar', 'seleccionar', 'descartar', 'completar', 'cambiar-destino', 'iniciar-juego', 'finalizar-juego', 'guardar']);
const ageLimit = 86_400_000;

function readJSON(store, key) {
  const raw = store.getItem(key);
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function createEventLog(store, namespace, now = () => new Date(), limit = 500) {
  const key = `${namespace}:events:v1`;
  function read() {
    const raw = readJSON(store, key);
    const events = raw?.version === 1 && Array.isArray(raw.events) ? raw.events : [];
    return events.filter(event => eventTypes.includes(event?.type) && isItemId(event.itemId)
      && typeof event.at === 'string' && Number.isFinite(Date.parse(event.at)))
      .slice(-limit).map(({ type, itemId, at }) => ({ type, itemId, at }));
  }
  return {
    read,
    record(type, itemId) {
      if (!eventTypes.includes(type) || !isItemId(itemId)) throw new TypeError('Evento inválido.');
      const at = new Date(Math.floor(now().getTime() / 60_000) * 60_000).toISOString();
      const events = [...read(), { type, itemId, at }].slice(-limit);
      store.setItem(key, JSON.stringify({ version: 1, events }));
      return events;
    },
    clear() { store.removeItem(key); },
  };
}

export function createLastPosition(store, namespace, now = Date.now) {
  const key = `${namespace}:last-position:v1`;
  const round = value => Math.round(value * 1000) / 1000;
  return {
    save(location) {
      const pos = point(location.lat, location.lng);
      const value = { lat: round(pos.lat), lng: round(pos.lng), at: now() };
      store.setItem(key, JSON.stringify(value));
    },
    read() {
      const value = readJSON(store, key);
      if (!value) return null;
      const age = now() - value.at;
      if (typeof value.at === 'number' && age >= 0 && age < ageLimit
          && Number.isFinite(value.lat) && Math.abs(value.lat) <= 90
          && Number.isFinite(value.lng) && Math.abs(value.lng) <= 180) {
        return { lat: round(value.lat), lng: round(value.lng), at: value.at };
      }
      store.removeItem(key);
      return null;
    },
    clear() { store.removeItem(key); },
  };
}

// Lazy access also catches browsers where the localStorage getter itself fails.
export const browserStore = {
  getItem: key => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
  removeItem: key => window.localStorage.removeItem(key),
};
