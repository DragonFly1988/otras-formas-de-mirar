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

async function setupOffline() {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) {
    status.textContent = 'Modo sin conexión no disponible. Usá HTTPS o localhost.';
    return;
  }
  const worker = navigator.serviceWorker;
  const registration = await worker.register(new URL('sw.js', appBase), { updateViaCache: 'none' });
  function showStatus() {
    if (registration.waiting && worker.controller) {
      status.textContent = 'Actualización preparada. Cerrá y volvé a abrir todas las pestañas del paseo.';
    } else if (worker.controller) {
      status.textContent = 'Disponible sin conexión';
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
  worker.addEventListener('controllerchange', showStatus);
  observeInstallation();
  showStatus();
}

setupOffline().catch(() => { status.textContent = 'No se pudo preparar la copia sin conexión.'; });
