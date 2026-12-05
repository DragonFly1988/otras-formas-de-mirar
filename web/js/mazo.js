// Cartas autosuficientes y una baraja que recuerda lo que ya salió.
import { el, paragraph, normalize } from './view.js';

export const moods = [['pensar','Pensar'],['reir','Reírse'],['mirar','Mirar alrededor'],['conversar','Conversar'],['crear','Crear juntos']];

// Los textos editoriales se superponen al catálogo documentado, que no se modifica.
export function applyEditorial(data, editorial) {
  data.cards = [];
  if (editorial?.version !== 1) return data;
  for (const key of ['games','game_content','prompts']) data[key] = data[key].map(item => {
    const change = editorial.overrides?.[item.id];
    if (!change) return item;
    const next = {...item, ...change};
    for (const [field, value] of Object.entries(change)) if (value === null) delete next[field];
    return next;
  });
  data.cards = (editorial.cards ?? []).map(card => ({...card, type: card.game_id ? 'game_content' : 'card', mechanic: 'open_card'}));
  return data;
}

const LIFE = 12 * 60 * 60 * 1000;
const TRAIL = 30;

// La memoria dura lo que un paseo: doce horas sin sacar cartas y se mezcla todo de nuevo.
export function createDeck(state, save, record, now = Date.now) {
  function memory() {
    const saved = state.deck;
    if (!saved || !Array.isArray(saved.seen) || !Array.isArray(saved.done) || !saved.trails || now() - saved.at > LIFE) {
      state.deck = {at: now(), seen: [], done: [], trails: {}};
    }
    return state.deck;
  }
  function trail(key) {
    const trails = memory().trails;
    if (!Array.isArray(trails[key]?.ids)) trails[key] = {ids: [], pos: -1};
    return trails[key];
  }
  const mark = (list, id) => { if (!memory()[list].includes(id)) memory()[list].push(id); };
  const find = (pool, id) => pool.find(item => item.id === id);
  function put(key, id) {
    const walk = trail(key);
    walk.ids = [...walk.ids.slice(0, walk.pos + 1), id].slice(-TRAIL);
    walk.pos = walk.ids.length - 1;
    mark('seen', id);
    memory().at = now();
    save();
  }
  function draw(key, pool) {
    const current = trail(key).ids[trail(key).pos];
    const others = pool.filter(item => item.id !== current);
    const pending = others.filter(item => !memory().done.includes(item.id));
    let fresh = pending.filter(item => !memory().seen.includes(item.id));
    if (!fresh.length) {
      // Vuelta completa: se mezcla de nuevo, sin repetir la que está a la vista.
      const inPool = new Set(pool.map(item => item.id));
      memory().seen = memory().seen.filter(id => !inPool.has(id) || id === current);
      fresh = pending.length ? pending : others.length ? others : pool;
    }
    const item = fresh[Math.floor(Math.random() * fresh.length)];
    if (item) { put(key, item.id); record?.('mostrar', item.id); }
    return item;
  }
  function step(key, pool, direction) {
    const walk = trail(key);
    for (let pos = walk.pos + direction; pos >= 0 && pos < walk.ids.length; pos += direction) {
      if (find(pool, walk.ids[pos])) return pos;
    }
    return -1;
  }
  function move(key, pool, pos) {
    const walk = trail(key);
    walk.pos = pos;
    save();
    return find(pool, walk.ids[pos]);
  }
  return {
    has: key => trail(key).pos >= 0,
    current: (key, pool) => find(pool, trail(key).ids[trail(key).pos]) ?? draw(key, pool),
    next(key, pool) {
      const pos = step(key, pool, 1);
      return pos < 0 ? draw(key, pool) : move(key, pool, pos);
    },
    hasPrevious: (key, pool) => step(key, pool, -1) >= 0,
    previous(key, pool) {
      const pos = step(key, pool, -1);
      return pos < 0 ? this.current(key, pool) : move(key, pool, pos);
    },
    show(key, id) { if (trail(key).ids[trail(key).pos] !== id) put(key, id); },
    done(id) { mark('done', id); save(); },
    isDone: id => memory().done.includes(id),
  };
}

export const lines = value => String(value ?? '').split('\n').map(line => line.trim()).filter(Boolean);

export function facts(item) {
  const minutes = item.minutes ?? (typeof item.duration_minutes === 'number' ? item.duration_minutes : null);
  return [minutes && `Unos ${minutes} min`, item.where === 'caminando' ? 'Caminando' : item.where === 'sentados' ? 'Para sentarse' : null]
    .filter(Boolean).join(' · ');
}

export function cardBody(item) {
  const text = lines(item.prompt ?? item.text ?? item.summary).filter(line => line !== item.title + ':');
  return [
    el('div', {class:'game-prompt'}, text.map(line => paragraph(line))),
    item.twist && el('p', {class:'card-twist'}, el('strong', {}, 'Para seguir'), ' ', item.twist),
    paragraph(item.safety, 'look-safety'),
    paragraph(facts(item), 'card-facts'),
  ];
}

const playable = new Set(['open_card','visual_observation','estimation','word_association','lateral_logic','integrated_photo_prompt']);
// Cartas que sólo tienen sentido cuando el lugar acompaña, más las consignas afines.
export const places = {
  libros:['prompt.detail-to-whole','gc-050'],
  pausa:['prompt.pausa-excusa','prompt.postal-sin-foto','gc-059'],
  escultura:['prompt.sculpture-gaze','prompt.sculpture-shadow','prompt.viewpoint-change'],
  ciudad:['prompt.misma-esquina-tres-autores','prompt.future-traces','prompt.absence'],
  jardin:['prompt.thays-gaze','prompt.first-visit','prompt.tunel-vegetal','prompt.no-tree-concept','prompt.natural-architecture','prompt.gardener','gc-013'],
};
export function createDecks(data) {
  const all = [...data.cards, ...data.game_content.filter(item => playable.has(item.mechanic)),
    ...data.prompts.filter(item => item.id !== 'prompt.fifty-years')];
  const general = all.filter(item => !item.context);
  const byId = new Map(all.map(item => [item.id, item]));
  function pool(key) {
    if (places[key]) return [...all.filter(item => item.context === key), ...places[key].map(id => byId.get(id)).filter(Boolean)];
    if (key === 'azar') return general;
    if (key === 'caminando') return general.filter(item => item.where !== 'sentados' && item.moods?.includes('mirar'));
    return general.filter(item => item.moods?.includes(key));
  }
  return {pool, byId, general};
}

// Qué pila acompaña a una ficha, si alguna viene a cuento.
export function placeContext(item) {
  const tags = normalize([...(item.categories ?? []), item.type === 'event' ? item.title : ''].join(' '));
  if (item.id === 'place.jardin-botanico') return 'jardin';
  if (item.type === 'object') return 'escultura';
  if (/librer|libros usados|feria.*libro|feria editorial/.test(tags)) return 'libros';
  if (item.type !== 'place') return null;
  if (/gastronom|helad|picada|fiambr|queser/.test(tags)) return 'pausa';
  if (/escultura|arte publico|monumento/.test(tags)) return 'escultura';
  if (/curiosidad|patrimonio|arquitectura|pasaje|microdetalle|urbanismo|historia/.test(tags)) return 'ciudad';
  return null;
}

// Cada ficha propone siempre la misma carta, para que no parezca un sorteo de relleno.
export function cardFor(data, item) {
  const context = placeContext(item);
  if (!context) return null;
  const pool = createDecks(data).pool(context);
  let seed = 0;
  for (const char of item.id) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0;
  return pool.length ? {context, card: pool[seed % pool.length]} : null;
}
