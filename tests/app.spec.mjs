import { expect, test } from '@playwright/test';

test('portada: cinco espacios y una consigna sin GPS', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Otras formas de mirar' })).toBeVisible();
  await expect(page.locator('[data-version]')).toHaveText(/v\d/);
  for (const name of ['Mapa', 'Explorar', 'Miradas', 'Juegos', 'Inicio']) {
    const tab = page.getByRole('navigation', { name: 'Paseo' }).getByRole('link', { name, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-current', 'page');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole('link', { name: 'Dentro de cincuenta años' }).click();
  await expect(page.getByText('Algo que seguirá existiendo.', { exact: true })).toBeVisible();
});
