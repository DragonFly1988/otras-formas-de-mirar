import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { cp, readFile, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { join } from 'node:path';
import { createStaticServer } from '../tools/serve.mjs';

test('navega con toque, sin desborde, y enlaza todos los prototipos', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./');
  for (const link of ['Ubicación', 'Ruta y mapa', 'Contexto y registro']) {
    const target = page.getByRole('link', { name: link, exact: true }).first();
    if (info.project.name.includes('Android')) await target.tap();
    else await target.click();
    await expect(page.locator('main h1')).toHaveText(link);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('link', { name: 'Portada', exact: true }).click();
  }
  expect(errors).toEqual([]);
});

test('watchPosition cambia y permite recuperar y borrar la posición aproximada', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: -34.608446, longitude: -58.373124, accuracy: 12 });
  await page.goto('./ubicacion.html');
  await expect(page.getByTestId('permission')).toContainText(/concedido/i);
  await page.getByLabel('Guardar posición aproximada durante 24 horas').check();
  await page.getByRole('button', { name: 'Iniciar seguimiento' }).click();
  await expect(page.getByTestId('position')).toContainText('-34.60845');
  await context.setGeolocation({ latitude: -34.600312, longitude: -58.370421 });
  await expect(page.getByTestId('position')).toContainText('-34.60031');
  await page.getByRole('button', { name: 'Detener seguimiento' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Usar última posición' }).click();
  await expect(page.getByTestId('position')).toContainText(/-34\.600.*guardada/i);
  await page.getByRole('button', { name: 'Borrar última posición' }).click();
  await expect(page.getByRole('button', { name: 'Usar última posición' })).toBeDisabled();
});

test('denegación real de Chromium con protocolo DevTools y alternativa manual', async ({ page, context, baseURL }) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Browser.setPermission', { origin: new URL(baseURL).origin, permission: { name: 'geolocation' }, setting: 'denied' });
  try {
    await page.goto('./ubicacion.html');
    await page.getByRole('button', { name: 'Iniciar seguimiento' }).click();
    await expect(page.getByTestId('geo-status')).toContainText('Ubicación rechazada');
    await page.getByLabel('Latitud').fill('-34.601');
    await page.getByLabel('Longitud').fill('-58.379');
    await page.getByRole('button', { name: 'Usar ubicación manual' }).click();
    await expect(page.getByTestId('position')).toContainText(/-34\.601.*manual/i);
  } finally {
    await cdp.send('Browser.resetPermissions');
  }
});

test('ruta real guardada, desvíos y apertura externa controlada', async ({ page, context }) => {
  await context.route('https://www.google.com/maps/dir/**', route => route.fulfill({ body: 'Maps interceptado' }));
  await page.goto('./ruta.html');
  await expect(page.getByTestId('route-status')).toContainText(/captura peatonal/i);
  await expect(page.locator('.leaflet-overlay-pane path').first()).toBeAttached();
  const link = page.getByRole('link', { name: 'Abrir en Google Maps' });
  const base = new URL(await link.getAttribute('href'));
  expect(base.searchParams.get('travelmode')).toBe('walking');
  await page.getByLabel('Desvío adicional máximo (m)').fill('600');
  await page.getByRole('button', { name: 'Calcular opciones' }).click();
  await expect(page.locator('#options')).not.toContainText('Punto C');
  await page.getByLabel('Distancia máxima a la ruta (m)').fill('1000');
  await page.getByLabel('Desvío adicional máximo (m)').fill('400');
  await page.getByRole('button', { name: 'Calcular opciones' }).click();
  await expect(page.locator('#options')).not.toContainText('Punto C');
  await page.getByLabel('Desvío adicional máximo (m)').fill('600');
  await page.getByRole('button', { name: 'Calcular opciones' }).click();
  await expect(page.locator('#options')).toContainText('Punto C');
  await page.getByRole('button', { name: 'Usar estas paradas' }).first().click();
  const expected = new URL(await link.getAttribute('href'));
  expect(expected.searchParams.get('waypoints')).toBeTruthy();
  const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  await expect(popup.locator('body')).toContainText('Maps interceptado');
  expect(new URL(popup.url()).searchParams.get('waypoints')).toBe(expected.searchParams.get('waypoints'));
});

test('fallo de servicio peatonal mantiene disponible la captura', async ({ page, context }) => {
  await context.route('https://routing.openstreetmap.de/**', route => route.abort());
  await page.goto('./ruta.html');
  await page.getByRole('button', { name: 'Consultar ruta en línea' }).click();
  await expect(page.getByTestId('route-status')).toContainText(/Se conserva la captura/i);
  await expect(page.locator('.leaflet-overlay-pane path').first()).toBeAttached();
});

test('JSON externo válido y rechazo de JSON inválido sin perder el catálogo', async ({ page, context }) => {
  await context.route('https://contenido.example.test/**', route => route.fulfill({
    headers: { 'access-control-allow-origin': '*' },
    json: route.request().url().includes('valido') ? { version: 1, items: [{ id: 'banco', title: 'Banco de prueba', lat: 0, lng: 0 }] } : { version: 2 },
  }));
  await page.goto('./contexto.html');
  await expect(page.getByTestId('catalog-status')).toContainText('Catálogo incluido');
  await page.getByLabel('URL del catálogo JSON').fill('https://contenido.example.test/valido.json');
  await page.getByRole('button', { name: 'Cargar JSON' }).click();
  await expect(page.getByRole('option', { name: 'Banco de prueba' })).toBeAttached();
  await page.getByLabel('URL del catálogo JSON').fill('https://contenido.example.test/error.json');
  await page.getByRole('button', { name: 'Cargar JSON' }).click();
  await expect(page.getByTestId('catalog-status')).toContainText('Se conserva el catálogo');
  await expect(page.getByRole('option', { name: 'Banco de prueba' })).toBeAttached();
});

test('hora de Buenos Aires, temas y registro persistente, exportable y borrable', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-05T02:59:00Z') });
  await page.goto('./contexto.html');
  await expect(page.getByTestId('local-time')).toContainText('2026-12-04 23:59');
  await page.clock.fastForward(61_000);
  await page.getByRole('button', { name: 'Actualizar contexto' }).click();
  await expect(page.getByTestId('local-time')).toContainText('2026-12-05 00:00');
  await page.getByRole('combobox', { name: 'Ambientación', exact: true }).selectOption('nocturno');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'nocturno');
  for (const action of ['Mostrar', 'Consultar', 'Seleccionar', 'Descartar', 'Completar']) {
    await page.getByRole('button', { name: action, exact: true }).click();
  }
  await expect(page.getByTestId('event-count')).toHaveText('5 eventos');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'nocturno');
  await expect(page.getByTestId('event-count')).toHaveText('5 eventos');
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar JSON' }).click(),
  ]);
  const saved = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(saved.events.map(event => event.type)).toEqual(['mostrar','consultar','seleccionar','descartar','completar']);
  expect(saved.events.every(event => Object.keys(event).sort().join() === 'at,itemId,type')).toBe(true);
  await page.getByRole('button', { name: 'Borrar registros' }).click();
  await page.getByRole('button', { name: 'Confirmar borrado' }).click();
  await expect(page.getByTestId('event-count')).toHaveText('0 eventos');
  await page.reload();
  await expect(page.getByTestId('event-count')).toHaveText('0 eventos');
});

test('Service Worker precarga toda la base y permite navegar tras desconexión', async ({ page, context }) => {
  await page.goto('./');
  await expect(page.getByTestId('offline-status')).toContainText('Disponible sin conexión');
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Otras formas de mirar' })).toBeVisible();
  await page.getByRole('link', { name: 'Ruta y mapa' }).first().click();
  await expect(page.getByTestId('route-status')).toContainText('Captura peatonal');
  await page.getByRole('link', { name: 'Contexto y registro' }).first().click();
  await expect(page.getByTestId('catalog-status')).toContainText('Catálogo incluido');
  await page.getByRole('link', { name: 'Ubicación', exact: true }).first().click();
  await page.getByLabel('Latitud').fill('0');
  await page.getByLabel('Longitud').fill('0');
  await page.getByRole('button', { name: 'Usar ubicación manual' }).click();
  await expect(page.getByTestId('position')).toContainText('manual');
});

test('primera visita requiere red y una ruta desconocida devuelve 404', async ({ page, context, request }) => {
  await context.setOffline(true);
  await expect(page.goto('./')).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/);
  await context.setOffline(false);
  await page.goto('./');
  await expect(page.getByTestId('offline-status')).toContainText('Disponible sin conexión');
  const missing = await request.get('./no-existe.html');
  expect(missing.status()).toBe(404);
});

test('actualización del Service Worker, caché aislada y reapertura offline', async ({ page, context }, info) => {
  const root = info.outputPath('web');
  await cp(new URL('../web/', import.meta.url), root, { recursive: true });
  const prefix = '/prueba-actualizacion/';
  const server = createStaticServer({ root, prefix });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}${prefix}`;
  const sentinel = 'ofdm-shell:https://example.test/otro/:v1';
  const title = 'Otras formas de mirar · actualización';
  try {
    await page.goto(url);
    await expect(page.getByTestId('offline-status')).toContainText('Disponible sin conexión');
    const secondTab = await context.newPage();
    await secondTab.goto(url);
    await page.evaluate(key => caches.open(key), sentinel);
    const html = join(root, 'index.html');
    const sw = join(root, 'sw.js');
    await writeFile(html, (await readFile(html, 'utf8')).replace('>Otras formas de mirar</h1>', `>${title}</h1>`));
    await writeFile(sw, (await readFile(sw, 'utf8')).replace(/const VERSION = '[^']+'/u, "const VERSION = 'prueba-v2'"));
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await expect(page.getByTestId('offline-status')).toContainText('Actualización preparada');
    await expect(page.locator('h1')).toHaveText('Otras formas de mirar');
    await page.close();
    await secondTab.reload();
    await expect(secondTab.locator('h1')).toHaveText('Otras formas de mirar');
    await secondTab.close();
    const updated = await context.newPage();
    await updated.goto(url);
    await expect(updated.getByTestId('offline-status')).toContainText('Disponible sin conexión');
    await context.setOffline(true);
    await updated.reload();
    await expect(updated.locator('h1')).toHaveText(title);
    const keys = await updated.evaluate(() => caches.keys());
    expect(keys.sort()).toEqual([sentinel, `ofdm-shell:${url}:prueba-v2`].sort());
  } finally {
    await context.setOffline(false);
    server.close();
  }
});

test('accesibilidad automatizada, teclado y presupuesto de carga', async ({ page }) => {
  test.setTimeout(60_000);
  const tags = ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'];
  for (const path of ['./', './ubicacion.html', './ruta.html', './contexto.html']) {
    await page.goto(path);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Saltar al contenido' })).toBeFocused();
    const result = await new AxeBuilder({ page }).withTags(tags).analyze();
    expect(result.violations.map(({ id, nodes }) => [id, nodes.map(node => node.target)]), path).toEqual([]);
  }
  const theme = page.getByRole('combobox', { name: 'Ambientación', exact: true });
  for (const key of ['naturalista','explorador','artistico','literario','ludico','nocturno']) {
    await theme.selectOption(key);
    const result = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    expect(result.violations, key).toEqual([]);
  }
  await page.goto('./');
  const entries = await page.evaluate(() => [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')]
    .filter(entry => entry.initiatorType !== 'fetch'));
  const bytes = entries.reduce((total, entry) => total + entry.decodedBodySize, 0);
  expect(bytes).toBeGreaterThan(0);
  expect(bytes).toBeLessThan(30 * 1024);
  expect(entries.length).toBeLessThan(13);
});
