import { expect, test } from '@playwright/test';

test('la ubicación sigue cambiando en Inicio con seguimiento activado en Mapa', async ({page,context})=>{
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({latitude:-34.6115121,longitude:-58.3981153,accuracy:8});
  await page.clock.setFixedTime(new Date('2026-12-05T15:45:00-03:00'));
  await page.goto('./#mapa');
  await page.getByRole('button',{name:'Seguir mi ubicación'}).click();
  await expect(page.getByRole('button',{name:'Dejar de seguir mi ubicación'})).toBeVisible();
  await page.getByRole('navigation',{name:'Paseo'}).getByRole('link',{name:'Inicio',exact:true}).click();
  await page.getByRole('button',{name:'¿Qué hay cerca?',exact:true}).click();
  await expect(page.getByText(/línea recta/).first()).toBeVisible();
  await context.setGeolocation({latitude:-34.58291,longitude:-58.41898,accuracy:8});
  await page.getByRole('link',{name:'Tu cuaderno'}).click();
  await page.getByText('Ubicación durante el paseo',{exact:true}).click();
  await expect(page.getByText(/Seguimiento activo/).first()).toBeVisible();
  await page.getByRole('navigation',{name:'Paseo'}).getByRole('link',{name:'Inicio',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','naturalista');
  await expect(page.locator('html')).toHaveAttribute('data-edition','jardin');
});

test('de camino propone fichas nuevas y explica la métrica geométrica',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-05T16:05:00-03:00'));
  await page.goto('./');
  await page.getByRole('button',{name:'De camino',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Ideas de camino'})).toBeVisible();
  await expect(page.getByText(/distancia geométrica al recorrido/i).first()).toBeVisible();
  await expect(page.getByText(/ m (del trazado|de la ruta)/).first()).toBeVisible();
  const links=await page.locator('#suggestions h3 a').evaluateAll(nodes=>nodes.map(node=>node.textContent));
  expect(links.some(title=>!/Reale|Xul Solar/.test(title))).toBe(true);
});

test('agenda ampliada tiene feria impresa, astronomía y juegos',async({page})=>{
  await page.goto('./#explorar/agenda');
  const search=page.getByLabel('Buscar en el paseo');
  await search.fill('MIGRA');
  await expect(page.getByRole('link',{name:/MIGRA, feria de arte impreso/})).toBeVisible();
  await search.fill('astronom');
  await expect(page.getByRole('heading',{name:'Agujeros negros',exact:true}).first()).toBeVisible();
  await search.fill('juegos de mesa');
  await expect(page.getByRole('heading',{name:'Puzzle colaborativo Pokémon',exact:true}).first()).toBeVisible();
});


test('GPS denegado conserva ubicación manual y la ruta nueva alimenta De camino',async({page,context})=>{
  const client=await context.newCDPSession(page);
  await client.send('Browser.setPermission',{permission:{name:'geolocation'},setting:'denied'});
  await page.clock.setFixedTime(new Date('2026-12-05T16:05:00-03:00'));
  let requested=0;
  await context.route('https://routing.openstreetmap.de/**',async route=>{
    requested++;
    await route.fulfill({json:{code:'Ok',routes:[{
      distance:4400,duration:3300,geometry:{type:'LineString',coordinates:[
        [-58.403,-34.6113],[-58.4027381,-34.6113573],[-58.3976,-34.6066],[-58.4189779,-34.5829095],
      ]},
    }]}});
  });
  await page.goto('./#mapa');
  await page.getByRole('button',{name:'Seguir mi ubicación',exact:true}).click();
  await expect(page.getByText(/Permiso de ubicación denegado/).first()).toBeVisible();
  expect(requested).toBe(0);
  await page.getByText('Elegir ubicación manual',{exact:true}).click();
  await page.getByLabel('Latitud').fill('-34.6113');
  await page.getByLabel('Longitud').fill('-58.403');
  await page.getByRole('button',{name:'Aplicar coordenadas'}).click();
  await page.getByRole('button',{name:'Consultar ruta a pie en línea'}).click();
  await expect(page.getByRole('button',{name:/Directa en línea/})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('navigation',{name:'Paseo'}).getByRole('link',{name:'Inicio',exact:true}).click();
  await page.getByRole('button',{name:'De camino',exact:true}).click();
  const quick=page.locator('#suggestions article').filter({has:page.getByRole('link',{name:'Casa Calise',exact:true})});
  await expect(quick.getByText('30 segundos para mirar',{exact:true})).toBeVisible();
  await page.getByRole('navigation',{name:'Paseo'}).getByRole('link',{name:'Mapa',exact:true}).click();
  await expect(page.getByRole('button',{name:/Directa en línea/})).toHaveAttribute('aria-pressed','true');
  await page.getByLabel('Elegí un destino').selectOption('place.xul-solar');
  await expect(page.getByRole('button',{name:/Directa en línea/})).toHaveCount(0);
  expect(requested).toBe(1);
});

test('las propuestas abiertas y el cambio de ubicación están a un toque', async ({page}) => {
  await page.goto('./');
  await expect(page.locator('.home-origin').getByText('Plaza Primero de Mayo', {exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Cambiar ubicación'}).click();
  await expect(page.getByRole('heading',{name:'Punto de partida'})).toBeFocused();

  await page.goto('./#miradas');
  const prompt=page.locator('.look-prompt');
  const first=await prompt.textContent();
  await page.getByRole('button',{name:'Otra consigna'}).click();
  await expect(prompt).not.toHaveText(first);

  await page.goto('./#juegos/gc-101');
  await expect(page.getByText('Algo que seguirá existiendo.',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Cambiar turno'})).toHaveCount(0);
  await page.getByRole('button',{name:'Registrar como hecha'}).click();
  await expect(page.getByRole('status').filter({hasText:'Propuesta registrada'})).toBeVisible();
});
