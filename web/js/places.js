// Lenguaje visual compartido por el mapa y los listados: tipo de lugar, iconos y textos útiles.
export const normalizeText = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

const paths = {
  helado: 'M8 11h8l-4 10zM7.8 11a4.2 4.2 0 1 1 8.4 0',
  libros: 'M12 6.8v12.7M3.5 5c3.5-.8 6 0 8.5 1.8C14.5 5 17 4.2 20.5 5v13c-3.5-.8-6 0-8.5 1.8C9.5 18 7 17.2 3.5 18z',
  gastronomia: 'M3.5 19h17v-7L13 6 3.5 12zm0-7h17M8 15.5h.1M14.5 15.5h.1',
  arte: 'M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 1.9-1 1.5-2-.5-1.3.4-2.5 1.8-2.5H18a2.5 2.5 0 0 0 2.5-2.6C20.2 7.6 16.5 3.5 12 3.5zM7.5 12h.1M9.5 8h.1M14.5 7.8h.1',
  arquitectura: 'M3.5 9 12 4l8.5 5zM6 9v9m4-9v9m4-9v9m4-9v9M3.5 20h17',
  curiosidades: 'M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6zm9.5-2.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  eventos: 'M5 5.5h14v15H5zm0 4.5h14M8.5 3v4m7-4v4',
  naturaleza: 'M5 19c0-8 5-13 14-14 .5 9-4 14-11 13M5 19c3-5 6-7 9-8.500',
  all: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  stop: 'm12 4 2.4 5 5.5.7-4 3.8 1 5.5-4.9-2.7L7.1 19l1-5.5-4-3.8L9.6 9z',
  follow: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0-5v5m0 10v5M2 12h5m10 0h5',
  layers: 'M12 4 3 9l9 5 9-5zM3 14l9 5 9-5',
  route: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 17h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7',
  close: 'M6 6l12 12M18 6 6 18',
  save: 'M7 4h10v16l-5-4-5 4z',
  go: 'M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12zm0-9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
};

export function svgIcon(name, className = 'glyph') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', className);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', paths[name] ?? paths.all);
  svg.append(path);
  return svg;
}

export const kindLabels = {
  helado: 'Heladería', libros: 'Librería', gastronomia: 'Gastronomía', arte: 'Arte', arquitectura: 'Arquitectura',
  curiosidades: 'Curiosidad', eventos: 'Agenda', naturaleza: 'Naturaleza', all: 'Lugar',
};

const tagsOf = item => normalizeText((item?.categories ?? []).join(' '));
const rules = {
  helado: item => /helad/.test(tagsOf(item)),
  libros: item => /librer|libros/.test(tagsOf(item)),
  gastronomia: item => /gastronom|picada|fiambr|queser|cafe|restaur|almacen/.test(tagsOf(item)),
  naturaleza: item => /jardin|naturaleza|paisaj/.test(tagsOf(item)) || /\b(parque|jardin|arbol)\b/.test(normalizeText(item?.title)),
  arte: item => /\barte|escultura|museo|mural|monumento/.test(tagsOf(item)),
  arquitectura: item => /arquitectura|patrimonio|urbanismo/.test(tagsOf(item)),
  curiosidades: item => /curios|inadvertida|observacion|pasaje|microdetalle|insolito|historia/.test(tagsOf(item)),
};

export function placeKind(item) {
  if (item?.date) return 'eventos';
  return ['helado', 'libros', 'gastronomia', 'naturaleza', 'arte', 'arquitectura', 'curiosidades']
    .find(kind => rules[kind](item)) ?? 'all';
}

export function matchesKind(item, filter) {
  if (filter === 'all') return true;
  if (filter === 'eventos') return Boolean(item?.date);
  if (item?.date) return false;
  return Boolean(rules[filter]?.(item));
}

// Algunas fichas comerciales sólo repiten de dónde salió el dato; no aportan para decidir.
const filler = /incluida en el (directorio|repertorio) consultado|candidata para armar una picada|public venue coordinates/i;
export function usefulSummary(item) {
  const text = item?.quick_observation?.prompt ?? item?.summary ?? item?.observation_question ?? item?.description ?? item?.text ?? '';
  return filler.test(text) ? '' : String(text);
}

export function observationTime(item) {
  const quick = item?.quick_observation?.seconds;
  if (Number.isFinite(quick) && quick > 0) return quick < 60 ? `${quick} s para mirar` : `${Math.round(quick / 60)} min para mirar`;
  const value = item?.observation_duration_minutes;
  if (typeof value === 'number') return `${value} min para mirar`;
  if (value?.min) return value.max && value.max !== value.min ? `${value.min}–${value.max} min para mirar` : `${value.min} min para mirar`;
  return '';
}

export const distanceLabel = metres => metres >= 1000
  ? `${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format(metres / 1000)} km`
  : `${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(metres)} m`;
