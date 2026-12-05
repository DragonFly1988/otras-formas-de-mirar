import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-05T15:30:00-03:00') });
});

test('los comercios se comparan en filas y se vuelve a la lista donde estaba', async ({ page }) => {
  await page.goto('./#explorar/helado');
  const rows = page.locator('.shop-row');
  await expect(rows.first()).toBeVisible();
  await expect(rows.first().locator('.shop-facts')).toContainText('en línea recta');
  await expect(page.getByText(/incluida en el (directorio|repertorio) consultado/i)).toHaveCount(0);

  const sixth = rows.nth(5);
  const name = await sixth.locator('h3 a').textContent();
  await sixth.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(sixth.getByRole('button', { name: 'Guardado ✓' })).toBeVisible();
  await sixth.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);

  // Toda la fila abre la ficha, no sólo el título.
  await sixth.locator('.shop-address').click({ force: true });
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await page.getByRole('link', { name: 'Volver a Explorar' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Heladerías' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before - 40);
});

test('desde una fila se llega al mapa con ese destino y la ficha ofrece volver ahí', async ({ page }) => {
  await page.goto('./#explorar/helado');
  const cadore = page.locator('.shop-row').filter({ has: page.getByRole('link', { name: 'Cadore', exact: true }) });
  await cadore.getByRole('button', { name: 'Cómo llegar' }).click();
  await expect(page.getByRole('button', { name: /Cambiar destino: Cadore/ })).toBeVisible();
  await page.getByRole('button', { name: 'Ver ficha', exact: true }).click();
  await page.getByRole('link', { name: 'Volver al mapa' }).click();
  await expect(page.getByRole('button', { name: /Cambiar destino: Cadore/ })).toBeVisible();
});

test('Miradas saca cartas, combina consignas y guarda ambas', async ({ page }) => {
  await page.goto('./#miradas');
  const card = page.locator('.look-card-body h3');
  const first = await card.textContent();
  await page.getByRole('button', { name: 'Otra carta' }).click();
  await expect(card).not.toHaveText(first);
  const drawn = await card.textContent();
  await page.getByRole('button', { name: 'Guardar carta' }).click();
  const combination = await page.locator('.look-prompt').textContent();
  await page.getByRole('button', { name: 'Guardar combinación' }).click();

  await expect(page.locator('.listing-card')).toHaveCount(0);
  await page.getByText('Explorar el catálogo', { exact: true }).click();
  await expect(page.locator('.listing-card')).toHaveCount(12);
  await page.getByRole('button', { name: 'Ver más consignas' }).click();
  await expect(page.locator('.listing-card')).toHaveCount(24);

  await page.getByRole('link', { name: 'Tu cuaderno' }).click();
  await expect(page.getByRole('link', { name: drawn, exact: true }).first()).toBeVisible();
  await expect(page.locator('.saved-looks')).toContainText(combination);
  await page.reload();
  await expect(page.locator('.saved-looks')).toContainText(combination);
});

test('desde Inicio se sale a una propuesta y se retoma la partida', async ({ page }) => {
  await page.goto('./#juegos/game.logic-duel');
  await page.getByRole('button', { name: 'Empezar', exact: true }).click();
  await page.getByRole('button', { name: 'Revelar pista' }).click();
  await page.goto('./#inicio');
  await page.getByRole('link', { name: /Partida en curso/ }).click();
  await expect(page.locator('.game-hints li')).toHaveCount(1);

  await page.goto('./#inicio');
  const go = page.locator('#suggestions').getByRole('button', { name: /^Ir a / }).first();
  const label = await go.getAttribute('aria-label');
  await go.click();
  await expect(page.getByRole('button', { name: 'Cambiar destino: ' + label.slice('Ir a '.length) })).toBeVisible();
});
