---
name: ofdm-mapas-locales
description: Use when handling OFDM geolocation, Leaflet overlays, waypoint URLs, proximity, or pedestrian routing tests.
---

# Mapas, ubicación y recorridos

1. En los límites del código, convierte explícitamente entre `[latitud, longitud]` de Leaflet y `[longitud, latitud]` de GeoJSON. Valida rangos y números finitos. Conserva la procedencia y la fecha de cada posición. Pausa la observación cuando el usuario la detenga o abandone el laboratorio.
2. Presenta la ruta precargada y los puntos públicos sobre Leaflet local. Si agregas un mapa base externo, pide una acción explícita y revisa la política de teselas y la atribución. La vista textual debe funcionar aunque la capa de mapa falle.
3. Evalúa por separado la proximidad geodésica, la distancia geométrica a la polilínea y el exceso de distancia caminable. Para un límite caminable, compara la ruta base y la nueva ruta completa con paradas, calculadas por el mismo perfil y proveedor. Una parada cercana en línea recta puede estar separada por una barrera.
4. Aísla el proveedor y usa coordenadas públicas de ejemplo para comprobaciones en vivo. Toda transferencia externa de una ubicación del visitante requiere una acción explícita y la información pertinente sobre sus destinatarios. La apertura de Google Maps puede transferir los parámetros incluidos y la disponibilidad de paradas varía según cliente.

[Leaflet 1.9](https://leafletjs.com/reference.html) · [Política de teselas OSM](https://operations.osmfoundation.org/policies/tiles/) · [Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started)
