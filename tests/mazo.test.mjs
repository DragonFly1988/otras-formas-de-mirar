import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { applyEditorial, createDeck, createDecks, cardFor, moods } from '../web/js/mazo.js';

const load = async file => JSON.parse(await readFile(new URL('../web/data/' + file, import.meta.url), 'utf8'));
const edits = await load('cartas.json');
const original = await load('experiencias.json');
const data = applyEditorial(structuredClone(original), edits);
const eventId = /^[a-zA-Z][a-zA-Z0-9_.-]{0,159}$/;

const pile = ['a','b','c','d'].map(id => ({id}));
function memory(now = () => 1000) {
  const state = {}, shown = [];
  return {state, shown, deck: createDeck(state, () => {}, (type, id) => shown.push(id), now)};
}

test('la baraja recorre toda la pila antes de repetir y no repite la carta a la vista', () => {
  for (let round = 0; round < 30; round++) {
    const {deck} = memory();
    const first = [deck.current('k', pile), ...[1,2,3].map(() => deck.next('k', pile))].map(card => card.id);
    assert.equal(new Set(first).size, 4);
    assert.notEqual(deck.next('k', pile).id, first[3]);
  }
});

test('volver y avanzar recorre las mismas cartas sin sacar nuevas', () => {
  const {deck, shown} = memory();
  const a = deck.current('k', pile).id, b = deck.next('k', pile).id;
  assert.equal(deck.previous('k', pile).id, a);
  assert.equal(deck.hasPrevious('k', pile), false);
  assert.equal(deck.next('k', pile).id, b);
  assert.deepEqual(shown, [a, b]);
});

test('lo ya hecho queda para el final y la memoria vence a las doce horas', () => {
  let time = 0;
  const {deck, state} = memory(() => time);
  deck.done('a');
  const drawn = [deck.current('k', pile), deck.next('k', pile), deck.next('k', pile), deck.next('k', pile)].map(card => card.id);
  assert.ok(!drawn.includes('a'));
  time = 13 * 60 * 60 * 1000;
  assert.equal(deck.isDone('a'), false);
  assert.deepEqual(state.deck.seen, []);
});

test('la capa editorial conserva identificadores y no toca el catálogo documentado', () => {
  const known = new Set([...original.games, ...original.game_content, ...original.prompts].map(item => item.id));
  for (const id of Object.keys(edits.overrides)) assert.ok(known.has(id), id);
  assert.equal(new Set(edits.cards.map(card => card.id)).size, edits.cards.length);
  for (const card of edits.cards) {
    assert.match(card.id, eventId);
    assert.ok(!known.has(card.id) && card.title && card.prompt && card.moods.length, card.id);
    assert.ok(card.moods.every(name => moods.some(([id]) => id === name)), card.id);
  }
  assert.deepEqual(data.prompts.map(item => item.id), original.prompts.map(item => item.id));
  assert.equal(data.game_content.length, original.game_content.length);
  const fifty = list => list.find(item => item.id === 'prompt.fifty-years');
  assert.equal(fifty(data.prompts).text, fifty(original.prompts).text);
  const photo = list => list.find(item => item.id === 'gc-101');
  assert.equal(photo(data.game_content).prompt, photo(original.game_content).prompt);
});

test('sin archivo editorial la aplicación conserva los textos documentados', () => {
  const plain = applyEditorial(structuredClone(original), null);
  assert.deepEqual(plain.cards, []);
  assert.deepEqual(plain.prompts, original.prompts);
});

test('cada juego abierto tiene cartas propias y ningún texto delata campos vacíos', () => {
  const open = ['two-views','secret-frame','crossed-interpretations','imaginary-museum','impossible-city',
    'invisible-connection','form-infiltrator','five-clues','gentle-anachronism','abstract-description'];
  for (const name of open) assert.ok(data.cards.filter(card => card.game_id === 'game.' + name).length >= 5, name);
  for (const game of data.games) assert.doesNotMatch(String(game.materials ?? ''), /ningun/i, game.id);
  const puzzles = data.game_content.filter(item => item.mechanic === 'lateral_logic');
  assert.equal(new Set(puzzles.map(item => item.hints.join())).size, puzzles.length);
  for (const item of puzzles) assert.ok(item.answer && item.hints.length === 2, item.id);
});

test('cada pila tiene variedad y las fichas reciben una carta estable', () => {
  const decks = createDecks(data);
  for (const [name] of moods) assert.ok(decks.pool(name).length >= 20, name);
  for (const name of ['libros','pausa','escultura','ciudad','jardin','caminando']) assert.ok(decks.pool(name).length >= 4, name);
  assert.ok(decks.pool('azar').every(item => !item.context));
  const sculpture = data.objects[0];
  assert.equal(cardFor(data, sculpture).context, 'escultura');
  assert.equal(cardFor(data, sculpture).card.id, cardFor(data, sculpture).card.id);
  assert.equal(cardFor(data, {id:'x', type:'place', categories:['transporte']}), null);
});
