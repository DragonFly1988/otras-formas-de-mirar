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
