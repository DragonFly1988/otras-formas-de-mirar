# Decisiones

## Iteración 1.5

- Los recorridos nuevos se calculan sobre una red de calles guardada (`web/data/calles.json`: 1.341 esquinas, 2.221 tramos, entre -34,617/-58,427 y -34,577/-58,390) y no con puntos intermedios enviados a un servicio. Funciona sin conexión, no entrega la ubicación a nadie, no consume servicios públicos y la deriva se puede reproducir con su semilla. Se probó una consulta a FOSSGIS con puntos intermedios y coordenadas públicas: respondió, pero no permite controlar la forma.
- La red incluye calles y peatonales; excluye autopistas, accesos privados, vías de servicio, veredas sueltas y senderos de parques. Se supone que se puede cruzar en las esquinas.
- Algoritmo: Dijkstra sobre tramos con sentido, sin media vuelta. Escalonado, Zigzag y Tramos largos penalizan doblar antes o después de un número de cuadras (3-1-1-2, 1-1-2-1 y 4-9-2-7). Por otro lado encarece las calles a menos de 260 m del directo; Calles tranquilas, las avenidas; Deriva, calles al azar según una semilla. La temática abarata tramos cercanos a lugares afines. Si el resultado supera el tiempo elegido se suaviza el patrón. Los rulos se recortan y no se ofrecen variantes que compartan más del 85 % con una ya mostrada.
- Los patrones son orientativos: la trama real, las diagonales y el tiempo elegido los deforman.
- Los puntos que dan forma a un recorrido no existen como paradas: las paradas son sólo las que se eligen.
- Una parada nueva se intercala donde menos alarga el paseo en línea recta; el orden se puede cambiar.
- Desvío: hasta 40 m (o la precisión) es sobre el trazado; hasta 110 m, apartado; más allá se confirma con dos lecturas separadas por 20 s, con un minuto sostenido o con una lectura precisa a más de 350 m. Con precisión peor que 100 m no cambia nada. Para volver alcanza con estar a menos de 70 m. Nada se recalcula solo.
- El recorrido generado se guarda en el dispositivo hasta 12 horas. Si la partida salió del GPS y no marcaron «Recordar la última posición», se quitan los primeros 200 m. «Borrar paradas y recorrido guardado» lo elimina.
- Google Maps recibe partida, destino y hasta tres paradas; no puede reproducir el trazado generado y la aplicación lo dice.
- «Intención del recorrido» y «Azar» se reemplazan por la temática y por las formas de caminar.
- «Ir» y «Agregar parada» pasan a «Ir hasta acá» y «Pasar por acá».
- Presupuestos de precaché: código e interfaz sube de 432 a 500 KiB y datos de 525 a 660 KiB, por el cálculo local y las dos capas de OpenStreetMap.

## Iteración 1.4

- Los textos nuevos viven en `web/data/cartas.json`, una capa editorial sobre la investigación. `experiencias.json` y el importador no cambian, los identificadores se conservan y, si la capa no carga, la aplicación muestra los textos documentados.
- Las ganas son etiquetas de cada carta y un filtro sobre el mismo catálogo. No hay cuestionario, perfil ni aprendizaje. Los dos filtros de situación son opcionales y se recuerdan en el dispositivo.
- La memoria de la baraja vence a las doce horas sin sacar cartas. «Otra carta» no cuenta como descarte: pasar una carta no es rechazarla. El descarte sigue en las propuestas de Inicio.
- Las cartas por contexto no entran en los mazos generales, porque sin el lugar adecuado pierden sentido. Cada ficha propone siempre la misma, para que no parezca relleno al azar.
- Una partida por turnos de un juego abierto saca cartas de la misma baraja. Los juegos de respuesta se recorren en orden, empezando por la primera sin resolver.
- «Registrar como hecha» y «Marcar como hecha» pasan a «La hicimos». Se actualizaron las dos pruebas que usaban el texto anterior.
- El presupuesto de código y estilos precacheados sube de 420 a 432 KiB para la baraja y la comprobación de versión. Ocupa 430.925 B. El de datos no cambia.
- La copia en espera informa su versión. Las anteriores a 1.4.0 no responden, y eso alcanza para saber que son más viejas.

- La preparación técnica aporta Leaflet local, el cálculo geométrico, el adaptador previo de rutas, el almacenamiento, pruebas y el ciclo del Service Worker. La nueva interfaz comparte un esquema público normalizado y usa navegación por fragmentos bajo la subruta de Pages.
- Mantener los identificadores de investigación y un índice de alias. Conservar centroide y procedencia en el catálogo, y la puerta del Botánico en el recurso de rutas. Las tres capturas se recalcularon con Valhalla hacia Av. Santa Fe 3951. La consulta en línea a FOSSGIS queda a demanda.
- Clasificar factibilidad temporal antes del ranking. Al operar sin red peatonal para una ficha, usar un tiempo orientativo y rotular la distancia geodésica. Mostrar ventanas publicadas y dudas de cupo o acceso. Respetar el cierre tras medianoche, las funciones múltiples y el margen indicado por una fuente.
- Para cambios de hora sin acción, revisar cada cinco minutos. Dar prioridad a la estabilidad, retirando fichas sin factibilidad y esperando dos revisiones ante un candidato nuevo sustancialmente mejor. Los juegos en curso conservan su pantalla.
- Usar una ventana de 24 horas de interacciones para el ranking local, con descartes vigentes durante la sesión en esa pestaña. Guardar el evento con precisión de minuto. La posición exacta de GPS o ingresada a mano vive en memoria. La copia GPS aproximada sólo se guarda si se elige, y vence en 24 horas.
- Cachear en grupo obligatorio la interfaz, los datos y Leaflet. Preparar las cinco fotos como recursos opcionales para tolerar el fallo de una imagen. Recuperar fotos faltantes al consultarlas con conexión. Las teselas de terceros se consultan sólo al pedirlas.
- Publicar mediante el flujo revisado de GitHub Actions sobre un repositorio exclusivo. Los archivos de demostración se mantienen como fixtures para regresión local y quedan fuera del artefacto de publicación de v1.0.0.

## Iteración 1.1

- Resolver identificadores con alias, integrar primero fuentes y comparar después los parches. Mantener la evidencia de sector aun cuando una fuente directa tenga precedencia. Las exportaciones reproducibles conservan solo datos revisados y no requieren los archivos privados en el repositorio.
- Conservar los recorridos que terminan en la puerta principal ya cartografiada. Guardar en memoria la ruta elegida y sus comparaciones. FOSSGIS recibe un origen, destino y parada únicamente si se solicita la comparación externa. Las comparaciones pierden vigencia en las propuestas al cambiar el punto de partida más de 120 m.
- Usar GPS de bajo consumo con una distancia mínima inicial de 55 m y un umbral ligado a precisión. Pausar al ocultar, reanudar al volver y mantener el registro separado del GPS.
- Proyectar sobre la polilínea y atenuar los puntos superados. Usar distancia geométrica para filtrar candidatos y datos de red para los desvíos comprobados. Los horarios restrictivos se evalúan con una llegada orientativa que sigue el recorrido elegido.
- Considerar distancia, intención, hora, ubicación, predominio cultural y consultas recientes para la identidad visual. Aplicar cambios en segundo plano sólo cuando persiste la señal. Una elección manual de tema prevalece.
- Incorporar observaciones editoriales breves de 30 segundos en Casa Calise, Hotel Garay y El Árbol, conservando los tiempos de observación de la investigación.

### Ilustración editorial

`web/media/miradas-editorial.webp` se generó con la herramienta integrada ImageGen, se redujo a 720 × 480 y se comprimió a WebP. Prompt final:

> Create an original small editorial illustration for the section Miradas of a mobile walking notebook for Buenos Aires. Horizontal 3:2 art, cropped like a very quiet hand-printed risograph on warm ivory paper. Graphic, non-documentary, evocative of noticing from a sidewalk: a framed wrought iron shadow with fern leaf / ginkgo-like organic outline and one architectural curve in the corner, with two deliberate offset viewpoints, no map, no real identifiable landmark. Palette warm pale cream paper, dark plum ink, muted clay accent with very sparing ink. Strong negative space and bold confident line quality, legible at thumbnail size. Draw the graphic as finished editorial book art, grain subtly visible. No border, text, letters, people, photo realism, or logos. The crop edge can be filled with the same warm paper color. This is illustration, never intended as evidence of a specific place.

## Baraja editorial de la versión 1.2

Se eligió una estética de cuaderno impreso con seis motivos reutilizables. La portada elige un motivo en función de las propuestas disponibles y el índice del Botánico usa cinco tratamientos de imagen. Los planos esquemáticos del jardín comparan geometrías y se rotulan como interpretaciones editoriales. Las fotografías documentales y sus créditos siguen en las fichas y en las secciones prácticas.

La herramienta integrada ImageGen generó la plancha, comprimida a WebP de 720 × 480 en `web/media/baraja-editorial.webp`. Reemplaza en la interfaz la ilustración editorial de 1.1, disponible en la etiqueta `v1.1.0`.

Prompt final:

> Create one cohesive editorial risograph print plate for the Spanish-language Buenos Aires urban wandering zine ‘Otras formas de mirar’, to be cut digitally into six equal 3-column by 2-row illustrations, each tile with its own centered artwork comfortably inside its cell, no grid lines, no margins between tiles, absolutely no typography, labels, people, logos or letters. Wide landscape 3:2. Authentic Latin American independent print zine from the 1970s, warm ivory recycled paper, crisp linocut shapes, fine subtle risograph grain, ink navy #182a25, spicy terracotta #b94230, antique ochre #dfab53, forest leaf green. Top left: city wanderer imagery using a winding path between invented Buenos Aires street facades, wrought iron curves and leafy street trees, visual suggestion of an eye. Top middle: open book with paper folds and an abstract type-set texture without actual letterforms. Top right: old viewfinder framelines framing crossed shadows and an abstract sun. Bottom left: large detailed ginkgo leaf and beautiful understated botanical etching. Bottom middle: dice, interlocking shapes, abstract clue cards and a checker geometric pattern. Bottom right: abstract clock orbit, three overlapping circles, diagonal vanishing lines and grids fading into foliage. Bold mature graphics, no photographic realism, use distinct silhouettes that read in tiny crops. All six are members of one art direction and feature plentiful soft ivory negative space surrounding their motif.

## Iteración 1.3

- El mapa es la pantalla principal de exploración. Sobre la cartografía quedan el buscador, las categorías y tres controles; los recorridos, la partida y el destino van debajo. En pantallas de hasta 700 px de alto se omiten los botones de zoom para que no tapen controles: se usa el gesto de pellizco.
- La vista previa rotula por separado la distancia en línea recta y el desvío a pie calculado. Si no hay cálculo, no se estima uno.
- Las teselas de OpenStreetMap se piden solo tras una respuesta explícita, que se recuerda por dispositivo. Sin red o sin permiso se dibuja el esquema.
- La navegación guarda la posición de cada pantalla en el historial. Los enlaces «Volver» usan el historial cuando la pantalla anterior pertenece a la aplicación.
- Una versión nueva espera a que la persona la pida. Las versiones hasta 1.2.0 no tenían cómo pedirla, así que ese salto se activa solo y recarga una vez. La recarga puede volver a Inicio, que ofrece seguir la partida. El estado local no se toca.
- Las pistas reveladas, la respuesta y el paso de cada juego pasan a guardarse con la partida.
- El límite de precaché de código e interfaz sube de 395 a 420 KiB por el mapa nuevo, las filas de comercios y Miradas. La entrega ocupa 410.718 bytes sin comprimir, frente a 356.269 de la 1.2.0. El límite de primera carga medido en navegador no cambió.
- Las pruebas de interfaz admiten un navegador instalado mediante `OFDM_BROWSER_CHANNEL`, sin descargar otro.
