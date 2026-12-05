---
name: ofdm-pruebas-web
description: Use when running OFDM Playwright and accessibility tests, auditing asset size, or measuring mobile web performance.
---

# Pruebas web y recursos

1. Usa las versiones locales del proyecto y sus comandos de `package.json`. Ejecuta en un contexto limpio con resolución, entrada táctil, permisos y zona horaria definidos. Usa `getByRole`, etiquetas y aserciones con espera. Para la suite repetible, intercepta proveedores externos con respuestas controladas y verifica el contrato de salida con puntos públicos.
2. Registra entorno, navegador, escenario, comando y evidencia. Etiqueta Playwright en escritorio como emulación. Diferencia permiso real del contexto de navegador, prueba con una API sustituida, navegación interceptada y salida verificada físicamente. Para prueba de Service Worker, utiliza un contexto con Service Workers habilitados y desconecta después de verificar el control.
3. En rendimiento, distingue bytes en disco, bytes transferidos y tiempo observado. Compara carga fría y caliente con la misma configuración. Revisa primero solicitudes del documento, CSS, JS, imágenes y recursos de mapa. Si incorporas fotos, dimensiona según el área servida, fija las dimensiones de diseño y aplaza imágenes bajo el primer pantallazo. Una ejecución local tampoco aporta Web Vitals de campo.
4. Para accesibilidad, revisa axe por estado y tema. Completa navegación por teclado, foco, ampliación y lectura de mensajes. Recoge capturas o trazas de una sesión de prueba cuando hagan falta, con datos de ejemplo y dentro del proyecto.

[Emulación de Playwright](https://playwright.dev/docs/emulation) · [Pruebas de accesibilidad de Playwright](https://playwright.dev/docs/accessibility-testing) · [Web Vitals](https://web.dev/articles/vitals)
