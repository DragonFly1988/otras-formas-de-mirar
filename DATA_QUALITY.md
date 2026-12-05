# Calidad de datos

En v1.0.0 el catálogo enlazaba 162 lugares (21 con punto y 141 sin coordenadas), 11 eventos, 26 esculturas, 16 juegos, 111 tarjetas jugables, 49 consignas, 15 relatos, 128 relaciones, cinco perspectivas del Botánico y cinco fotografías documentales. El recuento de lugares resuelve duplicados por ID y sucursal. Los alias preservan los identificadores de origen.

Los 71 candidatos comerciales conservan referencias recuperadas de informes y una etiqueta de disponibilidad desconocida. Los horarios de una muestra provienen de fuentes publicadas. El catálogo también reintegra las opciones de Museo Perlotti, Arte Decorativo, Casa Yrurtia, Centro Cultural Borges y Palacio Libertad.

El campo `coordinates` conserva [longitud, latitud] con procedencia. Para las caminatas, el punto usado es el nodo de la puerta principal. Los casos desconocidos se conservan sin punto. Las rutas son derivadas de la red OpenStreetMap y llevan atribución a sus colaboradores. [Licencia y atribución OpenStreetMap](https://www.openstreetmap.org/copyright) · [Acceso oficial](https://www.argentina.gob.ar/node/439817) · [Puerta cartografiada](https://www.openstreetmap.org/node/3237239994)

| Ruta guardada | Red peatonal | Diferencia con la directa |
| --- | --- | --- |
| Directa | 4,48 km · 56 min | Base |
| Vía Xul Solar | 4,60 km · 58 min | +122 m · +2 min |
| Vía Reale | 5,35 km · 68 min | +872 m · +12 min |

Cada imagen incluye autor, licencia o declaración de derechos, enlace al original, tratamiento y descripción. La foto atribuida a la categoría «Flor Indígena» advierte la identificación tentativa. Los relatos ficticios se etiquetan y se muestran con opción de revelar al jugar.

Se revisaron antes de la publicación el material estructurado, el índice Git y la lista del artefacto. El importador conserva los paquetes fuente en el entorno local. El repositorio publica sólo datos depurados, fotografías autorizadas, código, pruebas y notas técnicas.

## Fase 1C

El catálogo mantiene 162 lugares y pasa de 21 a 60 con coordenadas. Siete entradas culturales elevan la agenda a 18 propuestas. Veinte comercios quedan cubiertos por ventanas que puede interpretar el motor. El detalle por operación se conserva en el [informe de integración](docs/phase1c-integration.json).

Las coordenadas del acceso son las que ya usaba la versión 1.0.0. Las geometrías originales de la versión publicada se conservaron.

El resultado registra **125 operaciones aplicadas, 101 omitidas, 0 conflictos y 104 pendientes**. Los pendientes incluyen 98 puntos sin coincidencia cartográfica inequívoca y seis candidatos visuales. La importación no baja la calidad de las fichas escultóricas existentes. Las 26 se cotejaron y los datos de ubicación interna desconocidos se conservan como tales.

Las incorporaciones de agenda son MIGRA, Promesas de barro, Agujeros negros, Alerta espacial, Puzzle colaborativo Pokémon, Tu Primer One Shot y el concierto de Flor Paz. Todas las 18 fichas de agenda tienen coordenadas de la sede. Las funciones y cupos siguen los límites de la evidencia publicada.

Los 20 comercios quedan bajo 7 horarios directos efectivos y 13 horarios declarados por la asociación sectorial. Cadore conserva su horario de fuente directa por precedencia. Las pausas publicadas intervienen en el motor y la apertura efectiva sigue por confirmar.

Las seis referencias visuales de 1C se revisaron. Las fotografías de Sagunto, Venus y Casa de los Lirios aparecen por enlace, sin incorporar copias. Se conservan cinco fotos previas. Miradas incorpora una ilustración editorial original separada de la documentación fotográfica. [Régimen de reproducción digital del Fondo Nacional de las Artes](https://www.argentina.gob.ar/normativa/nacional/resoluci%C3%B3n-662-2022-370718/texto)

### Revisión de visuales de Fase 1C

| Candidato | Evidencia fotográfica | Resolución |
| --- | --- | --- |
| Sagunto | GCBA, CC BY-SA 2.5 AR. Se cotejó el grupo escultórico de Agustín Querol. | Enlace documental. Pendiente la condición de reproducción de la obra. |
| Venus | GCBA, CC BY-SA 2.5. La imagen corresponde a la reproducción del Botánico. | Enlace documental. Pendiente la condición de reproducción de la obra. |
| Casa de los Lirios | NahuelDim, CC BY-SA 4.0. La foto muestra el detalle ornamental de fachada. | Enlace documental. Pendiente la condición de reproducción de la obra. |
| Casa Calise | Roberto Fiadone, CC BY-SA 4.0. Se recuperó la licencia de la fotografía. | Fuente externa. Pendiente la condición de reproducción de la obra. |
| Plegaria de la India Tehuelche | La página declara una licencia fotográfica y no identifica a quien tomó la foto. | Pendientes la atribución y los derechos de la escultura. |
| Mapas temáticos de la Ciudad | Geoportal oficial. El paquete no incluye una imagen o archivo listo para reutilizar. | Fuente externa. |

## Capa editorial 1.4

`web/data/cartas.json` reescribe textos jugables sin modificar `experiencias.json`. En nueve enigmas se cambió el problema (gc-067, 068, 069, 073, 074, 075, 076, 077 y 078) porque el original era ambiguo, no tenía solución, respondía mal o no planteaba un desafío; conservan el identificador. Las cartas nuevas son propuestas inventadas y no afirman hechos sobre lugares.

## Capas de OpenStreetMap 1.5

`web/data/calles.json` y `web/data/utiles.json` derivan de dos consultas acotadas a Overpass API (base de OpenStreetMap del 5/12/2026), © OpenStreetMap contributors, licencia ODbL. Las consultas están en `tools/osm/` y se convierten con `python -I tools/build-osm.py calles.json utiles.json`. Cada punto útil conserva tipo y número de OpenStreetMap, coordenadas, nombre, horario publicado y dirección cuando existen. No hubo verificación de campo.
