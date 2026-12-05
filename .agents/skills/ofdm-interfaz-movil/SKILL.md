---
name: ofdm-interfaz-movil
description: Use when adding or reviewing OFDM frontend views, mobile touch workflows, visual themes, or accessibility.
---

# Interfaz móvil y ambientaciones

1. Revisa el contrato de navegación y los tokens existentes. Aplica un tema mediante el selector de tema del documento y conserva el DOM, el orden de foco, los textos funcionales y el comportamiento de controles.
2. Prioriza controles HTML nativos y etiquetas persistentes. Mantén el mapa acompañado de destinos, distancias y acciones en texto. Ofrece una acción equivalente para los gestos indispensables. En entradas de coordenadas, usa indicaciones de formato y errores que puedan leer las tecnologías de asistencia.
3. Prueba con 320, 360 y 412 píxeles CSS, una altura reducida y zoom de navegador. Comprueba que un elemento con foco siga visible y que el desplazamiento de la página funcione fuera del mapa. Usa 44 px CSS como objetivo de comodidad para acciones primarias propias, y aplica las dimensiones o excepciones que correspondan de WCAG 2.2 AA 2.5.8.
4. Revisa contraste, foco visible y estados con teclado, tacto y movimiento reducido. Comprueba cada ambientación con contenido largo y con errores. Usa avisos de estado discretos para cambios solicitados, como la pérdida de red o un error de permisos, y evita anunciar continuamente el GPS.
5. Documenta el estado observado, el tema, el ancho y cómo reproducir el hallazgo. Completa axe con revisión manual de teclado, zoom y TalkBack cuando haya un dispositivo. Durante la preparación técnica, usa las paletas como muestras de tokens.

[Auditoría de interfaces de Vercel](https://github.com/vercel-labs/web-interface-guidelines) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/) · [Criterio de tamaño táctil](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
