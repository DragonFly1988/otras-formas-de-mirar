# Otras formas de mirar

[Abrí el paseo](https://dragonfly1988.github.io/otras-formas-de-mirar/) desde Android o desde otro navegador. Inicio reúne propuestas según la hora de Buenos Aires. Mapa permite buscar un destino, mirar cada punto sin salir de él, comparar caminatas guardadas y seguir el paseo si se activa. Explorar, Miradas y Juegos abren el catálogo, las consignas y las partidas. Si no saben qué hacer, elijan unas ganas en Inicio o en Juegos y saquen una carta. Tu cuaderno guarda favoritos, fichas pendientes y un registro que se puede exportar o eliminar en el dispositivo.

Para usar el contenido sin conexión, abrí el sitio con internet hasta que el pie indique que la copia está disponible. Las consultas de calles, rutas nuevas y Google Maps usan servicios externos y se inician con un control explícito.

## Caminar

En el mapa, tocá un lugar y elegí «Ir hasta acá» o «Pasar por acá». «Otra manera de caminar» genera variantes sobre calles guardadas y «¿Necesitan algo?» muestra comercios cercanos al camino. Todo eso se calcula en el teléfono. El recorrido elegido queda guardado hasta 12 horas. Datos de calles y comercios: © OpenStreetMap contributors, ODbL.

## Cartas y textos

Las cartas y las reformulaciones están en `web/data/cartas.json`: `cards` agrega propuestas y `overrides` reemplaza campos de fichas existentes por identificador, sin tocar los datos de investigación. No cambies un identificador publicado.

## Desarrollo

Usá Node.js 22 o posterior. GitHub Pages publica una aplicación estática, en la subruta del repositorio.

```sh
npm ci
npx playwright install chromium
npm run dev
npm run check
npm test
```

La dirección local es [http://127.0.0.1:4173/otras-formas-de-mirar/](http://127.0.0.1:4173/otras-formas-de-mirar/). El [flujo de Pages](.github/workflows/pages.yml) publica desde `main` mediante ejecución manual. Los prototipos de infraestructura están disponibles en el entorno local para regresión.

Para incorporar una edición revisada de los datos, ejecutá `python -X utf8 tools/import-research.py RUTA_FASE_1 RUTA_FASE_1B --phase1c RUTA_FASE_1C` con los paquetes extraídos fuera del repositorio. Revisá el diff, las atribuciones y los límites de precaché. Consultá [calidad de datos](DATA_QUALITY.md) y [decisiones](DECISIONS.md).

Para las pruebas de interfaz se puede usar un navegador ya instalado en lugar del Chromium de Playwright: definí `OFDM_BROWSER_CHANNEL=msedge` (en PowerShell, `$env:OFDM_BROWSER_CHANNEL = 'msedge'`). Las pruebas de actualización desde versiones anteriores necesitan las etiquetas de Git del repositorio.
