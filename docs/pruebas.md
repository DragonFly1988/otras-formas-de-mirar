# Pruebas y resultados

Ejecución del 4 de diciembre de 2026, hora de Buenos Aires. Windows, Node.js 22.21.0, Playwright 1.65.2 y Chromium 159.0.8154.6. El sitio se sirvió desde una subruta local de loopback con perfiles de navegador desechables.

| Comprobación | Resultado |
| --- | --- |
| `npm run check` | 55 referencias y anclas locales, 26 archivos de precaché, catálogo v1 e iconos de manifiesto validados. |
| `npm run test:unit` | 8 aprobadas. Coordenadas, proximidad, segmentos, orden y presupuesto de ruta, validación de datos, privacidad, caducidad, hora y URL de Maps. |
| `npm run test:e2e` | 33 aprobadas. Once escenarios en cada perfil, con Android estrecho de 320 × 640, Pixel 7 de 412 × 839 y Chromium de escritorio. Los tamaños de Android, los toques y las ubicaciones fueron emulados. |
| `npm run test:live` | La aplicación recibió HTTP 200 de FOSSGIS desde Chromium, con `Access-Control-Allow-Origin: *`. Mostró una ruta peatonal de 1.250 m y 17 min estimados. |
| Artefacto para Pages | `actionlint` 1.7.12 aprobó el workflow. La réplica local del empaquetado contó 29 archivos estáticos en la raíz desplegable, con HTML, manifiesto, worker, módulos y datos. |

## Cobertura de navegador

| Prueba | Evidencia y límite |
| --- | --- |
| Navegación táctil | Toques sobre los enlaces en ambos tamaños emulados, rutas a cada pantalla y ausencia de desborde horizontal. |
| Ubicación y permisos | `watchPosition` recibió una coordenada simulada nueva. Chromium aplicó denegación mediante su protocolo DevTools y mostró la alternativa manual. Se comprobó la recuperación de la coordenada aproximada tras una recarga y su borrado. La prueba unitaria adelantó el reloj para verificar el vencimiento. |
| Ruta y paradas | Se dibujó en Leaflet la geometría peatonal capturada. El punto C quedó fuera con un corredor de 150 m o un presupuesto peatonal de 400 m. Apareció al elevar ambos límites. También se simuló un fallo de red del proveedor con recuperación de la captura local. |
| Navegación externa | Playwright abrió el enlace en una segunda pestaña y verificó los parámetros de modo peatonal y paradas con una respuesta interceptada. En una comprobación adicional sin interceptación, Google Maps respondió HTTP 200 y abrió la URL de indicaciones con las dos paradas públicas. Queda pendiente confirmar el itinerario renderizado y la apertura de la aplicación nativa en Android. |
| JSON | Cargó un catálogo externo simulado con cabecera CORS. Un esquema inválido conservó el catálogo anterior. Las pruebas unitarias cubrieron JSON inválido, error HTTP y duplicados. |
| Hora, ambientación y persistencia | El reloj simulado pasó de las 23:59 del 4 de diciembre a las 00:00 del 5 en Buenos Aires. Los cinco tipos de evento persistieron tras recargar, se exportaron sin coordenadas y se borraron tras confirmar. La ambientación seleccionada también persistió. |
| Offline y caché | En un perfil nuevo, la visita inicial sin conexión falló como se esperaba. Tras una carga conectada, se pudieron recargar y abrir las tres pantallas sin red. El worker actualizado esperó el cierre de ambas pestañas, conservó la caché ajena y activó la versión nueva, que se abrió offline. |
| Enlaces | 55 referencias internas y anclas verificadas desde la subruta, más una petición a una ruta desconocida que devolvió 404. Los destinos de proveedores externos se comprueban por separado. |
| Accesibilidad | Foco de teclado en el enlace de salto de cada pantalla. Axe no detectó infracciones en las reglas WCAG 2.x A/AA seleccionadas. También se ejecutó la regla de contraste con las seis ambientaciones en la pantalla de contexto. Es un análisis automatizado parcial. |
| Rendimiento | La API Performance registró 8.123 bytes decodificados en tres entradas de la portada inicial de escritorio local, contando HTML, CSS y JS. La precarga del worker, que incluye el resto de las pantallas y Leaflet, suma 228.222 bytes sin comprimir. El chequeo fija un límite de 240 KiB para la precarga. Las pruebas de portada fijan 30 KiB y menos de 13 entradas medidas. Son tamaños de laboratorio. |

## Captura peatonal reproducible

La captura consulta el servicio [FOSSGIS](https://routing.openstreetmap.de/about.html) con el prefijo `/routed-foot/route/v1/driving/` y el sufijo `?overview=full&geometries=geojson`. El perfil peatonal lo elige `routed-foot`. Los pares se envían como longitud,latitud. En cada consulta se recorren el origen `-58.3731,-34.6084`, los puntos de la alternativa en su orden y el destino `-58.38156,-34.60374`. Los puntos están en `web/data/recorrido.json`. Las capturas se hicieron de forma secuencial respetando el límite de frecuencia de FOSSGIS.

| Alternativa | Distancia | Duración estimada |
| --- | ---: | ---: |
| Base, sin paradas | 1.249,8 m | 1.011,9 s |
| A | 1.155,1 m | 938,2 s |
| B | 1.249,8 m | 1.011,9 s |
| A y B | 1.155,1 m | 938,2 s |
| C | 1.683,0 m | 1.356,6 s |

Las distancias salen de la red peatonal del proveedor. Las condiciones actuales de las calles y la posibilidad de completar el recorrido requieren una comprobación en terreno.

## Comprobaciones pendientes para la puesta en línea

- Despliegue autorizado, certificados y encabezados de GitHub Pages, redirección HTTPS y acceso sin sesión al sitio publicado.
- Android físico con Chrome para verificar gesto de mapa, permisos del sitio y del sistema, GPS en movimiento, instalación y recuperación en modo avión. Revisar cómo Google Maps recibe la ruta y sus paradas en ese dispositivo.
- TalkBack, ampliación de texto, legibilidad al aire libre y uso con una mano. Medir transferencia y tiempos en una red móvil real.
- Carga del catálogo definitivo desde su servidor real, cruces y accesos del recorrido y actualización a partir de una versión publicada anterior.

## Iteración 1.3

| Escenario | Comprobación |
| --- | --- |
| Mapa | Volver desde otra pestaña sin perder marcadores, consultar un punto y usar sus acciones, volver desde una ficha, cerrar la vista previa y recordar la respuesta sobre las calles. |
| Comparar y volver | Filas de comercios, fila entera tocable, posición conservada, destino desde la fila y retorno al mapa. |
| Miradas y juegos | Sacar carta, combinar, guardar ambas, paginar el catálogo, retomar partida desde Inicio y conservar pistas y respuesta al recargar. |
| Actualización | Ofrecer, posponer y aplicar; avisar a otra pestaña; migrar desde v1.0.0 y v1.2.0 conservando datos y funcionando sin conexión. |

Resultados en el [informe de pruebas](../TEST_REPORT.md).

## Iteración 1.4

Resultados y defectos en el [informe de pruebas](../TEST_REPORT.md). Las pruebas de actualización publican en un servidor local las etiquetas v1.0.0, v1.2.0 y v1.3.0. Las capturas de los estados nuevos se revisaron a 412 y 320 px, sin desbordes horizontales, errores de página ni controles de menos de 44 px a 320 px.

## Iteración 1.5

Resultados en el [informe de pruebas](../TEST_REPORT.md). La ubicación se simula con el navegador y la pantalla apagada cambiando `visibilityState`; no reemplaza una prueba caminando.
