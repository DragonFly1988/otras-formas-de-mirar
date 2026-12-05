import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocationTracking } from '../web/js/location-tracking.js';

function fixture() {
  const doc = new EventTarget();
  doc.visibilityState = 'visible';
  let time = 10000;
  let watch = 0;
  const subscriptions = new Map();
  const cleared = [];
  const geo = {
    watchPosition(success, error, options) {
      subscriptions.set(++watch, { success, error, options });
      return watch;
    },
    clearWatch(id) {
      cleared.push(id);
    },
  };
  const changes = [];
  const saved = [];
  const notifications = [];
  const state = { location: { lat: -34.62, lng: -58.39, kind: 'manual' } };
  const tracking = createLocationTracking({
    state, doc, geo, now: () => time,
    notify: message => notifications.push(message),
    onChange: location => changes.push(location),
    lastPosition: { save: location => saved.push(location) },
  });
  const fix = (latitude, accuracy, id = watch) => {
    time += 500;
    subscriptions.get(id).success({ coords: { latitude, longitude: -58.39, accuracy }, timestamp: time });
  };
  const visibility = value => {
    doc.visibilityState = value;
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  return { tracking, state, subscriptions, cleared, changes, saved, notifications, fix, visibility };
}

test('la activación es explícita y el GPS filtra desplazamientos menores y ruido de precisión', () => {
  const { tracking, state, subscriptions, fix, changes, saved, cleared } = fixture();
  assert.equal(subscriptions.size, 0);
  assert.equal(tracking.start(), true);
  assert.equal(tracking.snapshot().waiting, true);
  assert.equal(subscriptions.get(1).options.enableHighAccuracy, false);
  fix(-34.62, 24);
  assert.equal(state.location.kind, 'gps');
  assert.equal(tracking.snapshot().waiting, false);
  fix(-34.62008, 24);
  fix(-34.62080, 220);
  assert.equal(changes.length, 1);
  tracking.setRemember(true);
  fix(-34.621, 24);
  assert.equal(changes.length, 2);
  assert.equal(saved.length, 1);
  assert.equal(tracking.stop(), true);
  assert.deepEqual(cleared, [1]);
  fix(-34.622, 22);
  assert.equal(changes.length, 2);
});

test('el seguimiento se suspende en segundo plano y recupera errores transitorios', () => {
  const { tracking, subscriptions, cleared, changes, fix, visibility } = fixture();
  const statuses = [];
  const unsubscribe = tracking.subscribe(status => statuses.push(status));
  tracking.start();
  visibility('hidden');
  assert.equal(tracking.snapshot().paused, true);
  assert.deepEqual(cleared, [1]);
  fix(-34.6208, 24, 1);
  assert.equal(changes.length, 0);
  visibility('visible');
  assert.equal(subscriptions.size, 2);
  subscriptions.get(2).error({ code: 3 });
  assert.match(tracking.snapshot().error, /GPS/);
  fix(-34.621, 20, 2);
  assert.equal(tracking.snapshot().error, '');
  assert.equal(tracking.snapshot().paused, false);
  unsubscribe();
  const count = statuses.length;
  tracking.stop();
  assert.equal(statuses.length, count);
});

test('un permiso denegado conserva el origen manual y requiere un nuevo intento explícito', () => {
  const { tracking, subscriptions, state, visibility, notifications, changes, cleared } = fixture();
  tracking.start();
  subscriptions.get(1).error({ code: 1 });
  assert.equal(tracking.snapshot().enabled, false);
  assert.match(tracking.snapshot().error, /denegado/i);
  assert.equal(state.location.kind, 'manual');
  assert.equal(notifications.length, 1);
  assert.deepEqual(cleared, [1]);
  visibility('hidden');
  visibility('visible');
  assert.equal(subscriptions.size, 1);
  assert.equal(changes.length, 0);
});
