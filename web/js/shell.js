export const appBase = new URL('../', import.meta.url);
export const namespace = `ofdm:${appBase.pathname}`;
export const themes = Object.freeze(['naturalista', 'explorador', 'artistico', 'literario', 'ludico', 'nocturno']);
export const get = id => document.getElementById(id);
const themeKey = `${namespace}:theme:v1`;

export function applyTheme(theme) {
  document.documentElement.dataset.theme = themes.includes(theme) ? theme : 'explorador';
}

export function saveTheme(theme) {
  applyTheme(theme);
  localStorage.setItem(themeKey, document.documentElement.dataset.theme);
}

try {
  applyTheme(localStorage.getItem(themeKey));
} catch {
  applyTheme('explorador');
}

const status = get('offline-status');
const banner = get('update-banner');
const bannerText = get('update-text');
const updateNow = get('update-now');
const updateLater = get('update-later');
const footerUpdate = get('update-footer');
let pending = null;
let accepted = false;
let reloading = false;
let outdated = false;

// Las páginas auxiliares del laboratorio comparten este módulo y no tienen aviso de actualización.
const reveal = (node, visible) => { if (node) node.hidden = !visible; };

function reload() {
  if (reloading) return;
  reloading = true;
  location.reload();
}

function applyUpdate() {
  if (outdated) { reload(); return; }
  if (!pending) return;
  accepted = true;
  updateNow.disabled = true;
  bannerText.textContent = 'Actualizando el paseo…';
  reveal(banner, true);
  pending.postMessage({ type: 'SKIP_WAITING' });
}

function showBanner(message, action) {
  if (!banner) return;
  bannerText.textContent = message;
  updateNow.textContent = action;
  updateNow.disabled = false;
  reveal(banner, true);
}

updateNow?.addEventListener('click', applyUpdate);
footerUpdate?.addEventListener('click', applyUpdate);
updateLater?.addEventListener('click', () => { banner.hidden = true; });

async function setupOffline() {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) {
    status.textContent = 'Modo sin conexión no disponible. Usá HTTPS o localhost.';
    return;
  }
  const worker = navigator.serviceWorker;
  let controlled = Boolean(worker.controller);
  const registration = await worker.register(new URL('sw.js', appBase), { updateViaCache: 'none' });
  function showStatus() {
    if (outdated) return;
    if (registration.waiting && worker.controller) {
      status.textContent = 'Actualización preparada. Se aplica cuando quieras.';
      reveal(footerUpdate, true);
      // El aviso se ofrece una vez por versión descargada; «Más tarde» deja el botón al pie.
      if (pending !== registration.waiting) {
        pending = registration.waiting;
        showBanner('Hay una versión nueva del paseo. Tus guardados y partidas se conservan.', 'Actualizar ahora');
      }
    } else if (worker.controller) {
      status.textContent = 'Disponible sin conexión';
      reveal(footerUpdate, false);
    }
  }
  function observeInstallation() {
    const installing = registration.installing;
    installing?.addEventListener('statechange', () => {
      if (installing.state === 'redundant' && !worker.controller) {
        status.textContent = 'No se pudo preparar la copia sin conexión.';
      } else {
        showStatus();
      }
    });
  }
  registration.addEventListener('updatefound', observeInstallation);
  worker.addEventListener('controllerchange', () => {
    if (accepted) { reload(); return; }
    if (!controlled) {
      controlled = true;
      showStatus();
      return;
    }
    // Otra pestaña aplicó la versión nueva: no se interrumpe lo que se está haciendo acá.
    outdated = true;
    pending = null;
    status.textContent = 'El paseo se actualizó. Recargá para usar la versión nueva.';
    reveal(footerUpdate, true);
    showBanner('El paseo se actualizó en otra pestaña.', 'Recargar');
    addEventListener('hashchange', reload, { once: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && navigator.onLine) registration.update().catch(() => {});
  });
  observeInstallation();
  showStatus();
}

setupOffline().catch(() => { status.textContent = 'No se pudo preparar la copia sin conexión.'; });
