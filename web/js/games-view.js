import { moods, createDeck, cardBody } from './mazo.js';

const types = {
  deduction: { title: 'Deducción', art: 'play', invite: 'Pistas de a una y respuesta oculta hasta que quieran verla.' },
  observation: { title: 'Observación', art: 'lens', invite: 'Se juega mirando alrededor, sin respuesta única.' },
  creation: { title: 'Creatividad', art: 'time', invite: 'Inventen a partir de lo que tienen delante.' },
  conversation: { title: 'Conversación', art: 'street', invite: 'Una excusa para hablar mientras caminan o descansan.' },
  knowledge: { title: 'Conocimiento', art: 'book', invite: 'Respondan primero y después comparen con la respuesta documentada.' },
};

const talkGames = new Set(['game.word-association', 'game.crossed-interpretations']);

const preparedMechanics = new Set(['lateral_logic', 'cultural_quiz', 'timeline_ordering', 'true_fiction_deduction']);
const creativeGames = new Set(['game.two-views', 'game.imaginary-museum',
  'game.impossible-city', 'game.invisible-connection', 'game.gentle-anachronism']);

function make(tag, value, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value) node.textContent = value;
  return node;
}

function button(label, action, target, primary) {
  const node = make('button', label, primary ? 'button games-button games-primary' : 'button games-button');
  node.type = 'button';
  if (target) node.dataset.gameFocus = target;
  node.addEventListener('click', action);
  return node;
}

function text(value) {
  return typeof value === 'string' ? value : '';
}

function duration(game) {
  const min = game.duration_minutes?.min;
  const max = game.duration_minutes?.max;
  if (!min && !max) return '';
  return min && max && min !== max ? min + '–' + max + ' min' : (min ?? max) + ' min';
}

function details(label, content) {
  const node = make('details', null, 'game-details');
  node.append(make('summary', label), ...content);
  return node;
}

function gameRules(game) {
  const instructions = make('ol', null, 'game-instructions');
  for (const rule of game.rules ?? []) instructions.append(make('li', rule));
  return details('Reglas del juego', [
    instructions,
    ...[game.materials, game.safety].filter((note) => note && !/^ningun/i.test(note)).map((note) => make('p', note, 'game-note')),
  ]);
}

function safeURL(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function sourceLinks(ids, sources) {
  const list = make('ul', null, 'game-sources');
  for (const id of new Set(ids)) {
    const source = sources.get(id);
    const address = safeURL(source?.url);
    if (!address) continue;
    const item = make('li');
    const link = make('a', source.title || 'Consultar fuente');
    link.href = address;
    link.rel = 'noopener noreferrer';
    link.target = '_blank';
    item.append(link);
    list.append(item);
  }
  return list.childElementCount ? list : null;
}

// Sin cartas redactadas, el propio resumen del juego sirve de propuesta.
function fallbackRound(game) {
  return { id: game.id + '-ronda-1', game_id: null, mechanic: 'open_card', title: game.title,
    prompt: game.summary || game.rules?.[0], steps: game.rules };
}

function gameGroup(game, authored) {
  if (talkGames.has(game.id)) return 'conversation';
  if (authored.some(({mechanic}) => ['estimation','cultural_quiz','timeline_ordering'].includes(mechanic))) return 'knowledge';
  if (authored.some(({mechanic}) => ['lateral_logic','true_fiction_deduction'].includes(mechanic))
    || ['game.five-clues','game.form-infiltrator'].includes(game.id)) return 'deduction';
  return creativeGames.has(game.id) ? 'creation' : 'observation';
}

function roundScore(value) {
  let number = 0;
  for (const char of value) number = (Math.imul(number, 31) + char.charCodeAt(0)) >>> 0;
  return number;
}

function initialTimeline(round) {
  if (round.timeline_options?.length > 1) return [...round.timeline_options].reverse();
  if (round.mechanic !== 'timeline_ordering') return [];
  const options = round.prompt.match(/[^;:]+?\(\d{4}\)/g);
  return options?.length >= 3 ? options.map((value) => value.trim()).reverse() : [];
}

function choiceCard(story, ui, keep) {
  const label = make('label', null, 'game-choice');
  const input = make('input');
  input.type = 'radio';
  input.name = 'candidate-story';
  input.value = story.id;
  input.checked = ui.story === story.id;
  input.addEventListener('change', () => { ui.story = story.id; keep(); });
  label.append(input, make('span', story.text || story.title));
  if (ui.answer) {
    const kind = make('span', story.is_fiction ? 'Ficción' : 'Relato documentado', 'chip game-story-kind');
    label.append(kind);
    input.disabled = true;
  }
  return label;
}

function renderStory(round, stories, sources, ui, keep) {
  const choices = (round.story_options ?? [])
    .map((entry) => stories.get(entry.story_id)).filter(Boolean)
    .sort((a, b) => roundScore(a.id + round.id) - roundScore(b.id + round.id));
  if (choices.length < 2) return make('p', 'Faltan tarjetas para jugar esta ronda.');
  const field = make('fieldset', null, 'game-story');
  field.append(make('legend', '¿Qué relato eligen?'), make('p', 'Las tarjetas de esta ronda mezclan hechos y ficción.', 'game-note'));
  choices.forEach((story) => field.append(choiceCard(story, ui, keep)));
  if (ui.answer) {
    const answer = stories.get(round.answer);
    if (answer) {
      if (ui.story) field.append(make('p', ui.story === answer.id
        ? 'Eligieron el relato documentado.' : 'Otra tarjeta era la documentada.'));
      const links = sourceLinks([...(answer.source_ids ?? []), ...(round.source_ids ?? [])], sources);
      if (links) field.append(links);
    }
  }
  return field;
}

function renderTimeline(ui, render) {
  const list = make('ol', null, 'game-timeline');
  ui.timeline.forEach((value, index, choices) => {
    const row = make('li');
    row.append(make('span', value));
    if (!ui.answer) {
      const controls = make('span', null, 'game-timeline-controls');
      for (const [name, offset] of [['Subir', -1], ['Bajar', 1]]) {
        const target = index + offset;
        const focus = 'timeline-' + target + '-' + offset;
        const move = button(name, () => {
          [ui.timeline[index], ui.timeline[target]] = [ui.timeline[target], ui.timeline[index]];
          const keepDirection = target + offset >= 0 && target + offset < choices.length;
          render(keepDirection ? focus : 'timeline-' + target + '-' + (-offset));
        }, 'timeline-' + index + '-' + offset);
        move.disabled = target < 0 || target >= choices.length;
        move.setAttribute('aria-label', name + ' «' + value + '»');
        controls.append(move);
      }
      row.append(controls);
    }
    list.append(row);
  });
  return list;
}

const looseKinds = new Set(['observation', 'creation', 'conversation']);

export function createGamesView({ data, state, save, record, notify, navigate, ui: shared, deck: sharedDeck }) {
  const deck = sharedDeck ?? createDeck(state, save, record);
  const games = new Map((data.games ?? []).map((game) => [game.id, game]));
  const authored = new Map();
  const allRounds = new Map();
  for (const round of [...(data.cards ?? []).filter((card) => card.game_id), ...(data.game_content ?? [])]) {
    const group = authored.get(round.game_id) ?? [];
    group.push(round);
    authored.set(round.game_id, group);
    allRounds.set(round.id, round);
  }
  const stories = new Map((data.stories ?? []).map((story) => [story.id, story]));
  const sources = new Map((data.sources ?? []).map((source) => [source.id, source]));
  const gameModes = new Map();
  let report = null;
  let filter = null;

  function stored() {
    if (!state.gamesProgress || typeof state.gamesProgress !== 'object' || Array.isArray(state.gamesProgress)) {
      state.gamesProgress = {};
    }
    return state.gamesProgress;
  }

  function moodAccess() {
    const section = make('div', null, 'mood-access');
    section.append(make('h2', '¿Qué tienen ganas de hacer?'));
    const nav = make('nav', null, 'mood-nav');
    nav.setAttribute('aria-label', 'Una carta según las ganas');
    for (const [id, label] of [...moods, ['azar', 'Que decida el azar']]) {
      const link = make('a', label, 'chip');
      link.href = '#juegos/mazo/' + id;
      link.dataset.mood = id;
      nav.append(link);
    }
    section.append(nav);
    return section;
  }

  function listGames(container) {
    const cover = make('section', null, 'game-cover');
    cover.append(make('h1', 'Juegos'));
    if (data.cards?.length) cover.append(moodAccess());
    const filters = make('div', null, 'games-filters');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', 'Tipo de juego');
    for (const [key, label] of [[null, 'Todos'], ...Object.entries(types).map(([key, kind]) => [key, kind.title])]) {
      const control = button(label, () => {
        filter = key;
        render(container);
        container.querySelector('[aria-pressed="true"]')?.focus();
      });
      control.setAttribute('aria-pressed', String(filter === key));
      control.className = 'chip';
      filters.append(control);
    }
    cover.append(make('h2', 'Por tipo de juego', 'filters-label'), filters);
    container.append(cover);
    for (const [key, kind] of Object.entries(types)) {
      if (filter && key !== filter) continue;
      const matching = Array.from(games.values()).filter((game) => gameGroup(game, authored.get(game.id) ?? []) === key);
      if (!matching.length) continue;
      const group = make('section', null, 'game-group');
      group.dataset.gameKind=key;
      group.append(make('h2', kind.title));
      const cards = make('ul', null, 'game-list');
      for (const game of matching) {
        const item = make('li');
        const link = make('a', null, 'game-card');
        link.href = '#juegos/' + encodeURIComponent(game.id);
        const art = make('span', null, 'editorial-art');
        art.dataset.art = kind.art;
        art.setAttribute('aria-hidden', 'true');
        link.append(art, make('h3', game.title));
        if (game.summary) link.append(make('p', game.summary));
        const badge = stored()[game.id] ? 'Continuar partida' : duration(game);
        if (badge) link.append(make('span', badge, 'game-note'));
        item.append(link);
        cards.append(item);
      }
      group.append(cards);
      container.append(group);
    }
  }

  function modeControl(mode, update, gameTitle) {
    const label = make('label', null, 'game-mode');
    label.append(make('span', 'Modo de juego'));
    const select = make('select');
    select.setAttribute('aria-label', 'Modo de juego: ' + gameTitle);
    select.append(new Option('Por turnos', 'turnos'), new Option('En cooperación', 'cooperativo'));
    select.value = mode;
    select.addEventListener('change', () => update(select.value));
    label.append(select);
    return label;
  }

  function render(container, selectedId = null) {
    container.replaceChildren();
    if (!selectedId) return listGames(container);
    const directRound = allRounds.get(selectedId);
    const game = games.get(directRound?.game_id ?? selectedId);
    const back = make('a', 'Todos los juegos', 'game-back');
    back.href = '#juegos';
    container.append(back);
    if (!game) {
      container.append(make('h1', 'Juego no disponible'));
      return;
    }

    const sourceRounds = authored.get(game.id) ?? [];
    const rounds = sourceRounds.length ? sourceRounds : [fallbackRound(game)];
    const kindKey = gameGroup(game, sourceRounds);
    const kind = types[kindKey];
    // Los juegos abiertos se sacan como cartas; los de respuesta se recorren en orden.
    const loose = looseKinds.has(kindKey) || rounds.every((round) => round.mechanic === 'open_card');
    const trail = 'juego:' + game.id;
    const targetIndex = directRound ? rounds.indexOf(directRound) : 0;
    const saved = stored()[game.id];
    // Hasta 1.3.0 las partidas guardaban sólo la posición; la tercera de este juego era la carta de los cincuenta años.
    const wanted = saved?.card ?? (saved && game.id === 'game.two-views' && saved.index === 2 ? 'gc-101' : null);
    const kept = wanted ? rounds.findIndex((round) => round.id === wanted) : -1;
    const savedIndex = kept >= 0 ? kept : saved?.index;
    const hasSession = Number.isInteger(savedIndex) && Boolean(rounds[savedIndex]);
    const ours = !directRound || saved?.entry === selectedId;
    const active = hasSession && ours;
    const index = active ? savedIndex : targetIndex;
    const freeCard = directRound?.mechanic === 'integrated_photo_prompt' || !active && loose;
    const heading = make('h1', directRound ? directRound.title : game.title);
    heading.tabIndex = -1;
    const current = rounds[index];
    const header = make('header', null, 'game-heading');
    header.append(make('p', kind.title, 'eyebrow'), heading);
    header.dataset.gameKind=kindKey;
    container.append(header);

    function redraw(focus) {
      // Pistas, respuestas y orden elegido viajan con la partida: una recarga no las pierde.
      if (stored()[game.id]) save();
      render(container, selectedId);
      if (focus) container.querySelector('[data-game-focus="' + focus + '"]')?.focus();
    }

    function start(chosen) {
      report = null;
      // Se empieza con la carta que está a la vista; en los de respuesta, con la primera sin resolver.
      const first = chosen ?? (directRound ? directRound : rounds.find((round) => !deck.isDone(round.id)) ?? rounds[0]);
      stored()[game.id] = { index: rounds.indexOf(first), card: first.id, round: 1, entry: directRound ? selectedId : null,
        mode: gameModes.get(game.id) ?? 'turnos', turn: 'A' };
      save();
      record('iniciar-juego', game.id);
      redraw('round');
    }

    if (freeCard) {
      const fixed = directRound?.mechanic === 'integrated_photo_prompt';
      if (directRound && !fixed) deck.show(trail, directRound.id);
      const proposal = fixed ? directRound : deck.current(trail, rounds);
      // Al pasar de carta desde un enlace directo, se sigue en la baraja del juego.
      const turnCard = (step, focus) => {
        deck[step](trail, rounds);
        if (directRound && navigate) return navigate('juegos/' + game.id);
        selectedId = game.id;
        render(container, selectedId);
        (container.querySelector('[data-game-focus="' + focus + '"]') ?? container.querySelector('[data-game-focus="another"]'))?.focus();
      };
      if (directRound) heading.textContent = proposal.title;
      const card = make('article', null, 'game-round carta');
      card.dataset.gameKind = kindKey;
      card.dataset.mood = proposal.moods?.[0] ?? 'azar';
      card.dataset.card = proposal.id;
      if (!directRound && proposal.title !== game.title) card.append(make('h2', proposal.title));
      card.append(...cardBody(proposal).filter(Boolean));
      const actions = make('div', null, 'deck-actions');
      if (!fixed && rounds.length > 1) actions.append(button('Otra carta', () => turnCard('next', 'another'), 'another', true));
      if (!fixed && deck.hasPrevious(trail, rounds)) actions.append(button('Anterior', () => turnCard('previous', 'previous'), 'previous'));
      const more = make('div', null, 'deck-more');
      const status = make('p', '', 'game-note');
      status.setAttribute('role','status');
      const played = button('La hicimos', () => {
        if (played.getAttribute('aria-disabled') === 'true') return;
        record('completar', proposal.id);
        deck.done(proposal.id);
        played.textContent = 'Hecha ✓';
        status.textContent = 'Anotada en tu cuaderno.';
        played.setAttribute('aria-disabled','true');
      });
      if (deck.isDone(proposal.id)) { played.textContent = 'Hecha ✓'; played.setAttribute('aria-disabled', 'true'); }
      more.append(played);
      if (shared && state.favorites) more.append(shared.savedButton(proposal, 'favorites', 'Guardar', 'Guardada ✓'));
      card.append(actions, more, status);
      if (report?.id === selectedId) card.prepend(make('p', report.label, 'game-message'));
      container.append(card);
      if (proposal.answer) container.append(details('Una forma de hacerlo',[make('p',proposal.answer)]));
      if (game.rules?.length && !directRound) container.append(gameRules(game));
      if (!directRound) {
        container.append(details('Jugar con turnos o en cooperación',[
          modeControl(gameModes.get(game.id) ?? 'turnos', (mode) => gameModes.set(game.id, mode), game.title),
          button('Empezar', () => start(proposal), 'start', true),
        ]));
      }
      return;
    }

    if (!active) {
      const invitation = make('section', null, 'game-invite');
      invitation.dataset.gameKind = kindKey;
      const art = make('div', null, 'editorial-art');
      art.dataset.art = kind.art;
      art.setAttribute('aria-hidden', 'true');
      invitation.append(art);
      if (!directRound && game.summary) invitation.append(make('p', game.summary, 'game-lede'));
      if (directRound) invitation.append(make('p', directRound.prompt, 'game-prompt'));
      invitation.append(make('p', [kind.invite, duration(game)].filter(Boolean).join(' · '), 'game-note'));
      const finished = make('p', report?.id === selectedId ? report.label : '', 'game-message');
      if (finished.textContent) invitation.append(finished);
      const actions = make('div', null, 'game-actions game-launch');
      actions.append(button('Empezar', () => start(), 'start', true));
      actions.append(modeControl(gameModes.get(game.id) ?? 'turnos', (mode) => gameModes.set(game.id, mode), game.title));
      invitation.append(actions);
      container.append(invitation);
      if (!directRound) {
        if (game.fiction_label && game.id !== 'game.documented-or-fiction') container.append(make('p', game.fiction_label, 'game-note'));
        if (game.rules?.length) container.append(gameRules(game));
      }
      return;
    }

    const card = make('article', null, 'game-round');
    card.dataset.gameKind=kindKey;
    if (loose) { card.classList.add('carta'); card.dataset.mood = current.moods?.[0] ?? 'azar'; }
    const attendance = saved.mode === 'cooperativo' ? 'En cooperación' : 'Turno ' + saved.turn;
    const position = loose ? 'Carta ' + (saved.round ?? 1) : 'Ronda ' + (index + 1) + ' de ' + rounds.length;
    const roundLabel = make('p', directRound ? '' : position, 'game-round-label');
    const roundHeading = make('h2', directRound ? 'Consigna' : current.title);
    roundHeading.tabIndex = -1;
    roundHeading.dataset.gameFocus = 'round';
    if (roundLabel.textContent) card.append(roundLabel);
    card.append(roundHeading, make('p', attendance, 'game-turn'));

    if (saved.ui?.id !== current.id) {
      saved.ui = { id: current.id, hints: 0, answer: false, step: 0, timeline: initialTimeline(current), story: null };
    }
    const ui = saved.ui;

    if (loose) card.append(...cardBody(current).filter(Boolean));
    else card.append(make('p', ui.timeline.length ? 'Ordenen los hitos del más antiguo al más reciente.' : current.prompt, 'game-prompt'));

    if (current.is_fiction) card.append(make('p', current.fiction_label || 'Ficción', 'chip game-story-kind'));
    if (current.mechanic === 'true_fiction_deduction') card.append(renderStory(current, stories, sources, ui, save));
    if (ui.timeline.length) card.append(renderTimeline(ui, redraw));

    const hasNext = !directRound && (loose ? rounds.length > 1 : index < rounds.length - 1);
    const steps = current.steps ?? (current.mechanic === 'open_card' ? game.rules : null);
    if (steps?.length) {
      const guide = make('div', null, 'game-step');
      guide.append(make('p', steps[ui.step]));
      if (ui.step < steps.length - 1) guide.append(button('Siguiente paso', () => {
        ui.step++;
        redraw(ui.step < steps.length - 1 ? 'steps' : hasNext ? 'next' : 'finish');
      }, 'steps'));
      card.append(guide);
    }

    const hints = current.hints ?? [];
    if (ui.hints) {
      const list = make('ol', null, 'game-hints');
      for (const hint of hints.slice(0, ui.hints)) list.append(make('li', hint));
      card.append(list);
    }

    const responses = make('div', null, 'game-response-actions');
    if (ui.hints < hints.length) responses.append(button('Revelar pista', () => {
      ui.hints++;
      redraw(ui.hints < hints.length ? 'hint' : 'answer');
      notify('Pista revelada.');
    }, 'hint'));

    const checking = current.mechanic === 'estimation';
    if (current.answer || current.explanation) {
      const label = checking ? 'cómo comprobar' : preparedMechanics.has(current.mechanic) ? 'respuesta' : 'cierre';
      responses.append(button((ui.answer ? 'Ocultar ' : checking ? 'Ver ' : 'Revelar ') + label, () => {
        ui.answer = !ui.answer;
        if (ui.answer) deck.done(current.id);
        redraw('answer');
        notify(ui.answer ? 'Se reveló el cierre de la ronda.' : 'Se ocultó el cierre de la ronda.');
      }, 'answer'));
    }

    if (responses.childElementCount) card.append(responses);
    if (ui.answer && current.mechanic !== 'true_fiction_deduction') {
      const result = make('section', null, 'game-reveal');
      result.append(make('h3', checking ? 'Cómo comprobarlo' : preparedMechanics.has(current.mechanic) ? 'La respuesta' : 'Para cerrar'));
      if (text(current.answer)) result.append(make('p', current.answer));
      if (text(current.explanation) && current.mechanic !== 'integrated_photo_prompt') result.append(make('p', current.explanation));
      const links = sourceLinks(current.source_ids ?? [], sources);
      if (links) result.append(links);
      card.append(result);
    }
    container.append(card);

    const actions = make('div', null, 'game-actions');
    if (hasNext) actions.append(button(loose ? 'Siguiente carta' : 'Siguiente ronda', () => {
      const following = loose ? deck.next(trail, rounds) : rounds[index + 1];
      saved.index = rounds.indexOf(following);
      saved.card = following.id;
      saved.round = (saved.round ?? 1) + 1;
      if (saved.mode !== 'cooperativo') saved.turn = saved.turn === 'A' ? 'B' : 'A';
      save();
      redraw('round');
    }, 'next', true));
    actions.append(button('Terminar partida', () => end(true), 'finish', !hasNext));
    if (saved.mode !== 'cooperativo') actions.append(button('Cambiar turno', () => {
      saved.turn = saved.turn === 'A' ? 'B' : 'A';
      save();
      redraw('turn');
      notify('Turno ' + saved.turn + '.');
    }, 'turn'));

    function end(completed) {
      delete stored()[game.id];
      save();
      record('finalizar-juego', game.id);
      if (completed) {
        record('completar', directRound?.id ?? game.id);
        // En los juegos abiertos queda anotada además la carta que se jugó.
        if (!directRound && loose && current.game_id) { record('completar', current.id); deck.done(current.id); }
      }
      const label = completed ? 'Partida terminada.' : 'Salieron de la partida.';
      report = { id: selectedId, label };
      redraw();
      container.querySelector('h1')?.focus();
      notify(label);
    }

    actions.append(button('Salir de la partida', () => end(false), 'exit'));
    container.append(actions);
    if (game.rules?.length && !directRound) container.append(gameRules(game));
  }

  return { render };
}
