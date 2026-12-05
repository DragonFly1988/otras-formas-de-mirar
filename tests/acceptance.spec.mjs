import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const nav = (page,name) => page.getByRole('navigation',{name:'Paseo'}).getByRole('link',{name,exact:true});

test('busca, guarda y pasa del jardín a una escultura y su consigna',async({page})=>{
  await page.goto('./');
  await page.getByRole('link',{name:'Picada',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Picada y fiambrerías'})).toBeVisible();
  await page.getByLabel('Buscar en el paseo').fill('Reale');
  const reale=page.getByRole('link',{name:'Reale Productos Gourmet',exact:true});
  await expect(reale).toBeVisible();
  await reale.click();
  await expect(page.getByText(/disponibilidad por confirmar|horario publicado hasta|fuera de la ventana/i).first()).toBeVisible();
  await page.getByRole('button',{name:'Guardar favorito'}).click();
  await page.getByRole('link',{name:'Tu cuaderno'}).click();
  await expect(reale).toBeVisible();
  await nav(page,'Inicio').click();
  await page.getByRole('link',{name:'Helado',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Heladerías',exact:true})).toBeVisible();
  await page.getByLabel('Buscar en el paseo').fill('Cadore');
  await expect(page.getByRole('link',{name:'Cadore',exact:true}).first()).toBeVisible();
  await page.getByRole('link',{name:'Jardín Botánico',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Jardín Botánico',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:/^Invisible/})).toBeVisible();
  await page.getByRole('link',{name:'Ver las esculturas'}).click();
  await page.getByRole('link',{name:'Los Primeros Fríos',exact:true}).click();
  await expect(page.getByText('Ubicación individual dentro del jardín sin verificar.')).toBeVisible();
  await page.getByRole('link',{name:'Desde la escultura',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Desde la escultura',exact:true})).toBeVisible();
});

test('compara caminatas, vuelve del mapa y selecciona un punto manual',async({page})=>{
  await page.goto('./#explorar/botanico');
  await page.getByRole('button',{name:'Elegir como destino'}).click();
  await expect(page.getByRole('heading',{name:'Mapa',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:/Directa.*4,48 km/})).toBeVisible();
  const xul=page.getByRole('button',{name:/Xul Solar.*4,6/});
  await expect(xul).toBeVisible();
  await xul.click();
  const maps=page.getByRole('link',{name:'Abrir Google Maps',exact:true});
  await expect(maps).toHaveAttribute('href',/travelmode=walking.*waypoints/);
  await page.getByRole('button',{name:'Ver ficha',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Jardín Botánico Carlos Thays',exact:true})).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading',{name:'Mapa',exact:true})).toBeVisible();
  await page.getByText('Elegir ubicación manual',{exact:true}).click();
  await page.getByLabel('Latitud').fill('-34.60');
  await page.getByLabel('Longitud').fill('-58.40');
  await page.getByRole('button',{name:'Aplicar coordenadas'}).click();
  await expect(page.locator('.ofdm-map-location').getByText('Coordenadas manuales',{exact:true})).toBeVisible();
  await expect(maps).toHaveAttribute('href',/origin=-34.6%2C-58.4/);
});

test('motor por hora simulada, descarte, ambiente y bitácora',async({page})=>{
  await page.goto('./#inicio/cuaderno');
  await page.getByText('Ambientación y tiempo',{exact:true}).click();
  await page.getByRole('combobox',{name:'Ambientación',exact:true}).selectOption('artistico');
  await page.getByLabel('Hora simulada del 5 de diciembre').fill('15:00');
  await page.getByRole('button',{name:'Aplicar hora'}).click();
  await nav(page,'Inicio').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','artistico');
  await expect(page.getByText(/15:00 · hora simulada/)).toBeVisible();
  await expect(page.getByRole('heading',{name:'Agenda y oportunidades'})).toBeVisible();
  const discard=page.getByRole('button',{name:/^Descartar /}).first();
  const label=await discard.getAttribute('aria-label');
  await discard.click();
  await expect(page.getByRole('button',{name:label,exact:true})).toHaveCount(0);
  await page.getByRole('link',{name:'Tu cuaderno'}).click();
  await expect(page.getByText(/Descarte ·/).first()).toBeVisible();
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Exportar registro'}).click();
  expect((await download).suggestedFilename()).toBe('otras-formas-registro.json');
  await page.getByRole('button',{name:'Eliminar el registro',exact:true}).click();
  await page.getByRole('button',{name:'Confirmar eliminación'}).click();
  await expect(page.getByText('El registro está vacío.')).toBeVisible();
});

test('fichas, medios, consignas, partidas y caminatas tras recarga offline',async({page,context})=>{
  await page.goto('./');
  await expect(page.locator('#offline-status')).toContainText('Disponible sin conexión');
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading',{name:'Otras formas de mirar',exact:true})).toBeVisible();
  expect(await page.evaluate(async()=>{
    const response=await fetch('./media/baraja-editorial.webp');
    return response.ok && (await createImageBitmap(await response.blob())).width===720;
  })).toBe(true);
  await page.getByText('Pasaje Carlos Gardel · fotografía y créditos',{exact:true}).click();
  const photo=page.locator('main img').first();
  await expect(photo).toBeVisible();
  await expect.poll(()=>photo.evaluate(img=>img.complete && img.naturalWidth>0)).toBe(true);
  await nav(page,'Miradas').click();
  await page.getByRole('link',{name:'Dentro de cincuenta años'}).click();
  await page.getByRole('link',{name:'Jugar de a dos'}).click();
  await page.getByRole('button',{name:'Registrar como hecha'}).click();
  await expect(page.getByText('Propuesta registrada en tu cuaderno.',{exact:true})).toBeVisible();
  await page.goto('./#juegos/game.logic-duel');
  await page.getByRole('button',{name:'Empezar',exact:true}).click();
  await page.getByRole('button',{name:'Terminar partida',exact:true}).click();
  await expect(page.getByText('Partida terminada.',{exact:true}).first()).toBeVisible();
  await nav(page,'Mapa').click();
  await page.reload();
  await expect(page.getByRole('button',{name:/Directa.*4,48 km/})).toBeVisible();
  await nav(page,'Explorar').click();
  await page.getByLabel('Buscar en el paseo').fill('Calise');
  await expect(page.getByRole('link',{name:'Casa Calise'})).toBeVisible();
});

test('accesibilidad de las vistas públicas en móvil y escritorio',async({page})=>{
  test.setTimeout(55_000);
  const tags=['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'];
  for(const hash of ['', '#explorar', '#explorar/helado','#explorar/botanico','#miradas','#juegos','#mapa']){
    await page.goto('./'+hash);
    await expect(page.getByRole('heading',{level:1})).toBeVisible();
    await page.locator('#view a,#view button').first().waitFor();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const report=await new AxeBuilder({page}).withTags(tags).analyze();
    expect(report.violations.map(({id,nodes})=>[id,nodes.map(n=>n.target)]),hash).toEqual([]);
  }
});
