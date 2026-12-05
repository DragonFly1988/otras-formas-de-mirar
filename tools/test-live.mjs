import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from '@playwright/test';
import { createStaticServer } from './serve.mjs';

const server = createStaticServer().listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}/otras-formas-de-mirar/`;
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(base);
  const entries = await page.evaluate(() => [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')]
    .map(({ name, initiatorType, decodedBodySize, duration }) => ({ name, initiatorType, decodedBodySize, duration })));
  console.log(`Chromium ${browser.version()}. Portada visitada por primera vez:`, JSON.stringify(entries));
  await page.goto(new URL('ruta.html', base).href);
  const response = page.waitForResponse(item => item.url().startsWith('https://routing.openstreetmap.de/routed-foot/'));
  await page.getByRole('button', { name: 'Consultar ruta en línea' }).click();
  const reply = await response;
  assert.equal(reply.status(), 200);
  await page.getByTestId('route-status').filter({ hasText: 'Ruta peatonal en línea.' }).waitFor();
  console.log(`FOSSGIS HTTP ${reply.status()}, CORS ${reply.headers()['access-control-allow-origin']}. ${await page.locator('#route-detail').textContent()}`);
} finally {
  await browser?.close();
  server.close();
}
