# Pruebas

## Versión 1.5.0

Ejecución del 5 de diciembre de 2026. Windows 11, Node.js 22.21.0, Playwright 1.65.2 con Microsoft Edge 158 (`OFDM_BROWSER_CHANNEL=msedge`). Tamaños, toques, hora, ubicación, pantalla oculta y falta de red emulados.

| Comprobación | Resultado |
| --- | --- |
| `npm run test:e2e` | 138 aprobadas: 46 escenarios en 320 × 640, Pixel 7 y escritorio. |
| `npm run test:unit` | 65 aprobadas. |
| `python -X utf8 tests/phase1c_import_test.py` | 3 aprobadas. |
| `npm run check` | aprobado. |

Escenarios nuevos en [lógica del paseo](tests/walk.test.mjs), [mapa](tests/walk.spec.mjs) y [actualización](tests/update.spec.mjs): geometrías sobre la red, formas distintas, límites de tiempo, selección tocando el trazado, secuencia y mapa enlazados, varias paradas y recarga, comercios, desplazamiento, desvío leve y considerable, GPS impreciso, pantalla oculta, seguir desde la nueva posición, retomar, fallo del proveedor, sin conexión y actualización desde v1.4.0.

Defectos de la 1.4.0 comprobados en el código y corregidos:

| Defecto | Cambio |
| --- | --- |
| «Ir» a un lugar sin ruta guardada exigía una segunda consulta | El recorrido aparece calculado |
| Agregar una parada calculaba una ruta que descartaba la anterior | Las paradas conviven |
| Lejos del trazado, el mapa volvía el avance a cero y recomendaba lo ya pasado | El avance se conserva |
| Mapa y «De camino» usaban umbrales de avance distintos | Un solo estado compartido |
| Un recorrido consultado en línea se perdía al cerrar la aplicación | Se conserva 12 horas |
| «Azar» sólo elegía entre rutas ya guardadas | Deriva genera caminos nuevos |

Se cambiaron dos expectativas de pruebas anteriores porque cambió la interfaz a propósito: el botón «Ir» es «Ir hasta acá». No hubo pruebas en un teléfono físico ni caminando.

## Versión 1.4.0

Ejecución del 5 de diciembre de 2026. Windows 11, Node.js 22.21.0, Playwright 1.65.2 con Microsoft Edge 158 (`OFDM_BROWSER_CHANNEL=msedge`). Tamaños, toques, hora y falta de red emulados.

| Comprobación | Resultado |
| --- | --- |
| `npm run test:e2e` | 111 aprobadas: 37 escenarios en 320 × 640, Pixel 7 y escritorio. |
| `npm run test:unit` | 53 aprobadas. |
| `python -X utf8 tests/phase1c_import_test.py` | 3 aprobadas. |
| `npm run check` | 90 referencias locales y 40 archivos de precaché. Código e interfaz 430.925 B, datos 520.681 B, fotografías 647.918 B. |

Escenarios nuevos: [baraja y capa editorial](tests/mazo.test.mjs), [cartas, fichas y mapa](tests/cartas.spec.mjs), carta elegida y registro por carta en [partidas](tests/games.test.mjs), actualización desde la etiqueta v1.3.0 y copia vieja entregada por el servidor en [actualización](tests/update.spec.mjs).

Defectos comprobados y corregidos:

| Defecto | Cómo se comprobó |
| --- | --- |
| Empezar por turnos desde una carta libre abría otra carta | Reproducido en el sitio publicado 1.3.0 |
| Completar una carta abierta anotaba sólo el juego | Registro del dispositivo |
| Los 20 enigmas tenían las mismas dos pistas | Revisión de datos |
| Enigmas ambiguos, sin solución o con respuesta errónea | Revisión uno por uno |
| Aviso de versión nueva cuando el servidor entrega una copia anterior | Reproducido en local sirviendo el `sw.js` de 1.2.0 a la 1.3.0 |
| «Ninguno.», números de catálogo y rellenos visibles | Recorrido del sitio publicado |
| Una partida de «Una premisa, dos miradas» detenida en la carta de los cincuenta años cambiaba de carta al actualizar (introducido durante 1.4, no publicado) | Prueba de actualización desde v1.3.0, en rojo antes de corregir |

Sobre el aviso visto en una pestaña con 1.3.0: sólo se pudo reproducir con un servidor que devuelve una copia anterior. No se puede afirmar que haya sido eso lo observado. En el sitio publicado se encontró un único despliegue de 1.3.0 y ninguna copia en espera.

## Versión 1.3.0

Ejecución del 5 de diciembre de 2026. Windows 11, Node.js 22.21.0, Playwright 1.65.2 con Microsoft Edge 158 (`OFDM_BROWSER_CHANNEL=msedge`). Los tamaños de Android, los toques, la hora, la ubicación y la falta de red fueron emulados.

| Comprobación | Resultado |
| --- | --- |
| `npm run test:e2e` | 96 aprobadas: 32 escenarios en Android estrecho de 320 × 640, Pixel 7 de 412 × 839 y Chromium de escritorio. |
| `npm run test:unit` | 43 aprobadas. |
| `python -X utf8 tests/phase1c_import_test.py` | 3 aprobadas. |
| `npm run check` | 83 referencias locales y 37 archivos de precaché. Código e interfaz 410.718 B, datos 462.390 B, fotografías 647.918 B. |

Escenarios nuevos: [mapa](tests/map-ui.spec.mjs), [comercios, Miradas y retorno](tests/refine.spec.mjs) y [actualización](tests/update.spec.mjs). Este último publica en un servidor local las etiquetas v1.0.0 y v1.2.0, guarda un favorito y una partida, reemplaza los archivos por la versión nueva y comprueba que los datos sigan, que quede una sola caché y que reabra sin conexión.

Fallos encontrados durante la iteración y corregidos antes de publicar: flujo de recorridos, actualización y reapertura sin conexión que habían quedado rotos en el trabajo 1.3 sin publicar; mapa vacío al volver desde otra pestaña en el rediseño; vista previa que permanecía abierta al elegir un recorrido; búsqueda que se reabría al volver de una ficha; resultados de búsqueda que dejaban controles a medio tapar; acercamiento excesivo al tocar un grupo.

Además se recorrieron siete situaciones (helado, caminata al Botánico, exploración, juego, miradas, sin conexión y actualización desde 1.2.0) con capturas y grabaciones locales. Son recorridos automatizados sobre emulación, revisados por quien desarrolló: no son un estudio con personas usuarias ni miden tiempos de uso. En la caminata a una heladería se hizo una consulta real a FOSSGIS desde la copia local.

## Versión 1.0.0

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
