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
  await page.locator('main a[href^="#juegos/"]').first().click();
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
