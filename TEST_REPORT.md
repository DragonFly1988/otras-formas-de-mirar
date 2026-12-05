# Pruebas de v1.0.0

La verificación repetible se ejecuta con `npm run check` y `npm test`. La prueba de interfaz usa Chromium con emulación Galaxy de 320 px, Pixel 7 y escritorio. Los nombres de los escenarios se documentan en [aceptación](tests/acceptance.spec.mjs), [pruebas de infraestructura](tests/browser.spec.mjs) y [partidas](tests/games.test.mjs).

| Flujo | Evidencia cubierta |
| --- | --- |
| Inicio, Explorar y búsqueda | Abrir las cinco pantallas sin GPS. Buscar Reale, Cadore y Casa Calise. Abrir Botánico, ficha de escultura y consigna relacionada. |
| Mapa y ubicación | Ingresar coordenadas, comparar directa y Xul Solar, comprobar el enlace a Google Maps y conservar el destino al volver. Denegación de geolocalización con protocolo de Chromium, GPS impreciso y memoria de ubicación probados además en el mapa integrado. |
| Juegos y cuaderno | Iniciar y finalizar partida, revelar y volver a ocultar respuestas, turnos, cooperación, guardar ficha, exportar y borrar bitácora. |
| Contexto | Simular la hora local, retirar una recomendación, conservar tema y navegar. Probar horarios con cierre tras medianoche y funciones repetidas. |
| Offline | Primera visita requiere conexión. Tras preparar el Service Worker, recarga por fragmento con rutas, juegos y estado de partida. Cambio de versión con dos pestañas y caché aislada. |
| Accesibilidad y visuales | Axe en interfaz principal y pruebas del prototipo. Ancho sin desbordes, foco de enlace de salto, contraste, tamaños de interacción y cinco fotografías con atribución. |

Se verificaron Valhalla para los tres recorridos y FOSSGIS con coordenadas públicas. La prueba de salida a Google Maps comprueba el enlace universal y el retorno al navegador emulado. Queda pendiente la prueba en Android físico, instalación desde el menú nativo y TalkBack.

## Iteración 1.1

| Escenario | Comprobación |
| --- | --- |
| Datos | Importación idempotente, resolución de alias, unión de fuentes, conservación de ventanas y evidencia. Comparar salida repetida con SHA-256 idéntico. |
| Horarios | Reale y Benavídez durante la pausa, Cadore tras medianoche, fuentes sectoriales y última entrada al Botánico con la alternativa elegida. |
| Ubicación | Activar y detener seguimiento, filtrar variaciones menores, suspender al ocultar, aceptar cambios al navegar, denegar GPS y usar coordenadas manuales. |
| Rutas | Comparar el tramo restante y puntos superados. Consultar una ruta nueva con el proveedor interceptado y cambiar el destino. Invalidar el desvío medido cuando se aleja el origen. |
| Interfaz | Examinar Inicio, Mapa, Explorar, Botánico, Miradas y Juegos en Chromium según Pixel 7, 412 × 839 CSS. Revisar también los flujos de aceptación en Galaxy de 320 px y escritorio. |
| PWA | Reabrir con red bloqueada y cambiar la caché manteniendo favoritos y registro. |

Para repetir: `npm run check`, `npm test` y `python -X utf8 tests/phase1c_import_test.py`. Los casos nuevos reproducibles están en [contexto](tests/iteration-context.test.mjs), [ubicación](tests/location-tracking.test.mjs) y [flujos de la iteración](tests/iteration.spec.mjs).

Resultado de la verificación final: 42 casos de Node, 60 de Playwright y 3 de Python. Comprobación de 78 referencias locales y 35 recursos de precaché. La importación repetida mantuvo el mismo SHA-256 del catálogo.
