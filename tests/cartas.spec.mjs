import { test, expect } from '@playwright/test';

const card = page => page.locator('article.carta');
const title = page => card(page).locator('h2').innerText();

test('de las ganas a una carta: volver, guardar, anotar y reencontrarla tras recargar', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./');
  await page.getByRole('navigation', { name: 'Una carta según las ganas' }).getByRole('link', { name: 'Reírse', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Para reírse', level: 1 })).toBeVisible();
  const first = await title(page);
  await page.getByRole('button', { name: 'Otra carta', exact: true }).click();
  expect(await title(page)).not.toBe(first);
  await page.getByRole('button', { name: 'Anterior', exact: true }).click();
  expect(await title(page)).toBe(first);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page.getByRole('button', { name: 'La hicimos', exact: true }).click();
  await page.reload();
  expect(await title(page)).toBe(first);
  await expect(page.getByRole('button', { name: 'Hecha ✓' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardada ✓' })).toBeVisible();
  await page.getByRole('link', { name: 'Tu cuaderno' }).click();
  await expect(page.getByRole('link', { name: first, exact: true })).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('un enigma sacado al azar se resuelve sin salir de la carta', async ({ page }) => {
  await page.goto('./#juegos/mazo/gc-069');
  await expect(card(page).getByRole('heading', { name: 'Dos velas' })).toBeVisible();
  await page.getByRole('button', { name: 'Revelar pista', exact: true }).click();
  await expect(card(page).getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Revelar respuesta', exact: true }).click();
  await expect(card(page).getByRole('heading', { name: 'La respuesta' })).toBeVisible();
});

test('una ficha propone algo para hacer ahí y muestra el lugar sin cambiar el destino', async ({ page }) => {
  await page.goto('./#explorar/ficha/place.casa-calise');
  const idea = page.locator('.ficha-idea');
  const proposal = await idea.getByRole('heading').innerText();
  await idea.getByRole('link', { name: 'Abrir la carta' }).click();
  expect(await title(page)).toBe(proposal);
  await page.goBack();
  await page.getByRole('button', { name: 'Ver en el mapa', exact: true }).click();
  await expect(page.locator('.map-preview').getByRole('heading', { name: 'Casa Calise' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Cambiar destino: Jardín Botánico/ })).toBeVisible();
});
