import { point } from './geometry.js';

const pair = ({ lat, lng }) => {
  const validated = point(lat, lng);
  return `${validated.lat},${validated.lng}`;
};

export function googleMapsURL(origin, destination, waypoints = []) {
  if (waypoints.length > 3) throw new RangeError('Google Maps admite hasta tres paradas en navegador móvil.');
  const url = new URL('https://www.google.com/maps/dir/');
  url.search = new URLSearchParams({ api: '1', origin: pair(origin), destination: pair(destination), travelmode: 'walking' });
  if (waypoints.length) url.searchParams.set('waypoints', waypoints.map(pair).join('|'));
  return url.href;
}

export function routeFromOSRM(result) {
  const route = result?.routes?.[0];
  if (result?.code !== 'Ok' || !Number.isFinite(route?.distance) || route.distance <= 0
      || !Number.isFinite(route.duration) || route.duration < 0 || route.geometry?.type !== 'LineString'
      || !Array.isArray(route.geometry.coordinates) || route.geometry.coordinates.length < 2) {
    throw new Error('El servicio no devolvió una ruta válida.');
  }
  return {
    distanceM: route.distance,
    durationS: route.duration,
    geometry: route.geometry.coordinates.map(([lng, lat]) => point(lat, lng)),
  };
}

export async function fetchPublicWalkingRoute(origin, destination) {
  const coordinates = [origin, destination].map(({ lat, lng }) => `${lng},${lat}`).join(';');
  // The server selects the walking profile in /routed-foot/.
  const url = `https://routing.openstreetmap.de/routed-foot/route/v1/driving/${coordinates}?overview=full&geometries=geojson`;
  const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(7000), referrerPolicy: 'strict-origin-when-cross-origin' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return routeFromOSRM(await response.json());
}
