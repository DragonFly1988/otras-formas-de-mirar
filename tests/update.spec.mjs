import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticServer } from '../tools/serve.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const current = new URL('../web/', import.meta.url);
const git = (...args) => execFileSync('git', args, { cwd: repo, maxBuffer: 32 * 1024 * 1024 });
const hasTag = tag => { try { git('rev-parse', '--verify', `refs/tags/${tag}`); return true; } catch { return false; } };

async function publishTag(tag, root) {
  for (const path of git('ls-tree', '-r', '--name-only', tag, 'web').toString().split('\n').filter(Boolean)) {
    const target = join(root, path.slice('web/'.length));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, git('show', `${tag}:${path}`));
  }
}

async function serve(root) {
  const prefix = '/prueba-version/';
  const server = createStaticServer({ root, prefix });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, url: `http://127.0.0.1:${server.address().port}${prefix}`, key: `ofdm:${prefix}:paseo:v1` };
}

async function keepSomething(page, url) {
  await page.goto(url + '#explorar/ficha/place.casa-calise');
  await page.getByRole('button', { name: 'Guardar favorito', exact: true }).click();
  await page.goto(url + '#juegos');
  await page.locator('main a.game-card').first().click();
  await page.getByRole('button', { name: 'Empezar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Terminar partida' })).toBeVisible();
}

const stored = (page, key) => page.evaluate(name => JSON.parse(localStorage.getItem(name)), key);

async function expectKept(page, key, before) {
  const after = await stored(page, key);
  expect(after.favorites).toEqual(before.favorites);
  expect(after.gamesProgress).toEqual(before.gamesProgress);
}

test('la versión nueva se ofrece, se puede posponer y conserva guardados y partida', async ({ page, context }, info) => {
  const root = info.outputPath('web');
  await cp(current, root, { recursive: true });
  const { server, url, key } = await serve(root);
  try {
    await page.goto(url);
    await expect(page.getByTestId('offline-status')).toContainText('Disponible sin conexión');
    await keepSomething(page, url);
    const game = page.url();
    const before = await stored(page, key);
    const other = await context.newPage();
    await other.goto(url);

    const html = join(root, 'index.html');
    const sw = join(root, 'sw.js');
    await writeFile(html, (await readFile(html, 'utf8')).replace(/(data-version>)v[0-9][^<]+/, '$1v9.9.9'));
    await writeFile(sw, (await readFile(sw, 'utf8')).replace(/const VERSION = '[^']+'/u, "const VERSION = 'v9.9.9'"));
    await page.bringToFront();
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());

    const banner = page.getByRole('complementary', { name: 'Actualización' });
    await expect(banner).toBeVisible();
    await expect(page.locator('[data-version]')).not.toHaveText('v9.9.9');
    await banner.getByRole('button', { name: 'Más tarde' }).click();
    await expect(banner).toBeHidden();
    await expect(page.getByRole('button', { name: 'Terminar partida' })).toBeVisible();

    await page.locator('#update-footer').click();
    await expect(page.locator('[data-version]')).toHaveText('v9.9.9');
    expect(page.url()).toBe(game);
    await expectKept(page, key, before);
    await expect(page.getByRole('button', { name: 'Terminar partida' })).toBeVisible();

    // La otra pestaña no se recarga sola: avisa y espera.
    await other.bringToFront();
    const notice = other.getByRole('complementary', { name: 'Actualización' });
    await expect(notice).toContainText('se actualizó en otra pestaña');
    await expect(other.locator('[data-version]')).not.toHaveText('v9.9.9');
    await notice.getByRole('button', { name: 'Recargar' }).click();
    await expect(other.locator('[data-version]')).toHaveText('v9.9.9');
    await other.close();

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Terminar partida' })).toBeVisible();
    await expectKept(page, key, before);
  } finally {
    await context.setOffline(false);
    server.close();
  }
});

for (const tag of ['v1.0.0', 'v1.2.0']) {
  test(`quien tiene la ${tag} publicada pasa a la versión nueva sin perder nada`, async ({ page, context }, info) => {
    test.skip(!hasTag(tag), `Falta la etiqueta ${tag} en esta copia del repositorio`);
    test.setTimeout(60_000);
    const root = info.outputPath('web');
    await publishTag(tag, root);
    const { server, url, key } = await serve(root);
    try {
      await page.goto(url);
      await expect(page.getByTestId('offline-status')).toContainText('Disponible sin conexión');
      await keepSomething(page, url);
      const before = await stored(page, key);
      const target = (await readFile(new URL('sw.js', current), 'utf8')).match(/const VERSION = '([^']+)'/)[1];

      await cp(current, root, { recursive: true, force: true });
      await page.evaluate(async () => (await navigator.serviceWorker.ready).update()).catch(() => {});

      // Estas versiones no sabían pedir la actualización: se aplica sola, una única vez.
      await expect(page.locator('[data-version]')).toHaveText(target, { timeout: 20_000 });
      await expectKept(page, key, before);
      // La recarga puede volver a Inicio: la partida se retoma desde ahí con un toque.
      await page.goto(url + '#inicio');
      await page.getByRole('link', { name: /Partida en curso/ }).click();
      await expect(page.getByRole('button', { name: 'Terminar partida' })).toBeVisible();
      await expect.poll(() => page.evaluate(() => caches.keys())).toEqual([`ofdm-shell:${url}:${target}`]);

      await context.setOffline(true);
      await page.reload();
      await expect(page.locator('[data-version]')).toHaveText(target);
      await page.goto(url + '#inicio/cuaderno');
      await expect(page.getByRole('link', { name: 'Casa Calise', exact: true })).toBeVisible();
    } finally {
      await context.setOffline(false);
      server.close();
    }
  });
}

test('quien tiene la v1.3.0 actualiza desde el aviso y conserva guardados y partida', async ({ page, context }, info) => {
  test.skip(!hasTag('v1.3.0'), 'Falta la etiqueta v1.3.0 en esta copia del repositorio');
  test.setTimeout(60_000);
  const root = info.outputPath('web');
  await publishTag('v1.3.0', root);
  const { server, url, key } = await serve(root);
  try {
    await page.goto(url);
    await expect(page.getByTestId('offline-status')).toContainText('Disponible sin conexión');
    await keepSomething(page, url);
    // Una partida detenida en la carta de los cincuenta años, empezada con la versión publicada.
    await page.goto(url + '#juegos/game.two-views');
    await page.getByText('Jugar con turnos o en cooperación', { exact: true }).click();
    await page.getByRole('button', { name: 'Empezar', exact: true }).click();
    await page.getByRole('button', { name: 'Siguiente ronda' }).click();
    await page.getByRole('button', { name: 'Siguiente ronda' }).click();
    await expect(page.locator('.game-round')).toContainText('Algo que probablemente habrá desaparecido.');
    const game = page.url();
    const before = await stored(page, key);
    const target = (await readFile(new URL('sw.js', current), 'utf8')).match(/const VERSION = '([^']+)'/)[1];

    await cp(current, root, { recursive: true, force: true });
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await page.getByRole('complementary', { name: 'Actualización' }).getByRole('button', { name: 'Actualizar ahora' }).click();

    await expect(page.locator('[data-version]')).toHaveText(target, { timeout: 20_000 });
    expect(page.url()).toBe(game);
    await expectKept(page, key, before);
    await expect(page.getByRole('button', { name: 'Terminar partida' })).toBeVisible();
    await expect(page.locator('.game-round')).toContainText('Algo que probablemente habrá desaparecido.');
    await context.setOffline(true);
    await page.goto(url + '#juegos/mazo/azar');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Otra carta' })).toBeVisible();
  } finally {
    await context.setOffline(false);
    server.close();
  }
});

test('quien tiene la v1.4.0 conserva cartas, partidas, favoritos y registros', async ({ page, context }, info) => {
  test.skip(!hasTag('v1.4.0'), 'Falta la etiqueta v1.4.0 en esta copia del repositorio');
  test.setTimeout(60_000);
  const root = info.outputPath('web');
  await publishTag('v1.4.0', root);
  const { server, url, key } = await serve(root);
  try {
    await page.goto(url);
    await expect(page.getByTestId('offline-status')).toContainText('Disponible sin conexión');
    await keepSomething(page, url);
    await page.goto(url + '#juegos/mazo/azar');
    await page.getByRole('button', { name: 'La hicimos' }).click();
    const before = await stored(page, key);
    const events = key.replace(':paseo:v1', ':events:v1');
    const logged = await stored(page, events);
    const target = (await readFile(new URL('sw.js', current), 'utf8')).match(/const VERSION = '([^']+)'/)[1];

    await cp(current, root, { recursive: true, force: true });
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await page.getByRole('complementary', { name: 'Actualización' }).getByRole('button', { name: 'Actualizar ahora' }).click();
    await expect(page.locator('[data-version]')).toHaveText(target, { timeout: 20_000 });
    await expectKept(page, key, before);
    expect((await stored(page, key)).deck.done).toEqual(before.deck.done);
    expect(JSON.stringify(await stored(page, events))).toContain(JSON.stringify(logged).slice(1, 120));

    await context.setOffline(true);
    await page.goto(url + '#mapa');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Otra manera de caminar' })).toBeVisible();
  } finally {
    await context.setOffline(false);
    server.close();
  }
});

test('una copia más vieja entregada por el servidor no se ofrece como versión nueva', async ({ page }, info) => {
  test.skip(!hasTag('v1.3.0'), 'Falta la etiqueta v1.3.0 en esta copia del repositorio');
  const root = info.outputPath('web');
  const stale = info.outputPath('stale');
  await cp(current, root, { recursive: true });
  await publishTag('v1.3.0', stale);
  const { server, url } = await serve(root);
  try {
    await page.goto(url);
    await expect(page.getByTestId('offline-status')).toContainText('Disponible sin conexión');
    await cp(join(stale, 'sw.js'), join(root, 'sw.js'), { force: true });
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.ready).waiting)), { timeout: 15_000 }).toBe(true);
    // Margen mayor que la espera de respuesta de la copia en espera.
    await page.waitForTimeout(2500);
    await expect(page.getByRole('complementary', { name: 'Actualización' })).toBeHidden();
    await expect(page.getByTestId('offline-status')).toContainText('Disponible sin conexión');
  } finally {
    server.close();
  }
});
