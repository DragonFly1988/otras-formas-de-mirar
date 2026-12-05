import { expect, test } from '@playwright/test';

const tab = (page, name) => page.getByRole('navigation', { name: 'Paseo' }).getByRole('link', { name, exact: true });
const destinationPin = page => page.locator('.leaflet-marker-icon[aria-label$="· Destino"]');

async function openMap(page) {
  await page.clock.install({ time: new Date('2026-12-05T11:30:00-03:00') });
  await page.goto('./#mapa');
  await page.getByRole('button', { name: 'Ahora no', exact: true }).click();
}

async function choose(page, query) {
  await page.getByLabel('Buscar destino').fill(query);
  await page.getByRole('list', { name: 'Resultados de la búsqueda' }).getByRole('button').first().click();
}

test('al volver al mapa desde otra pestaña se conservan marcadores y encuadre', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await openMap(page);
  await expect(destinationPin(page)).toBeVisible();
  await tab(page, 'Explorar').click();
  await expect(page.locator('.map-stage')).toHaveCount(0);
  await tab(page, 'Mapa').click();
  await expect(destinationPin(page)).toBeVisible();
  await expect(page.getByText('El mapa no se pudo cargar.')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('un punto se consulta sin salir del mapa y sus acciones funcionan', async ({ page }) => {
  await openMap(page);
  await choose(page, 'Cadore');
  const preview = page.locator('.map-preview');
  await expect(preview.getByRole('heading', { name: 'Cadore' })).toBeVisible();
  await expect(preview.getByText(/en línea recta desde la partida/)).toBeVisible();

  await preview.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(preview.getByRole('button', { name: 'Guardado ✓' })).toBeVisible();

  await preview.getByRole('button', { name: 'Descubrir', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Cadore', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(preview.getByRole('button', { name: 'Guardado ✓' })).toBeVisible();

  await preview.getByRole('button', { name: 'Ir hasta acá', exact: true }).click();
  await expect(page.getByRole('button', { name: /Cambiar destino: Cadore/ })).toBeVisible();
  // Desde la 1.5.0 el recorrido aparece sin un segundo paso.
  await expect(page.getByRole('button', { name: /Directa por calles.*km/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('link', { name: 'Abrir Google Maps' })).toHaveAttribute('href', /travelmode=walking/);
});

test('volver de una ficha no reabre la búsqueda y elegir recorrido despeja el mapa', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-05T11:30:00-03:00') });
  await page.goto('./');
  await page.getByRole('link', { name: '¿A dónde vamos?' }).click();
  // Con la búsqueda abierta, ningún control queda a medio tapar debajo de la lista.
  await expect(page.getByRole('list', { name: 'Resultados de la búsqueda' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ahora no', exact: true })).toBeHidden();
  await choose(page, 'Xul Solar');
  await page.locator('.map-preview').getByRole('button', { name: 'Descubrir', exact: true }).click();
  await page.getByRole('link', { name: 'Volver al mapa' }).click();
  await expect(page.locator('.map-preview')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Resultados de la búsqueda' })).toBeHidden();
  await page.getByRole('button', { name: /Xul Solar.*4,6/ }).click();
  await expect(page.locator('.map-preview')).toBeHidden();
  await expect(destinationPin(page)).toBeVisible();
});

test('cerrar la vista previa devuelve el mapa completo y la respuesta de calles se recuerda', async ({ page }) => {
  await openMap(page);
  await choose(page, 'Cadore');
  await page.getByRole('button', { name: 'Cerrar vista previa' }).click();
  await expect(page.locator('.map-preview')).toBeHidden();
  await expect(page.getByRole('group', { name: 'Mostrar en el mapa' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Buscar destino')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mostrar calles', exact: true })).toHaveCount(0);
});
