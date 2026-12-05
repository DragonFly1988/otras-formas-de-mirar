import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { chromium, devices } from '@playwright/test';

const scenarios = {
  games: [
    { id: 'game.logic-duel', title: 'Enigma breve', rules: ['Resuelvan el enunciado.'] },
    { id: 'game.secret-frame', title: 'La fotografía secreta', rules: ['A da pistas.', 'B propone un encuadre.'] },
    { id: 'game.documented-or-fiction', title: 'Tres relatos', rules: ['Adivinen el hecho.'] },
    { id: 'game.botanical-chronology', title: 'Memoria del Botánico', rules: ['Ordenen los hitos.'] },
    { id: 'game.two-views', title: 'Una premisa, dos miradas', rules: ['Alternen roles.'] },
  ],
  game_content: [
    { id: 'gc-first', game_id: 'game.logic-duel', mechanic: 'lateral_logic', title: 'Primer enigma', prompt: 'Enunciado de prueba.', answer: 'Una solución.', hints: ['Pista A.', 'Pista B.'] },
    { id: 'gc-next', game_id: 'game.logic-duel', mechanic: 'lateral_logic', title: 'Segundo enigma', prompt: 'Otro enunciado.', answer: 'Otra solución.' },
    { id: 'gc-story', game_id: 'game.documented-or-fiction', mechanic: 'true_fiction_deduction', title: 'Primera historia', prompt: 'Elegí el hecho.', answer: 'story-true', story_options: [{story_id: 'story-true'}, {story_id: 'story-madeup'}] },
    { id: 'gc-timeline', game_id: 'game.botanical-chronology', mechanic: 'timeline_ordering', title: 'Hitos', prompt: 'Ordenen: casona (1881); proyecto (1892); inauguración (1898).', answer: '1881, 1892 y 1898.' },
    { id: 'gc-101', game_id: 'game.two-views', mechanic: 'integrated_photo_prompt', title: 'Dentro de cincuenta años', prompt: 'Dentro de cincuenta años:\n\nAlgo que seguirá existiendo.\nAlgo que probablemente habrá desaparecido.\nAlgo cuya existencia dependa de cómo se lo mire.' },
  ],
  cards: [
    { id: 'carta.foto-uno', game_id: 'game.secret-frame', mechanic: 'open_card', title: 'Primera foto', prompt: 'Piensen una foto chica.' },
    { id: 'carta.foto-dos', game_id: 'game.secret-frame', mechanic: 'open_card', title: 'Segunda foto', prompt: 'Piensen una foto grande.', twist: 'Cambien de lugar.' },
    { id: 'carta.foto-tres', game_id: 'game.secret-frame', mechanic: 'open_card', title: 'Tercera foto', prompt: 'Piensen una foto torcida.' },
  ],
  stories: [
    {id: 'story-true', text: 'La casona antecede al jardín.', is_fiction: false, source_ids: ['museum']},
    {id: 'story-madeup', text: 'Thays diseñó una máquina del tiempo.', is_fiction: true},
  ],
  sources: [{id: 'museum', title: 'Museo', url: 'https://example.org/museo'}],
};
const scripts = new URL('../web/js/', import.meta.url);
const html = `<!doctype html><html lang="es-AR"><meta name="viewport" content="width=device-width, initial-scale=1"><main id="game"></main>
<script type="module">
let view;
window.renderGame = async function(id) {
  if (!view) {
    const { createGamesView } = await import('/games-view.js');
    const data = ${JSON.stringify(scenarios)};
    const state = JSON.parse(sessionStorage.getItem('state') ?? '{}');
    window.events = [];
    view = createGamesView({ data, state, save() { sessionStorage.setItem('state', JSON.stringify(state)); },
      record(type, id) { events.push({ type, id }); }, notify() {}, open() {} });
  }
  view.render(document.querySelector('main'), id);
};
</script>`;
let browser;
let server;
let url;

before(async () => {
  server = createServer(async (req, res) => {
    if (/^\/[\w-]+\.js$/.test(req.url)) {
      try {
        const script = await readFile(new URL('.' + req.url, scripts));
        res.writeHead(200, {'Content-Type': 'text/javascript'}).end(script);
      } catch {
        res.writeHead(404).end();
      }
    } else res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ channel: process.env.OFDM_BROWSER_CHANNEL || undefined });
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => server?.close(resolve));
});

async function go(t, id) {
  const page = await browser.newPage({ ...devices['Pixel 7'] });
  t.after(() => page.close());
  await page.goto(url);
  await page.waitForFunction(() => typeof window.renderGame === 'function');
  await page.evaluate((game) => window.renderGame(game), id);
  return page;
}

test('enigma revela pistas de a una, oculta la respuesta y finaliza tras otro turno', async (t) => {
  const page = await go(t, 'game.logic-duel');
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Empezar').click();
  assert.equal(await page.getByText('Una solución.', { exact: true }).count(), 0);
  await button('Revelar pista').click();
  await page.getByText('Pista A.', { exact: true }).waitFor();
  assert.equal(await page.getByText('Pista B.', { exact: true }).count(), 0);
  await button('Revelar respuesta').click();
  await page.getByText('Una solución.', { exact: true }).waitFor();
  await button('Ocultar respuesta').click();
  assert.equal(await page.getByText('Una solución.', { exact: true }).count(), 0);
  await button('Siguiente ronda').click();
  await page.getByRole('heading', { name: 'Segundo enigma' }).waitFor();
  await page.getByText('Turno B', { exact: true }).waitFor();
  await button('Terminar partida').click();
  await page.getByText('Partida terminada.', { exact: true }).waitFor();
  const events = await page.evaluate(() => window.events);
  assert.ok(events.some((event) => event.type === 'completar' && event.id === 'game.logic-duel'));
});

test('la observación abre con una carta y permite usar los pasos guiados', async (t) => {
  const page = await go(t, 'game.secret-frame');
  const initial = await page.locator('.game-prompt').innerText();
  await page.getByRole('button', { name: 'Otra carta' }).click();
  assert.notEqual(await page.locator('.game-prompt').innerText(), initial);
  await page.getByText('Jugar con turnos o en cooperación', {exact:true}).click();
  await page.getByRole('button', { name: 'Empezar' }).click();
  await page.getByRole('button', { name: 'Siguiente paso' }).click();
  await page.getByText('B propone un encuadre.', { exact: true }).filter({ visible: true }).waitFor();
  await page.getByRole('button', { name: 'Salir de la partida' }).click();
  await page.getByRole('button', { name: 'Otra carta' }).waitFor();
  const events = await page.evaluate(() => window.events.map(event => event.type));
  assert.ok(!events.includes('completar'));
});

test('los relatos revelan cuáles son ficción y enlazan el hecho a su fuente', async (t) => {
  const page = await go(t, 'game.documented-or-fiction');
  await page.getByRole('button', { name: 'Empezar' }).click();
  await page.getByRole('radio', { name: /La casona/ }).check();
  assert.equal(await page.getByText('Ficción', { exact: true }).count(), 0);
  await page.getByRole('button', { name: 'Revelar respuesta' }).click();
  await page.getByText('Ficción', { exact: true }).waitFor();
  await page.getByText('Relato documentado', { exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Museo' }).getAttribute('href'), 'https://example.org/museo');
});

test('el enlace a los cincuenta años mantiene juntas las tres miradas', async (t) => {
  const page = await go(t, 'gc-101');
  await page.getByRole('heading', { name: 'Dentro de cincuenta años' }).waitFor();
  const prompt = page.locator('.game-prompt');
  assert.match(await prompt.innerText(), /Algo que seguirá existiendo\.\s+Algo que probablemente habrá desaparecido\.\s+Algo cuya existencia dependa de cómo se lo mire\./);
});


test('la cronología permite mover hitos antes de revelar su orden', async (t) => {
  const page = await go(t, 'game.botanical-chronology');
  await page.getByRole('button', { name: 'Empezar' }).click();
  const items = page.locator('.game-timeline > li > span:first-child');
  assert.deepEqual(await items.allTextContents(), ['inauguración (1898)', 'proyecto (1892)', 'casona (1881)']);
  await page.getByRole('button', { name: 'Subir «casona (1881)»' }).click();
  await page.getByRole('button', { name: 'Subir «casona (1881)»' }).click();
  assert.equal(await items.first().textContent(), 'casona (1881)');
  await page.getByRole('button', { name: 'Revelar respuesta' }).click();
  await page.getByText('1881, 1892 y 1898.', { exact: true }).waitFor();
});

test('al recargar se conserva la ronda cooperativa', async (t) => {
  const page = await go(t, 'game.logic-duel');
  await page.getByRole('combobox', { name: /Modo de juego/ }).selectOption('cooperativo');
  await page.getByRole('button', { name: 'Empezar' }).click();
  await page.getByRole('button', { name: 'Siguiente ronda' }).click();
  await page.reload();
  await page.waitForFunction(() => typeof window.renderGame === 'function');
  await page.evaluate(() => window.renderGame('game.logic-duel'));
  await page.getByRole('heading', { name: 'Segundo enigma' }).waitFor();
  await page.getByText('En cooperación', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Cambiar turno' }).count(), 0);
});

test('al recargar se conservan las pistas y la respuesta ya reveladas', async (t) => {
  const page = await go(t, 'game.logic-duel');
  await page.getByRole('button', { name: 'Empezar' }).click();
  await page.getByRole('button', { name: 'Revelar pista' }).click();
  await page.getByRole('button', { name: 'Revelar respuesta' }).click();
  await page.reload();
  await page.waitForFunction(() => typeof window.renderGame === 'function');
  await page.evaluate(() => window.renderGame('game.logic-duel'));
  await page.getByText('Pista A.', { exact: true }).waitFor();
  await page.getByText('Una solución.', { exact: true }).waitFor();
  assert.equal(await page.getByText('Pista B.', { exact: true }).count(), 0);
});
test('empezar por turnos conserva la carta elegida y la anota al terminar', async (t) => {
  const page = await go(t, 'game.secret-frame');
  await page.getByRole('button', { name: 'Otra carta' }).click();
  await page.getByRole('button', { name: 'Otra carta' }).click();
  const chosen = await page.locator('article h2').innerText();
  await page.getByText('Jugar con turnos o en cooperación', {exact:true}).click();
  await page.getByRole('button', { name: 'Empezar' }).click();
  await page.getByRole('heading', { name: chosen }).waitFor();
  await page.getByRole('button', { name: 'Terminar partida' }).click();
  const done = await page.evaluate(() => window.events.filter(event => event.type === 'completar').map(event => event.id));
  assert.equal(done[0], 'game.secret-frame');
  assert.match(done[1], /^carta\.foto-/);
});

test('la baraja no repite hasta dar la vuelta, permite volver y anota la carta hecha', async (t) => {
  const page = await go(t, 'game.secret-frame');
  const title = () => page.locator('article h2').innerText();
  const seen = [await title()];
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Otra carta' }).click();
    seen.push(await title());
  }
  assert.equal(new Set(seen).size, 3);
  await page.getByRole('button', { name: 'Anterior' }).click();
  assert.equal(await title(), seen[1]);
  await page.getByRole('button', { name: 'La hicimos' }).click();
  await page.getByText('Anotada en tu cuaderno.', { exact: true }).waitFor();
  const done = await page.evaluate(() => window.events.filter(event => event.type === 'completar').map(event => event.id));
  assert.equal(done.length, 1);
  assert.match(done[0], /^carta\.foto-/);
});

test('la carta elegida desde su enlace es la que se muestra', async (t) => {
  const page = await go(t, 'carta.foto-dos');
  await page.getByRole('heading', { name: 'Segunda foto', level: 1 }).waitFor();
  await page.getByText('Cambien de lugar.', { exact: false }).waitFor();
});
