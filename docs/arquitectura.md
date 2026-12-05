# Arquitectura e integración

## Decisiones

| Alternativa | Evaluación |
| --- | --- |
| HTML, CSS y módulos ECMAScript | **Elegida.** Los archivos que se prueban son los que se sirven. Hay tres laboratorios, dependencias del navegador disponibles sin CDN y rutas relativas. El inventario de precaché y su versión se mantienen explícitamente. |
| Vite con JavaScript nativo | Aporta recarga de módulos durante desarrollo, agrupación, minificación y nombres con hash. Agrega un paso de compilación, configuración de la base y coordinación entre los archivos generados y el Service Worker. Conviene reconsiderarlo cuando se multipliquen los paquetes, los puntos de entrada o los recursos que deban transformarse. [Despliegue estático de Vite](https://vite.dev/guide/static-deploy.html). |
| Framework ligero con Preact u opciones equivalentes | Aporta componentes y estado declarativo. La base de tres formularios y un mapa se puede mantener con formularios nativos y módulos independientes. Puede reevaluarse con los flujos de experiencia integrados. |
| Leaflet 1.9.4, local | **Elegido.** Proporciona gestos, zoom y dibujo geográfico con una distribución liviana. La muestra usa una capa vectorial de ruta y marcadores sin calles de fondo. Un SVG propio exigiría mantener proyección e interacción. Una biblioteca de teselas vectoriales suma un estilo, un proveedor y mayores necesidades de descarga. [Leaflet](https://leafletjs.com/download.html). |

El sitio tiene HTML semántico, formularios nativos, foco visible, enlace de salto, estados anunciados y controles táctiles de 44 px para las acciones principales. El mapa se carga solo en su laboratorio. El resto de las pantallas usa tipografía de sistema y los recursos propios incluidos. El área de mapa ofrece la ruta y las distancias en texto al lado del componente visual.

## Qué integrar y dónde

| Archivo o módulo | Responsabilidad |
| --- | --- |
| `web/index.html`, `ubicacion.html`, `ruta.html`, `contexto.html` | Entradas HTML. Los vínculos normales funcionan en GitHub Pages, recarga directa y modo offline una vez instalado el worker. |
| `web/data/catalogo.json`, `web/js/catalog.js` | Contrato público del catálogo y validación de la carga. Reemplazá la muestra con contenido autorizado usando IDs estables. |
| `web/js/location-page.js`, `storage.js` | Adaptador del navegador y persistencia explícita de la última ubicación. Una integración puede usar el valor de ubicación en memoria y pasarlo al contexto durante la sesión. |
| `web/js/geometry.js`, `routing.js`, `data/recorrido.json` | Distancia en línea recta, proyección al segmento cercano, opciones de desvío, URL de Google Maps y adaptador peatonal. Los archivos de datos entregan el escenario demostrativo. |
| `web/js/context.js` | Construye un snapshot de contexto a partir de datos ya disponibles. La investigación de recomendaciones podrá consumirlo. |
| `web/js/context-page.js`, `storage.js` | Prototipo del catálogo, controles de ambientación y bitácora de interacciones. |
| `web/css/site.css`, `web/js/shell.js` | Tokens CSS, selector de ambientación, alcance de almacenamiento derivado de la URL base e inicio del worker. |
| `web/sw.js`, `web/manifest.webmanifest` | Inventario offline, versión y alcance de la aplicación web. Ajustá los dos archivos al cambiar las entradas, los iconos o los activos. |

### Catálogo

Formato público versionado. Las coordenadas son números WGS84 en grados decimales. Usá IDs únicos de 1 a 64 caracteres, empezando con una letra latina sin acento y continuando con letras, dígitos, guiones o guion bajo. El título admite de 1 a 160 caracteres útiles. El laboratorio admite hasta 1.000 elementos y recibe también catálogos vacíos válidos.

```json
{
  "version": 1,
  "items": [
    { "id": "actividad-demo", "title": "Actividad de muestra", "lat": -34.6084, "lng": -58.3731 }
  ]
}
```

El adaptador devuelve los campos de esta versión. Para sumar horarios, duración, tipo o disponibilidad, acordá el contrato de contenido y extendé el validador con pruebas. Los textos llegan al DOM como texto. Un punto contiene `{lat, lng}` dentro de JavaScript y se convierte a `[lng, lat]` para GeoJSON. Los catálogos externos requieren HTTPS y, si son de otro origen, `Access-Control-Allow-Origin` compatible con el sitio. El control solo consulta al pulsar **Cargar JSON**, con credenciales omitidas, sin cabecera de referencia, y espera hasta ocho segundos. Si falla, conserva el catálogo activo. El catálogo externo vive en memoria durante esa visita. Para disponibilidad offline, incorporá el depósito autorizado a `web/data/` y a la versión del worker. [CORS en Fetch](https://fetch.spec.whatwg.org/#http-cors-protocol).

### Contexto y ambientación

`createContext({ now, timeZone, location, destination, availabilityMinutes, route, proximity, preferences, history, intent, availableContent })` construye la vista del contexto. `now` es un `Date` inyectable, `timeZone` admite un identificador IANA y el valor inicial es `America/Argentina/Buenos_Aires`. `location` y `destination` pueden incluir punto y fuente. `route` puede contener geometría, distancia y duración. `proximity` puede transportar resultados por ID en metros. El laboratorio activa disponibilidad, hora, preferencia visual e historial. Los módulos de ubicación y ruta se pueden conectar al contrato al integrar el flujo. `interactions` devuelve IDs únicos vistos por acción durante el historial disponible. Una misma actividad puede figurar en varias acciones.

`applyTheme(nombre)` modifica `data-theme` en el elemento raíz y `saveTheme(nombre)` guarda la elección local. Los nombres válidos son `naturalista`, `explorador`, `artistico`, `literario`, `ludico` y `nocturno`. Los temas reemplazan tokens semánticos de color, contorno, superficie, foco y mapa. Espaciado, navegación, orden de foco y controles comparten las mismas reglas. El futuro selector de ambientación puede elegir uno de esos nombres a partir de hora, ubicación, intención y catálogo, conservando la opción manual. La paleta del laboratorio sirve para verificar el sistema de tokens.

### Registro y ubicación

El laboratorio permite disparar cada evento con un botón. Los puntos de integración recomendados son:

| Evento | Registrar cuando |
| --- | --- |
| `mostrar` | La actividad se presenta efectivamente en una superficie relevante. |
| `consultar` | La persona abre deliberadamente el detalle. |
| `seleccionar` | La persona confirma que quiere seguir o elegir la actividad. |
| `descartar` | La persona elige omitir o descartar la actividad. |
| `completar` | La persona confirma la finalización. |

Cada evento tiene `type`, `itemId` y `at` en UTC redondeado al minuto. Se conservan los 500 eventos más recientes en almacenamiento local por subruta. El estado se actualiza después de que el navegador confirma la escritura. En Chromium, Web Locks serializa las operaciones de la bitácora entre pestañas del mismo proyecto. Las demás pestañas leen los cambios al recibir el evento `storage`. **Exportar JSON** genera una descarga local con `{version: 1, events: [...]}`. **Borrar registros** requiere confirmación y elimina esa bitácora. El archivo ya descargado sigue bajo control de la persona.

El seguimiento solo empieza al pulsar el botón y se detiene al salir de la página. La opción de última ubicación redondea a tres decimales, guarda un timestamp para caducidad y usa una clave distinta. La retención es de hasta 24 horas para lectura y se elimina al consultar la posición vencida. Sin una pestaña activa, el navegador puede conservar el dato vencido hasta la próxima lectura. Para un control inmediato se incluye el botón de borrado. La bitácora usa una lista cerrada de campos y el prototipo mantiene las coordenadas precisas del dispositivo en memoria. El almacenamiento puede borrarse por políticas del navegador o al usar un perfil temporal. [Geolocation API](https://w3c.github.io/geolocation/) · [Web Storage](https://html.spec.whatwg.org/multipage/webstorage.html).

### Recorridos, mapa y servicios

- La muestra usa la red de OpenStreetMap procesada por FOSSGIS con OSRM de peatones. Parte de Plaza de Mayo y llega al Obelisco. Los extremos y tres puntos de demostración son públicos. El botón de consulta en línea envía solo los extremos fijos a FOSSGIS. El proveedor indica que guarda consultas y aplica un máximo de una por segundo. La interfaz contiene atribución y enlace de corrección. Su disponibilidad es externa. [Política de FOSSGIS](https://routing.openstreetmap.de/about.html) · [OpenStreetMap y licencia ODbL](https://www.openstreetmap.org/copyright).
- Haversine calcula distancia en línea recta. La proyección local encuentra el segmento más cercano y la posición aproximada sobre la traza. El cálculo supone segmentos urbanos cortos y toma la ruta como una polilínea. En una traza con vueltas o cruces la posición sobre la ruta puede ser ambigua. Ninguna distancia geométrica verifica cruces habilitados ni tiempo real.
- El selector examina combinaciones incluidas en la captura. Filtra cada parada por su distancia a la ruta base y por orden de avance. Compara el **total** de metros peatonales de la alternativa contra la base, con mínimo cero para el adicional. OSRM optimiza su propio coste de transitabilidad y una solicitud con puntos vía puede producir menos metros que la base. El prototipo muestra esa alternativa con 0 m adicionales. La captura incluye dos puntos cercanos y un tercero que agrega 433,2 m. Pueden reutilizarse las funciones con un proveedor de alternativas o con recorridos preparados por el equipo de contenido.
- Google Maps recibe origen, destino, modo peatonal y hasta tres paradas de muestra con una Maps URL. El visitante abre el vínculo voluntariamente. Google calcula su ruta y decide qué producto abrir y si respeta las paradas. La aplicación no envía GPS, preferencias o bitácora con ese vínculo. FOSSGIS, Google y cualquier alojamiento de catálogo público reciben los datos normales de la conexión en sus respectivas operaciones. [Google Maps URLs y límites móviles](https://developers.google.com/maps/documentation/urls/quick-reference).
- El mapa usa geometrías incluidas y prescinde de teselas de red. Para una capa cartográfica futura, elegí un proveedor con licencia, atribución y condiciones adecuadas al tráfico y al uso offline. El servicio público de teselas de OpenStreetMap prohíbe la descarga anticipada para uso offline. [Política de teselas de OSM](https://operations.osmfoundation.org/policies/tiles/).

## Pendientes para la integración y la salida pública

1. Validar y sustituir catálogo, trayectos y paradas con materiales autorizados. Definir un contrato de disponibilidad y un criterio para entradas con horarios o destinos faltantes.
2. Conectar los módulos con la navegación de experiencia y el motor de recomendaciones de las investigaciones. Establecer el momento de registro de cada evento, incluyendo deduplicación de impresiones y retención deseada.
3. Hacer una prueba de recorrido en terreno. Confirmar cruces, accesos, estado de veredas, horarios y precisión GPS en calles estrechas. Elegir un proveedor de rutas aprobado o recorridos publicados si se requieren trayectos arbitrarios o mayor escala.
4. Probar un Android físico, con Chrome y el equipo sin sesión de GitHub. Confirmar táctil, permisos e incidencias de GPS, instalación, modo avión, enlace a Google Maps, sus paradas y TalkBack.
5. Confirmar autorización del repositorio y de los datos, ejecutar el despliegue y validar el enlace público HTTPS. Probar una actualización con una versión anterior abierta, observar los encabezados reales y verificar la fecha de salida.
6. Aplicar la identidad de experiencia a los tokens. Repetir revisión de contraste, uso con una mano, texto ampliado, rendimiento en red móvil y pruebas del recorrido principal.
