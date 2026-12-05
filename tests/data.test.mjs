import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const web = new URL('../web/', import.meta.url);
const catalog = JSON.parse(await readFile(new URL('data/experiencias.json', web), 'utf8'));

test('mantiene los identificadores originales sin duplicar comercios', () => {
  const { places, sources } = catalog;
  const sourceIds = new Set(sources.map(source => source.id));
  const comerciales = places.filter(place => place.commercial_candidate_ids?.length);
  assert.equal(comerciales.flatMap(place => place.commercial_candidate_ids).length, 71);
  assert.equal(places.filter(place => place.title === 'Cadore').length, 1);
  const cadore = places.find(place => place.id === 'place.cadore');
  assert.ok(cadore.alias_ids.includes('place.commercial.heladeria-Cadore-Av-Corrientes-1695'));
  assert.ok(cadore.coordinates);
  for (const place of comerciales) {
    assert.ok(place.source_ids.some(id => sourceIds.has(id)));
    assert.equal(place.visit_availability, 'UNKNOWN');
    if (place.coordinates) assert.ok(place.coordinate_provenance?.source_id);
  }
});

test('mantiene lugar y precisión de mapas, ficción explícita y fuentes de agenda', () => {
  const arbol = catalog.places.find(place => place.id === 'place.el-arbol-parque-thays');
  assert.ok(arbol.alias_ids.includes('place.arbol-basterretxea'));
  assert.ok(arbol.coordinates);
  assert.equal(catalog.places.some(place => place.id === 'place.arbol-basterretxea'), false);
  for (const { coordinates, coordinate_provenance } of [...catalog.places, ...catalog.events]) {
    if (!coordinates) continue;
    assert.ok(coordinate_provenance);
    assert.ok(coordinates[0] >= -180 && coordinates[0] <= 180);
    assert.ok(coordinates[1] >= -90 && coordinates[1] <= 90);
  }
  for (const story of catalog.stories.filter(story => story.is_fiction)) assert.ok(story.fiction_label);
  for (const event of catalog.events) {
    assert.ok(event.source_ids.some(id => catalog.sources.find(source => source.id === id)?.source_type !== 'OSM object or official documentation'));
  }
});

test('incorpora las cinco perspectivas, inventario, experiencias relacionadas y todo el material jugable', () => {
  assert.equal(catalog.botanical.length, 5);
  assert.equal(catalog.objects.length, 26);
  assert.equal(catalog.games.length, 16);
  assert.equal(catalog.game_content.length, 111);
  assert.ok(catalog.game_content.every(round => catalog.games.some(game => game.id === round.game_id)));
  const tunnel = catalog.prompts.find(prompt => prompt.id === 'prompt.tunel-vegetal');
  assert.equal(tunnel.coordinates, null);
  assert.equal(tunnel.location_status, 'UNKNOWN');
  const relatedRound = catalog.game_content.find(round => round.id === 'gc-101');
  assert.deepEqual(relatedRound.related_ids, ['prompt.fifty-years']);
  const fifty = catalog.prompts.find(prompt => prompt.id === 'prompt.fifty-years');
  assert.deepEqual(fifty.text.split('\n').filter(Boolean), [
    'Dentro de cincuenta años:',
    'Algo que seguirá existiendo.',
    'Algo que probablemente habrá desaparecido.',
    'Algo cuya existencia dependa de cómo se lo mire.',
  ]);
  for (const sculpture of catalog.objects) {
    assert.equal(sculpture.coordinates, null);
    assert.ok(catalog.relations.some(relation => relation.from_id === sculpture.id && relation.to_id === 'prompt.sculpture-gaze'));
  }
});

test('valida los WebP y la atribución de todos los recursos publicados', async () => {
  assert.ok(catalog.assets.length >= 5);
  for (const asset of catalog.assets) {
    assert.match(asset.local_path, /^media\/[\w-]+\.webp$/);
    assert.match(asset.license_url, /^https:\/\//);
    assert.match(asset.source_url, /^https:\/\//);
    assert.ok(asset.creator && asset.alt && asset.width > 0 && asset.height > 0 && asset.modification);
    const image = await readFile(new URL(asset.local_path, web));
    assert.equal(image.subarray(0, 4).toString(), 'RIFF');
    assert.equal(image.subarray(8, 12).toString(), 'WEBP');
    assert.equal(image.length, asset.bytes);
  }
});

test('el catálogo público excluye referencias privadas y rutas de investigación locales', async () => {
  const raw = await readFile(new URL('data/experiencias.json', web), 'utf8');
  assert.doesNotMatch(raw, /Venezuela al 2500|source_file|\\\\Users\\\\|(?:sandbox|file):\/\//i);
  assert.ok(catalog.sources.every(source => source.url.startsWith('https://')));
});

test('incorpora la cobertura cartográfica y la agenda de Fase 1C', () => {
  assert.equal(catalog.places.filter(item => item.coordinates).length, 60);
  assert.equal(catalog.events.length, 18);
  assert.equal(catalog.events.filter(item => item.coordinates).length, 18);
  const migra = catalog.events.find(item => item.id === 'event.migra-feria-impreso-20261205');
  assert.equal(migra.end_time, '21:00');
  assert.equal(migra.visit_availability, 'UNKNOWN');
  assert.ok(migra.source_urls.includes('https://museomoderno.org/agenda/feria-migra-2026/'));
  const game = catalog.events.find(item => item.id === 'event.tu-primer-one-shot-geekout-20261205');
  assert.equal(game.duration_minutes, 180);
  assert.equal(game.price, 'UNKNOWN');
  const garden = catalog.places.find(item => item.id === 'place.jardin-botanico');
  assert.equal(String(garden.coordinate_provenance.osm_id), '3237239994');
  assert.ok(garden.representative_location.coordinates);
});

test('integra evidencias horarias y mantiene visitas comerciales por confirmar', () => {
  const places = catalog.places.filter(item => item.opening_evidence);
  assert.equal(places.length, 20);
  assert.equal(places.filter(item => item.opening_evidence.some(evidence => evidence.certainty === 'PARTIAL')).length, 14);
  const reale = places.find(item => item.id === 'place.reale-gourmet');
  const benavidez = places.find(item => item.title.startsWith('Benavídez'));
  assert.deepEqual(reale.opening_windows.map(({open,close}) => [open,close]), [['10:00','14:00'],['16:00','21:00']]);
  assert.deepEqual(benavidez.opening_windows.map(({open,close}) => [open,close]), [['09:30','13:30'],['17:00','20:30']]);
  const cadore = places.find(item => item.id === 'place.cadore');
  assert.equal(cadore.opening_windows[0].certainty, 'published');
  assert.equal(cadore.opening_evidence[0].certainty, 'PARTIAL');
  assert.ok(places.every(place => place.visit_availability === 'UNKNOWN'));
});
