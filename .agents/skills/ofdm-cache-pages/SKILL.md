---
name: ofdm-cache-pages
description: Use when editing OFDM's Service Worker, offline behavior, installable manifest, asset inventory, or GitHub Pages paths.
---

# PWA estática en GitHub Pages

1. Coloca el Service Worker dentro del sitio que se publica. Mantén las rutas bajo el mismo prefijo de repositorio y revisa registro, alcance, manifiesto, iconos, CSS, imports y JSON con la URL de proyecto simulada. HTTPS es el contexto para la prueba física. Localhost alcanza para desarrollar.
2. El inventario offline debe cubrir las páginas y archivos que usan los prototipos, incluida la geometría local. Restringe la caché a respuestas y rutas previstas dentro del sitio. Las teselas, el router, Google Maps y los JSON de terceros tienen sus propios fallos y permisos.
3. Prueba instalación del worker y espera el control de la página. Verifica la recarga sin red después de una visita, una visita inicial sin caché, una actualización con dos pestañas y el fallo de un archivo de precarga. Elimina versiones anteriores del espacio de caché de esta aplicación durante la activación apropiada.
4. Usa un perfil de navegador descartable o la caché acotada al proyecto para repetir pruebas. Verifica la versión publicada por HTTP y la versión que realmente sirve el navegador. Describe por separado instalación, primer uso, actualización, modo avión y reconexión.

[Guía de Service Workers de MDN](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers) · [GitHub Pages](https://docs.github.com/en/pages)
