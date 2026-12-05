import { distance, point } from './geometry.js';
import { browserStore, createLastPosition } from './storage.js';

const namespace = 'ofdm:' + new URL('../', import.meta.url).pathname;
const gpsOptions = { enableHighAccuracy: false, maximumAge: 30_000, timeout: 15_000 };
const minMovement = 55;
const recentFix = 90_000;

export function gpsLocation(position, now = Date.now) {
  const { latitude, longitude, accuracy } = position.coords;
  return {
    ...point(latitude, longitude),
    accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null,
    at: Number.isFinite(position.timestamp) ? position.timestamp : now(),
    kind: 'gps',
    label: 'Ubicación del dispositivo',
  };
}

function isMaterial(previous, fix) {
  if (previous?.kind !== 'gps' || fix.at - previous.at > recentFix) return true;
  const before = previous.accuracy ?? 500;
  const after = fix.accuracy ?? 500;
  if (after * 2 < before && before - after > minMovement) return true;
  return distance(previous, fix) >= Math.max(minMovement, (before + after) / 2);
}

export function createLocationTracking({
  state,
  onChange = () => {},
  notify = () => {},
  geo = globalThis.navigator?.geolocation,
  doc = globalThis.document,
  now = Date.now,
  lastPosition = createLastPosition(browserStore, namespace, now),
}) {
  const listeners = new Set();
  const available = typeof geo?.watchPosition === 'function';
  let enabled = false;
  let waiting = false;
  let remember = false;
  let error = '';
  let watch = null;
  let cycle = 0;

  const visible = () => doc?.visibilityState !== 'hidden';
  const snapshot = () => ({
    available,
    enabled,
    waiting,
    paused: enabled && !visible(),
    remember,
    error,
    location: state.location,
  });
  function publish(reason = 'status') {
    const status = snapshot();
    for (const listener of listeners) listener(status, reason);
  }
  function endWatch() {
    cycle += 1;
    waiting = false;
    if (watch !== null) {
      geo.clearWatch(watch);
      watch = null;
    }
  }
  function accepted(position, current) {
    if (current !== cycle || !enabled || !visible()) return;
    let fix;
    try {
      fix = gpsLocation(position, now);
    } catch {
      return;
    }
    const previous = state.location;
    if (previous?.kind === 'gps' && fix.at < previous.at) return;
    const changed = isMaterial(previous, fix);
    const nextNotice = Number.isFinite(fix.accuracy) && fix.accuracy > 400
      ? 'El GPS devolvió una ubicación imprecisa.' : '';
    const statusChanged = waiting || error !== nextNotice;
    waiting = false;
    error = nextNotice;
    if (!changed) {
      // Refresh the observation timestamp without moving the displayed or ranked origin.
      if ((fix.accuracy ?? 500) <= (previous.accuracy ?? 500) && distance(previous, fix) < minMovement) {
        state.location = { ...previous, at: fix.at };
      }
      if (statusChanged) publish();
      return;
    }
    state.location = fix;
    if (remember) {
      try { lastPosition.save(fix); } catch { error = 'El navegador impidió guardar la posición.'; }
    }
    onChange(fix);
    publish('location');
  }
  function failed(problem, current) {
    if (current !== cycle || !enabled || !visible()) return;
    const denied = problem?.code === 1;
    const message = denied
      ? 'Permiso de ubicación denegado. Podés elegir un punto manualmente.'
      : 'El GPS no responde por ahora. Sigue disponible el punto de partida anterior.';
    if (denied) {
      enabled = false;
      endWatch();
    }
    waiting = false;
    const changed = message !== error;
    error = message;
    if (changed) {
      notify(message);
      publish();
    }
  }
  function beginWatch() {
    if (watch !== null || !enabled || !visible()) return;
    const current = ++cycle;
    waiting = true;
    try {
      const id = geo.watchPosition(position => accepted(position, current), problem => failed(problem, current), gpsOptions);
      if (current === cycle && enabled) watch = id;
      else geo.clearWatch(id);
    } catch {
      failed({ code: 1 }, current);
    }
  }
  function visibilityChanged() {
    if (!enabled) return;
    if (visible()) beginWatch();
    else endWatch();
    publish();
  }
  function start(options = {}) {
    if (!available) {
      error = 'La ubicación no está disponible. Podés elegir un punto manualmente.';
      notify(error);
      publish();
      return false;
    }
    if (enabled) return true;
    enabled = true;
    remember = Boolean(options.remember ?? remember);
    error = '';
    beginWatch();
    publish();
    return enabled;
  }
  function stop() {
    if (!enabled) return false;
    enabled = false;
    error = '';
    endWatch();
    publish();
    return true;
  }
  doc?.addEventListener('visibilitychange', visibilityChanged);
  return {
    start, stop, snapshot,
    setRemember(value) {
      remember = Boolean(value);
      publish();
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot(), 'status');
      return () => listeners.delete(listener);
    },
    destroy() {
      stop();
      doc?.removeEventListener('visibilitychange', visibilityChanged);
      listeners.clear();
    },
  };
}
