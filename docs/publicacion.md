# Publicación en GitHub Pages

La raíz pública es `web/`. GitHub Pages sirve esos archivos tal como están, con `index.html` en la raíz del artefacto. Node.js y Playwright son herramientas de desarrollo local. El sitio de proyecto quedará en `https://OWNER.github.io/otras-formas-de-mirar/` si el repositorio se llama `otras-formas-de-mirar` y usa el dominio estándar. [Tipos de sitio y direcciones](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages).

## 1. Preparación local

1. Desde la carpeta del proyecto, ejecutá estas verificaciones con Node.js 22 o posterior. Revisá la salida completa antes de iniciar el despliegue.

   ```powershell
   $env:PLAYWRIGHT_BROWSERS_PATH = Join-Path (Get-Location) '.browsers'
   $env:npm_config_cache = Join-Path (Get-Location) '.npm-cache'
   npm ci --ignore-scripts
   npx playwright install chromium
   npm run check
   npm run test:unit
   npm run test:e2e
   npm run dev
   ```

2. Abrí `http://127.0.0.1:4173/otras-formas-de-mirar/`. La subruta reproduce la estructura de un sitio de proyecto. Comprobá que HTML, módulos, CSS, JSON, manifiesto y `sw.js` se sirvan desde allí y que el worker solo controle esa subruta. En el código conservá referencias como `./archivo`, `../archivo` o `new URL(ruta, import.meta.url)` según qué archivo resuelva la ruta. Usá `./` en el alcance y la URL de inicio del manifiesto. `http://127.0.0.1` funciona en el equipo que aloja el entorno de pruebas. Un teléfono en la misma red que consulta la IP LAN del equipo por HTTP puede quedar fuera del contexto seguro requerido. [Registro y alcance del Service Worker](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register).
3. Revisá el contenido que entrará al repositorio y al artefacto. Si el repositorio es público, también será visible el historial de Git. Incluí solo código, datos autorizados y licencias. Mantené afuera las exportaciones de eventos, ubicaciones personales, credenciales, medios de las investigaciones y archivos de trabajo. La visibilidad del sitio debe ser pública para admitir visitas sin cuenta. Elegí un repositorio público si usás GitHub Free. Una organización Enterprise puede tener controles adicionales. [Creación y visibilidad del sitio](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site).

## 2. Primer despliegue autorizado

1. El responsable con acceso de administración crea o designa un repositorio exclusivo en GitHub y habilita Actions. Para un repositorio nuevo, crealo vacío con rama principal `main`. Ejecutá los comandos desde la raíz local, con una sesión de Git autorizada. En un repositorio preexistente, usá su clon e incorporá los archivos de forma habitual.

   ```powershell
   git init -b main
   git add --all
   git diff --cached --name-status
   git commit -m "Preparar Otras formas de mirar"
   git remote add origin https://github.com/OWNER/otras-formas-de-mirar.git
   git push -u origin main
   ```

2. En **Settings → Pages → Build and deployment → Source**, seleccioná **GitHub Actions**. En **Settings → Environments → github-pages**, cuando el entorno esté disponible, verificá que solo `main` pueda desplegar. Si la organización usa una lista de acciones permitidas, debe incluir las acciones oficiales fijadas en `.github/workflows/pages.yml` y la dependencia `actions/upload-artifact` que utiliza la acción de empaquetado. [Configuración de Actions para repositorios](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository).
3. En **Actions → Publicar en GitHub Pages → Run workflow**, seleccioná `main` y ejecutá. Con GitHub CLI autenticada, la misma operación es `gh workflow run pages.yml --ref main`. Para monitorear, `gh run list --workflow pages.yml` muestra el identificador y `gh run watch ID --exit-status` espera el resultado. La publicación empieza con esta ejecución manual. El trabajo de artefacto lee la configuración y empaqueta `web/`. El de despliegue usa los permisos temporales `pages: write` e `id-token: write` con el token que provee GitHub. [Workflows personalizados de Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
4. Abrí **Settings → Pages → Visit site** y verificá **Enforce HTTPS**. Si el dominio estándar ya fuerza HTTPS, la opción puede aparecer marcada. Copiá el enlace emitido por Pages para compartirlo con visitantes. GitHub administra el dominio estándar y su certificado. Admití recursos externos solo por HTTPS para evitar contenido mixto. [HTTPS en GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https).

## 3. Validación sobre la URL publicada

```powershell
$site = 'https://OWNER.github.io/otras-formas-de-mirar/'
$http = $site -replace '^https:', 'http:'
curl.exe -fsSL -o NUL -w '%{http_code} %{url_effective}\n' $http
curl.exe -fsSI $site
curl.exe -fsSI "${site}manifest.webmanifest"
curl.exe -fsSI "${site}sw.js"
```

- Confirmá el resultado final `200` sobre HTTPS, MIME de JavaScript para los módulos y el worker, rutas relativas intactas y ausencia de errores en la consola. En la pestaña Network verificá los códigos de respuesta y los encabezados `Content-Type` y `Cache-Control`. Las URL para los recursos del proyecto deben conservar `/otras-formas-de-mirar/`. GitHub Pages asigna los tipos MIME por extensión. [Tipos MIME en Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site#mime-types-on-github-pages).
- Abrí la URL de Pages en Chrome en un Android físico sin sesión de GitHub, idealmente con datos móviles. Probá botones táctiles, permitir y denegar ubicación, recuperación por ubicación manual y apertura de Google Maps. Comprobá el destino y las paradas en el producto que se abra en ese teléfono. El navegador o sistema operativo puede pedir permisos propios de ubicación.
- En una pestaña normal, usá la app conectada hasta que indique **Disponible sin conexión**. Activá modo avión, recargá y comprobá que reaparezcan la interfaz y los datos locales. Volvé a conectarte y verificá un servicio externo con datos de demostración. La primera carga y el registro inicial del worker requieren red. Las teselas externas, el ruteo nuevo de red y Google Maps dependen de sus respectivos servicios.
- GitHub registra la IP de los visitantes del sitio web por motivos de seguridad. Ese registro pertenece al alojamiento web. [Acceso público y datos del alojamiento](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages).

Ante un `404`, revisá primero el paso fallido de Actions, la fuente activa en Settings y el `index.html` en la raíz del artefacto. Si falla un recurso individual, compará la ruta solicitada y las mayúsculas del nombre con el contenido de `web/`. Si la ejecución de despliegue figura bloqueada, revisá la rama, la protección del entorno `github-pages` y la política del repositorio. [Diagnóstico de errores 404 en Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/troubleshooting-404-errors-for-github-pages-sites).

## 4. Actualización y marcha atrás

1. Registrá el SHA que figura en la ejecución exitosa de Actions. Antes de volver a publicar, actualizá la lista de precaché si cambiaron los archivos y asigná una versión de caché nueva al worker. Conservá la URL del worker. Corré las verificaciones locales, hacé commit, ejecutá `git push origin main` y volvé a ejecutar `pages.yml`. GitHub indica que los cambios pueden tardar hasta diez minutos en verse. [Consulta del sitio publicado](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site#viewing-your-published-site).
2. Separá el diagnóstico de la caché HTTP, Cache Storage y el estado del worker. En un perfil de prueba, abrí la versión anterior primero y luego accedé conectado tras desplegar. Desde la 1.3.0, la versión nueva queda en espera y la aplicación ofrece **Actualizar ahora** o **Más tarde**, con acceso al pie; las demás pestañas avisan que conviene recargar. El salto desde versiones hasta 1.2.0 se aplica solo y recarga una vez. Desde la 1.4.0 la copia en espera responde `GET_VERSION` y sólo se ofrece si es más nueva: actualizá a la vez `VERSION` en `sw.js` y el número al pie de `index.html`. La lista `LEGACY` de `sw.js` describe esas versiones antiguas: no agregues la 1.3.0 ni posteriores. Verificá que aparezca la versión nueva y que funcione al perder conexión. Un perfil nuevo permite comprobar qué recibe una visita inicial. Evitá borrar los datos del sitio de un visitante como solución de actualización, porque se perdería su historial local. [Ciclo de actualización del Service Worker](https://developer.chrome.com/docs/workbox/service-worker-lifecycle).
3. Si hay una regresión, revertí el cambio con `git revert SHA_DEL_CAMBIO`, dejá un identificador de caché nuevo en `sw.js` para la reedición y restaurá la lista de archivos correspondiente. Repetí los tests y el despliegue con el SHA corregido. Verificá conectividad y actualización en el perfil nuevo y en uno que hubiera cargado la versión fallida.

## Alternativa por rama

Usala si la política del repositorio impide ejecutar el workflow personalizado. Desde un `main` limpio y confirmado, `git subtree push --prefix=web origin gh-pages` publica el historial de `web/` en la raíz de una rama dedicada. En **Settings → Pages**, elegí **Deploy from a branch → gh-pages → / (root)**. Repetí el comando al actualizar `main`. Requiere `git subtree` y acceso de escritura autenticado a la rama. GitHub Pages admite la raíz o `/docs` como origen por rama. `web/` como subcarpeta de `main` no figura entre esas opciones. Conservá `web/.nojekyll` para omitir Jekyll en la alternativa por rama. La acción de artefactos del flujo principal excluye archivos ocultos y no necesita ese marcador. Elegí una sola fuente de despliegue. [Configuración de origen](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [Acción de artefactos fijada](https://github.com/actions/upload-pages-artifact/blob/7b1f4a764d45c48632c6b24a0339c27f5614fb0b/action.yml).

## Restricciones y alcance comprobado

- Pages sirve archivos estáticos. Un JSON externo requiere HTTPS y, si es de otro origen, CORS habilitado por su servidor. Pages no guarda credenciales ni procesa solicitudes del visitante en código propio. Evitá publicar borradores en un sitio público aunque el código fuente tenga visibilidad restringida.
- GitHub indica un límite de 1 GB para el sitio publicado, 1 GB recomendado para el repositorio, un límite flexible de 100 GB mensuales de tráfico y 10 minutos por despliegue. El límite flexible de 10 builds por hora aplica al despliegue por rama, con excepción del workflow personalizado. [Límites de GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).
- `actionlint` 1.7.12 verificó el workflow. Los cuatro SHA se contrastaron con sus etiquetas en los repositorios oficiales de las acciones. GNU tar reprodujo los filtros de la acción sobre `web/` y produjo un artefacto con 29 archivos estáticos. Un repositorio Git bare local de prueba recibió el primer envío por subtree y una actualización de `gh-pages`. Siguen pendientes ejecutar un despliegue real autorizado, confirmar el sitio público por HTTPS y verificar el acceso y la transición offline en un Android físico.
