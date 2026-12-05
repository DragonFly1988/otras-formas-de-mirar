import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { distance, nearRoute } from '../web/js/geometry.js';

const walking = JSON.parse(await readFile(new URL('../web/data/walking.json', import.meta.url), 'utf8'));
const direct = walking.routes.find(route => route.id === 'route.direct').geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
const along = metres => {
  let walked = 0;
  for (let i = 1; i < direct.length; i += 1) {
    const step = distance(direct[i - 1], direct[i]);
    if (walked + step >= metres) {
      const t = (metres - walked) / step;
      return { lat: direct[i - 1].lat + (direct[i].lat - direct[i - 1].lat) * t, lng: direct[i - 1].lng + (direct[i].lng - direct[i - 1].lng) * t };
    }
    walked += step;
  }
  return direct.at(-1);
};
const away = (metres, offset) => {
  for (const [y, x] of [[0, 1], [0, -1], [1, 1], [-1, -1]]) {
    const p = { lat: along(metres).lat + y * offset / 111000, lng: along(metres).lng + x * offset / 91500 };
    if (nearRoute(p, direct).offsetM > offset * .7) return p;
  }
  throw new Error('sin punto apartado');
};

async function openMap(page) {
  await page.clock.install({ time: new Date('2026-12-05T11:30:00-03:00') });
  await page.goto('./#mapa');
  await page.getByRole('button', { name: 'Ahora no', exact: true }).click();
  await expect(page.getByRole('button', { name: /Directa guardada/ })).toHaveAttribute('aria-pressed', 'true');
}
const pressed = page => page.locator('.ofdm-route-option[aria-pressed="true"]');
const shape = (page, id) => page.locator(`[data-shape="${id}"]`);
const state = page => page.evaluate(() => JSON.parse(localStorage.getItem('ofdm:/otras-formas-de-mirar/:paseo:v1')));
async function search(page, query) {
  await page.getByLabel('Buscar destino').fill(query);
  await page.getByRole('list', { name: 'Resultados de la búsqueda' }).getByRole('button').first().click();
}

test('se generan caminos distintos, se comparan y se eligen tocando el trazado', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await openMap(page);
  await shape(page, 'otro').click();
  await expect(pressed(page)).toContainText('Por otro lado');
  await expect(pressed(page)).toContainText('% igual a la directa');
  await expect(pressed(page)).toContainText('vs. directa');
  await shape(page, 'zigzag').click();
  await expect(pressed(page)).toContainText('Zigzag');
  await shape(page, 'deriva').click();
  await expect(pressed(page)).toContainText('Deriva 1');
  await shape(page, 'deriva').click();
  await expect(pressed(page)).toContainText('Deriva 2');
  await expect(page.locator('.ofdm-route-option')).toHaveCount(6);

  await page.locator('.map-stage').evaluate(node => node.scrollIntoView({ block: 'start' }));
  // Busca un punto de un trazado alternativo que no esté tapado por marcadores ni controles.
  const target = await page.evaluate(() => {
    for (const path of document.querySelectorAll('path.ofdm-route-hit')) {
      const length = path.getTotalLength();
      for (let i = 1; i < 40; i += 1) {
        const p = path.getPointAtLength(length * i / 40).matrixTransform(path.getScreenCTM());
        if (document.elementFromPoint(p.x, p.y) === path) return { x: p.x, y: p.y, id: path.dataset.route };
      }
    }
    return null;
  });
  expect(target).not.toBeNull();
  await page.mouse.click(target.x, target.y);
  await expect(pressed(page)).toHaveAttribute('data-route', target.id);
  expect(errors).toEqual([]);
});

test('los hallazgos se ven antes de elegir y la lista y el mapa se señalan entre sí', async ({ page }) => {
  await openMap(page);
  await expect(page.getByRole('button', { name: /Vía Museo Xul Solar/ })).toContainText(/lugares al paso: /);
  await expect(page.getByRole('heading', { name: 'En el camino, en orden' })).toBeVisible();
  const row = page.locator('.map-nearby .map-point-row').nth(1);
  await expect(row).toContainText(/de recorrido · unos \d+ min · a \d+ m del trazado/);
  const id = await row.getAttribute('data-place');
  await row.click();
  const preview = page.locator('.map-preview');
  await expect(preview).toContainText(/Nº 2 en el recorrido/i);
  await expect(preview).toContainText('en línea recta desde la partida');
  await expect(preview).toContainText('Sobre el recorrido faltan');
  await expect(preview).toContainText(/Desvío a pie calculado|Pasar por acá, por calles/);
  await expect(page.locator('.leaflet-marker-icon .map-pin.selected')).toBeVisible();
  await expect(page.locator(`.map-nearby [data-place="${id}"]`)).toHaveAttribute('aria-current', 'true');
  const title = await preview.getByRole('heading').textContent();
  await preview.getByRole('button', { name: 'Descubrir', exact: true }).click();
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Volver al mapa' }).click();
  await expect(page.locator('.map-preview')).toContainText(title);
  await expect(page.getByRole('button', { name: /Directa guardada/ })).toHaveAttribute('aria-pressed', 'true');
});

test('varias paradas, una visitada y todo sigue después de recargar', async ({ page }) => {
  await openMap(page);
  for (const name of ['Cadore', 'Xul Solar']) {
    await search(page, name);
    await page.locator('.map-preview').getByRole('button', { name: 'Pasar por acá', exact: true }).click();
  }
  await expect(page.locator('.walk-stop-list li')).toHaveCount(2);
  await expect(pressed(page)).toContainText('Con sus paradas');
  const first = await page.locator('.walk-stop-list li strong').first().textContent();
  await page.getByRole('button', { name: 'Marcar como visitada: ' + first }).click();
  await expect(page.locator('.walk-stop-list li')).toHaveCount(1);
  await expect(page.locator('.walk-stop-done')).toContainText('visitada');
  const maps = await page.getByRole('link', { name: 'Abrir Google Maps' }).getAttribute('href');
  expect(new URL(maps).searchParams.get('waypoints').split('|')).toHaveLength(1);
  const length = await pressed(page).locator('.route-measure').textContent();
  await page.reload();
  await expect(page.locator('.walk-stop-list li')).toHaveCount(1);
  await expect(pressed(page).locator('.route-measure')).toHaveText(length);
  // Cambiar de partida conserva las paradas pendientes.
  await page.getByText('Elegir ubicación manual', { exact: true }).click();
  await page.getByLabel('Punto público').selectOption({ label: 'Casa Calise' });
  await expect(page.locator('.walk-stop-list li')).toHaveCount(1);
});

test('supermercados y kioscos durante el recorrido, con su fuente y sin darlos por abiertos', async ({ page }) => {
  await openMap(page);
  for (const [need, label] of [['kiosco', 'Kiosco'], ['super', 'Supermercado']]) {
    await page.locator(`[data-need="${need}"]`).click();
    const found = page.locator('.walk-found .map-point-row');
    await expect(found.first()).toContainText(label);
    await expect(found.first()).toContainText(/del trazado/);
    await expect(page.locator('.walk-needs')).toContainText('No confirman que sigan existiendo');
    await expect(page.locator('.leaflet-marker-icon .pin-util').first()).toBeAttached();
  }
  await page.locator('.walk-found .map-point-row').first().click();
  await page.locator('.map-preview').getByRole('button', { name: 'Pasar por acá', exact: true }).click();
  await expect(page.locator('.walk-stop-list li')).toHaveCount(1);
});

test('el avance sigue la ubicación, reconoce el desvío y ofrece seguir desde donde están', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  const move = async (p, accuracy = 10) => context.setGeolocation({ latitude: p.lat, longitude: p.lng, accuracy });
  await move(along(0));
  await openMap(page);
  await page.getByRole('button', { name: 'Seguir mi ubicación' }).click();
  const note = page.locator('.walk-state');
  await move(along(700));
  await expect(note).toContainText('Van sobre el recorrido');
  const reached = (await state(page)).progress.alongM;
  expect(reached).toBeGreaterThan(600);

  await page.clock.fastForward(20_000);
  await move(away(850, 85));
  await expect(note).toContainText('Un poco apartados');

  await page.clock.fastForward(20_000);
  await move(away(900, 700), 900);
  await expect(page.locator('.walk-away')).toHaveCount(0);

  await page.clock.fastForward(20_000);
  await move(away(1000, 500));
  await expect(page.locator('.walk-away')).toContainText('explorando fuera del recorrido');
  expect((await state(page)).progress.alongM).toBeGreaterThan(reached - 50);
  await page.getByRole('button', { name: 'Seguir explorando' }).click();
  await expect(page.locator('.walk-away')).toHaveCount(0);
  await page.getByRole('button', { name: 'Ver opciones' }).click();

  // Pantalla apagada: al volver se toma la posición nueva y se conserva el destino.
  const visibility = value => page.evaluate(next => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => next });
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);
  await visibility('hidden');
  await page.clock.fastForward(600_000);
  await move(away(1900, 400));
  await visibility('visible');
  await expect.poll(async () => (await state(page)).progress.offsetM).toBeGreaterThan(200);
  await expect(page.getByRole('button', { name: /Cambiar destino: Jardín Botánico/ })).toBeVisible();
  await page.getByRole('button', { name: 'Ir al destino desde acá' }).click();
  await expect(pressed(page)).toContainText('Al destino desde acá');
  await expect(page.locator('.walk-state')).toContainText('Van sobre el recorrido');
});

test('si el proveedor falla quedan las rutas calculadas en el teléfono', async ({ page, context }) => {
  let asked = 0;
  await context.route('https://routing.openstreetmap.de/**', route => { asked += 1; return route.abort(); });
  await openMap(page);
  await search(page, 'Cadore');
  await page.locator('.map-preview').getByRole('button', { name: 'Ir hasta acá', exact: true }).click();
  await expect(pressed(page)).toContainText('Directa por calles');
  expect(asked).toBe(0);
  await page.getByRole('button', { name: 'Consultar ruta a pie en línea' }).click();
  await expect(page.getByText(/El servicio no respondió/)).toBeVisible();
  await expect(pressed(page)).toContainText('Directa por calles');
});

test('sin conexión se calcula el camino y se buscan comercios', async ({ page, context }) => {
  await page.goto('./');
  await expect(page.getByTestId('offline-status')).toContainText('Disponible sin conexión');
  await context.setOffline(true);
  try {
    await page.goto('./#mapa');
    await page.reload();
    await search(page, 'Cadore');
    await page.locator('.map-preview').getByRole('button', { name: 'Ir hasta acá', exact: true }).click();
    await expect(pressed(page)).toContainText('Directa por calles');
    await shape(page, 'escalonado').click();
    await expect(page.locator('.walk-forms')).toBeVisible();
    await page.locator('[data-need="panaderia"]').click();
    await expect(page.locator('.walk-found .map-point-row').first()).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test('retomar el recorrido lleva de vuelta al trazado y mantiene el resto', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  const move = async p => context.setGeolocation({ latitude: p.lat, longitude: p.lng, accuracy: 10 });
  await move(along(0));
  await openMap(page);
  await page.getByRole('button', { name: 'Seguir mi ubicación' }).click();
  await move(along(700));
  await expect(page.locator('.walk-state')).toContainText('Van sobre el recorrido');
  await page.clock.fastForward(20_000);
  await move(away(1000, 450));
  await expect(page.locator('.walk-away')).toBeVisible();
  await page.getByRole('button', { name: 'Retomar el recorrido' }).click();
  await expect(pressed(page)).toContainText('Retomando el recorrido');
  await expect(page.getByRole('button', { name: /Directa guardada/ })).toBeVisible();
  await expect(page.locator('.walk-away')).toHaveCount(0);
});
