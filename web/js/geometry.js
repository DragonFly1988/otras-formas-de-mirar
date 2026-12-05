const radius = 6_371_008.8;
const radians = degrees => degrees * Math.PI / 180;
const deltaLng = (to, from) => ((to - from + 540) % 360) - 180;

function coordinate(value, limit) {
  if (typeof value === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())) value = Number(value);
  if (!Number.isFinite(value) || Math.abs(value) > limit) throw new RangeError('Coordenada fuera de rango.');
  return value;
}

export function point(lat, lng) {
  return { lat: coordinate(lat, 90), lng: coordinate(lng, 180) };
}

export function distance(a, b) {
  const halfLat = radians(b.lat - a.lat) / 2;
  const halfLng = radians(deltaLng(b.lng, a.lng)) / 2;
  const chord = Math.sin(halfLat) ** 2
    + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(halfLng) ** 2;
  return 2 * radius * Math.asin(Math.sqrt(Math.min(1, Math.max(0, chord))));
}

export function nearRoute(p, line) {
  let closest = null;
  let traversed = 0;
  for (let i = 1; i < line.length; i += 1) {
    const a = line[i - 1];
    const b = line[i];
    const scaleX = Math.cos(radians((a.lat + b.lat) / 2));
    const lng = deltaLng(b.lng, a.lng);
    const x = lng * scaleX;
    const y = b.lat - a.lat;
    const px = deltaLng(p.lng, a.lng) * scaleX;
    const py = p.lat - a.lat;
    const length = distance(a, b);
    const t = length === 0 ? 0 : Math.min(1, Math.max(0, (px * x + py * y) / (x * x + y * y)));
    const projection = point(a.lat + t * y, deltaLng(a.lng + t * lng, 0));
    const offsetM = distance(p, projection);
    if (!closest || offsetM < closest.offsetM) closest = { offsetM, alongM: traversed + t * length };
    traversed += length;
  }
  return closest;
}

export function chooseDetours(base, candidates, alternatives, { maxOffsetM, maxExtraM }) {
  const placements = new Map(candidates.map(candidate => [candidate.id, nearRoute(candidate, base.geometry)]));
  return alternatives.flatMap(option => {
    const positions = option.stops.map(id => placements.get(id));
    const qualifies = option.stops.length > 0 && new Set(option.stops).size === option.stops.length
      && positions.every((p, i) => p && p.offsetM <= maxOffsetM && (!i || p.alongM >= positions[i - 1].alongM));
    const extraM = Math.max(0, option.distanceM - base.distanceM);
    return qualifies && extraM <= maxExtraM ? [{ ...option, extraM }] : [];
  }).sort((a, b) => b.stops.length - a.stops.length || a.extraM - b.extraM);
}
