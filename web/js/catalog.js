import { point } from './geometry.js';

export const isItemId = value => typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(value);

export function validateCatalog(raw) {
  if (raw?.version !== 1 || !Array.isArray(raw.items) || raw.items.length > 1000) {
    throw new Error('Se espera un catálogo versión 1 de hasta 1000 elementos.');
  }
  const ids = new Set();
  const items = raw.items.map(item => {
    if (!isItemId(item?.id) || ids.has(item.id) || typeof item.title !== 'string'
        || !item.title.trim() || item.title.length > 160
        || typeof item.lat !== 'number' || typeof item.lng !== 'number') {
      throw new Error('Elemento inválido o ID repetido.');
    }
    const coordinates = point(item.lat, item.lng);
    ids.add(item.id);
    return { id: item.id, title: item.title, ...coordinates };
  });
  return { version: 1, items };
}

export async function loadCatalog(url, fetcher = fetch) {
  const response = await fetcher(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`El servidor devolvió HTTP ${response.status}.`);
  let raw;
  try {
    raw = await response.json();
  } catch {
    throw new Error('La respuesta no contiene JSON válido.');
  }
  return validateCatalog(raw);
}
