// Una carta por vez, elegida según las ganas, sin cuestionarios.
import { el, mount, link, press, paragraph } from './view.js';
import { moods, cardBody, createDecks, places } from './mazo.js';

const titles = {azar:'Que decida el azar', pensar:'Para pensar', reir:'Para reírse', mirar:'Para mirar alrededor',
  conversar:'Para conversar', crear:'Para crear juntos', caminando:'Para el camino',
  libros:'Entre libros', pausa:'Para la pausa', escultura:'Junto a una escultura', ciudad:'Preguntas para la calle', jardin:'En el jardín'};
const shown = new Map();

const matches = (item, filter) => (!filter.where || !item.where || item.where === filter.where)
  && (!filter.short || (item.minutes ?? 5) <= 5);

export function renderDeck(root, route, app) {
  const {data, state, save, record, notify, deck, navigate} = app;
  const decks = createDecks(data);
  let key = titles[route] ? route : 'azar';
  const direct = !titles[route] && decks.byId.get(route);
  if (direct) {
    key = direct.context ?? 'azar';
    deck.show(key, direct.id);
    record('consultar', direct.id);
    history.replaceState(history.state, '', '#juegos/mazo/' + key);
  }
  const filter = {where:null, short:false, ...state.deckFilter};
  const filtered = !places[key] && (filter.where || filter.short);
  let pool = decks.pool(key);
  const narrowed = filtered ? pool.filter(item => matches(item, filter)) : pool;
  const relaxed = filtered && narrowed.length < 2;
  if (!relaxed) pool = narrowed;

  const back = link('Juegos', '#juegos', 'game-back');
  back.dataset.back = '';
  const heading = el('h1', {tabindex:'-1'}, titles[key]);
  if (!pool.length) {
    mount(root, back, heading, paragraph('Estas cartas no están disponibles en esta copia.'), link('Ver los juegos', '#juegos'));
    return;
  }

  const redraw = focus => {
    root.replaceChildren();
    renderDeck(root, key, app);
    root.querySelector(`[data-focus="${focus}"]`)?.focus({preventScroll:true});
  };

  const moodNav = !places[key] && el('nav', {class:'mood-nav', 'aria-label':'Ganas de'},
    [...moods, ['azar','Al azar']].map(([id, label]) => el('a', {class:'chip', href:'#juegos/mazo/' + id,
      'data-mood':id, 'aria-current':id === key ? 'true' : null}, label)));

  const toggle = (label, active, change, name) => press(label, () => {
    state.deckFilter = {...filter, ...change};
    save();
    redraw(name);
  }, 'chip', {'aria-pressed':String(active), 'data-focus':name});
  const toggles = !places[key] && el('div', {class:'deck-filters', role:'group', 'aria-label':'Cómo están'},
    toggle('Vamos caminando', filter.where === 'caminando', {where:filter.where === 'caminando' ? null : 'caminando'}, 'walk'),
    toggle('Estamos sentados', filter.where === 'sentados', {where:filter.where === 'sentados' ? null : 'sentados'}, 'sit'),
    toggle('Algo corto', filter.short, {short:!filter.short}, 'short'));

  const item = deck.current(key, pool);
  const game = item.game_id && data.games.find(entry => entry.id === item.game_id);
  const mood = item.moods?.includes(key) ? key : item.moods?.[0];
  const moodLabel = moods.find(([id]) => id === mood)?.[1];
  const card = el('article', {class:'carta', 'data-mood':mood ?? 'azar', 'data-card':item.id},
    paragraph([moodLabel, game?.title].filter(Boolean).join(' · '), 'eyebrow'),
    el('h2', {}, item.title),
    cardBody(item));

  // Pistas y respuesta, sólo en las cartas que las tienen.
  const ui = shown.get(item.id) ?? {hints:0, answer:false};
  const keep = focus => { shown.set(item.id, ui); redraw(focus); };
  const hints = item.hints ?? [];
  const checking = item.mechanic === 'estimation';
  if (ui.hints) mount(card, el('ol', {class:'game-hints'}, hints.slice(0, ui.hints).map(hint => el('li', {}, hint))));
  if (ui.answer) mount(card, el('section', {class:'game-reveal'},
    el('h3', {}, checking ? 'Cómo comprobarlo' : 'La respuesta'), paragraph(item.answer), paragraph(item.explanation)));
  const label = checking ? 'cómo comprobar' : 'respuesta';
  if (hints.length > ui.hints || item.answer) mount(card, el('div', {class:'game-response-actions'},
    hints.length > ui.hints && press('Revelar pista', () => { ui.hints++; keep(ui.hints < hints.length ? 'hint' : 'answer'); notify('Pista revelada.'); }, 'chip', {'data-focus':'hint'}),
    item.answer && press((ui.answer ? 'Ocultar ' : checking ? 'Ver ' : 'Revelar ') + label, () => { ui.answer = !ui.answer; keep('answer'); }, 'chip', {'data-focus':'answer'})));

  const status = el('p', {class:'game-note', role:'status'});
  const played = press(deck.isDone(item.id) ? 'Hecha ✓' : 'La hicimos', () => {
    if (played.getAttribute('aria-disabled') === 'true') return;
    record('completar', item.id);
    deck.done(item.id);
    played.textContent = 'Hecha ✓';
    played.setAttribute('aria-disabled', 'true');
    status.textContent = 'Anotada en tu cuaderno.';
  }, 'chip', deck.isDone(item.id) ? {'aria-disabled':'true'} : {});

  const different = () => {
    const taken = new Set(item.moods ?? []);
    const others = decks.general.filter(other => other.id !== item.id && !other.moods?.some(name => taken.has(name))
      && (relaxed || matches(other, filter)));
    deck.show('azar', item.id);
    deck.next('azar', others.length ? others : decks.general);
    if (key === 'azar') redraw('different'); else navigate('juegos/mazo/azar');
  };

  mount(root, back, heading,
    relaxed && paragraph('Con esa combinación quedan pocas cartas: se muestran todas las de esta pila.', 'game-note'),
    card,
    el('div', {class:'deck-actions'},
      press('Otra carta', () => { deck.next(key, pool); redraw('next'); }, 'button primary', {'data-focus':'next'}),
      deck.hasPrevious(key, pool) && press('Anterior', () => {
        deck.previous(key, pool);
        redraw(deck.hasPrevious(key, pool) ? 'previous' : 'next');
      }, 'button', {'data-focus':'previous'})),
    el('div', {class:'deck-more'}, played, app.ui.savedButton(item, 'favorites', 'Guardar', 'Guardada ✓'),
      press('Algo distinto', different, 'chip', {'data-focus':'different'})),
    status,
    game && link(`Jugarla con turnos · ${game.title}`, app.href(item.id), 'inline-action'),
    item.type === 'prompt' && link('Ver la consigna completa', app.href(item.id), 'inline-action'),
    moodNav && el('section', {class:'deck-mood'}, el('h2', {}, 'Cambiar de ganas'), moodNav, toggles));
}
