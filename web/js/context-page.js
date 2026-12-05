import { appBase, get, namespace, saveTheme } from './shell.js';
import { loadCatalog } from './catalog.js';
import { createContext } from './context.js';
import { browserStore, createEventLog } from './storage.js';

const log = createEventLog(browserStore, namespace);
const eventStatus = get('event-status');
const catalogStatus = get('catalog-status');
const select = get('activity');
const theme = get('theme');
const confirm = get('confirm');
const loadButton = get('load-catalog');
const eventButtons = [...get('event-actions').querySelectorAll('button')];
let catalogLoaded = false;

function refresh() {
  let history = [];
  try {
    history = log.read();
    get('event-count').textContent = `${history.length} ${history.length === 1 ? 'evento' : 'eventos'}`;
  } catch {
    eventStatus.textContent = 'El almacenamiento local está bloqueado.';
    get('event-count').textContent = 'Cantidad no disponible';
  }
  const minutes = get('minutes');
  const context = createContext({
    availabilityMinutes: minutes.validity.valid && Number.isFinite(minutes.valueAsNumber) ? minutes.valueAsNumber : null,
    preferences: { theme: theme.value },
    history,
  });
  const { date, hour, minute } = context.local;
  const pad = value => String(value).padStart(2, '0');
  const availability = context.availabilityMinutes === null ? 'disponibilidad sin indicar' : `${context.availabilityMinutes} min disponibles`;
  get('local-time').textContent = `${date} ${pad(hour)}:${pad(minute)} (Buenos Aires) · ${availability}.`;
}

function populate(catalog, label) {
  select.replaceChildren(...catalog.items.map(item => new Option(item.title, item.id)));
  select.disabled = !catalog.items.length;
  for (const button of eventButtons) button.disabled = select.disabled;
  catalogStatus.textContent = `${label} · ${catalog.items.length} elementos.`;
  catalogLoaded = true;
}

get('catalog-form').addEventListener('submit', async event => {
  event.preventDefault();
  const url = new URL(get('catalog-url').value);
  if (url.protocol !== 'https:' || url.username || url.password) {
    catalogStatus.textContent = 'Usá una URL HTTPS pública sin credenciales.';
    return;
  }
  if (loadButton.disabled) return;
  loadButton.disabled = true;
  catalogStatus.textContent = 'Consultando el catálogo externo…';
  try {
    populate(await loadCatalog(url), 'Catálogo externo');
  } catch (error) {
    catalogStatus.textContent = `${error.message} ${catalogLoaded ? 'Se conserva el catálogo anterior.' : 'Probá nuevamente.'}`;
  } finally {
    loadButton.disabled = false;
  }
});

async function seedCatalog() {
  try {
    populate(await loadCatalog(new URL('data/catalogo.json', appBase)), 'Catálogo incluido');
  } catch {
    catalogStatus.textContent = 'El catálogo incluido no está disponible.';
  } finally {
    loadButton.disabled = false;
  }
}

async function writeLog(action) {
  try {
    if (navigator.locks) await navigator.locks.request(`${namespace}:events`, action);
    else action();
  } catch {
    eventStatus.textContent = 'El navegador no permitió modificar el registro local.';
  }
  refresh();
}

for (const button of eventButtons) {
  button.addEventListener('click', () => {
    const { event: type } = button.dataset;
    const itemId = select.value;
    writeLog(() => {
      log.record(type, itemId);
      eventStatus.textContent = `Acción registrada: ${type}.`;
    });
  });
}

get('export').addEventListener('click', () => {
  try {
    const exported = { version: 1, events: log.read() };
    const url = URL.createObjectURL(new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'otras-miradas-eventos.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    eventStatus.textContent = 'No se pudieron exportar los registros.';
  }
});

get('clear').addEventListener('click', () => {
  confirm.returnValue = '';
  confirm.showModal();
});
confirm.addEventListener('close', () => {
  if (confirm.returnValue !== 'clear') return;
  writeLog(() => {
    log.clear();
    eventStatus.textContent = 'Registros borrados.';
  });
});
theme.value = document.documentElement.dataset.theme;
theme.addEventListener('change', () => {
  try {
    saveTheme(theme.value);
  } catch {
    eventStatus.textContent = 'La ambientación se aplicó para esta página. El navegador impidió guardarla.';
  }
  refresh();
});
get('refresh-context').addEventListener('click', refresh);
window.addEventListener('storage', refresh);
refresh();
seedCatalog();
