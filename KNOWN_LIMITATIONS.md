# Limitaciones

## Iteración 1.5

- Los recorridos generados cubren sólo el callejero guardado (de Once a Palermo). Afuera quedan la consulta en línea y Google Maps.
- No se comprobaron en la calle veredas, obras, semáforos, cruces de avenidas, vías o plazas cerradas. El tiempo estimado no incluye esperas.
- El primer y último trecho, desde el punto hasta la calle cartografiada, se une en línea recta.
- Los patrones se aproximan; en tramos cortos o rectos varias formas dan casi lo mismo. Una variante puede entrar al destino por la esquina opuesta.
- Los puntos útiles son una foto de OpenStreetMap del 5/12/2026: pueden faltar, haber cerrado o estar mal ubicados. La mayoría no tiene horario. Hay sólo 15 baños y 16 bebederos, algunos dentro de estaciones. Los horarios complejos se muestran sin interpretar y no consideran feriados.
- El navegador no sigue la ubicación con la pantalla apagada: se actualiza al volver.
- Los umbrales de desvío no se ajustaron caminando.
- La separación al trazado y la secuencia usan líneas rectas; sólo «Pasar por acá, por calles» calcula el desvío caminando.
- El código precacheado quedó en 480 KiB de 500.

## Iteración 1.4

- Las cartas y reformulaciones son redacción editorial revisada por quien desarrolló. No se probaron con personas jugando.
- La memoria de la baraja es de este navegador y vence a las doce horas.
- Las etiquetas de ganas, situación y minutos son estimaciones editoriales.
- Las 25 preguntas y cronologías del Botánico conservan el texto de la investigación.
- Si el servidor entrega una copia anterior, la 1.4.0 no la ofrece, pero el navegador puede activarla cuando se cierren todas las pestañas. La siguiente visita con la copia correcta la repone.
- El margen del presupuesto de código es chico: queda alrededor de 11 KiB.
- Para más adelante: sacar y adjuntar fotos, jugar en dos teléfonos, microobservaciones a lo largo de un recorrido, más relatos documentados.

- La agenda corresponde al sábado 5 de diciembre de 2026. El material conserva la fecha, las fuentes y el estado de cupo. Los horarios comerciales son parciales y las aperturas se deben confirmar.
- Los lugares sin punto cartográfico se pueden buscar y abrir por dirección cuando existe. El banco del túnel vegetal y las ubicaciones individuales internas de esculturas siguen sin geolocalización verificada.
- Se conservaron tres recorridos calculados desde Plaza Primero de Mayo. El mapa sin conexión dibuja puntos y recorridos esquemáticos. Las calles en línea usan teselas de OpenStreetMap a pedido. Para otros pares, la consulta a FOSSGIS es opcional y sujeta al servicio. Los perfiles temáticos sin alternativa calculada ofrecen la directa y las paradas respaldadas, cuando existan.
- El motor usa hora local y un umbral horario de ambientación nocturna. No incorpora meteorología en vivo, sombras de edificios ni un pronóstico de luz solar.
- Los tiempos de Valhalla y las estimaciones de llegada son orientativos. Los accesos y cruces no se comprobaron físicamente. La apertura real de Google Maps como app nativa y la experiencia con TalkBack requieren una prueba en un teléfono.
- El cuaderno pertenece al navegador que se usó. En modo privado o con almacenamiento restringido, la retención depende del navegador.

## Iteración 1.1

- Permanecen 102 lugares sin coordenadas. Los porcentajes de precisión y las cercanías a la ruta describen una aproximación cartográfica.
- El cálculo de avance es geométrico. Ante un GPS impreciso o fuera del recorrido se muestra distancia al trazado sin presumir un tiempo desde el punto actual. Las rutas y los desvíos nuevos requieren conexión y respuesta del servicio externo.
- La sesión GPS se detiene al ocultar la página y se pierde al cerrarla. La consulta de posiciones exactas no se guarda en el cuaderno. La copia GPS aproximada sigue siendo optativa.
- Las referencias visuales de Fase 1C conservan enlace mientras se confirma la reutilización de la obra representada. La ilustración de Miradas no representa un lugar concreto.
- La versión se verificó en Android emulado. La instalación nativa, el comportamiento de ahorro de energía en un teléfono real y TalkBack quedan pendientes.

## Iteración 1.3

- La verificación se hizo con emulación de Android en Edge 158 sobre Windows. Falta probarla en un teléfono físico, con TalkBack, y con personas usuarias.
- El primer paso desde una versión hasta 1.2.0 se aplica solo y puede volver a Inicio. La partida y los guardados se conservan.
- En pantallas bajas no hay botones de zoom en el mapa.
- Sin conexión o sin permiso para las calles, el mapa es esquemático. Las rutas nuevas necesitan red y respuesta de FOSSGIS.
- Varios comercios no tienen punto cartográfico u horario publicado. En esos casos la fila ofrece buscar en Google Maps y no completa el dato.
