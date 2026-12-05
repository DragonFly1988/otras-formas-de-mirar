// Piezas de la hoja de recorrido: desvíos, formas de caminar, paradas, secuencia y puntos útiles.
import { el, press, paragraph } from './view.js';
import { shapes, budgets, walkSpeed } from './streets.js';
import { needs, utilKinds, hoursLine, mapsStops, statusText } from './walk.js';
import { distanceLabel } from './places.js';

export const themes = [
  ['', 'Sin temática'], ['arquitectura', 'Arquitectura'], ['arte', 'Arte'], ['libros', 'Librerías'],
  ['gastronomia', 'Gastronomía'], ['naturaleza', 'Naturaleza'], ['curiosidades', 'Curiosidades'],
  ['fotografia', 'Fotografía'], ['utiles', 'Comercios útiles'],
];

export const minutes = metres => Math.max(1, Math.round(metres / walkSpeed / 60));

const field = (label, options, value, change) => {
  const select = el('select', {}, options.map(([id, title]) => el('option', {value:id}, title)));
  select.value = value;
  select.addEventListener('change', () => change(select.value));
  return el('label', {}, label, select);
};

export function deviationPanel(progress, { moving, quiet, onQuiet, onResume, onDirect, onOther, onLocate }) {
  if (!progress) return null;
  if (progress.status === 'sin-gps') {
    return moving && el('p', {class:'walk-state'}, 'Sin ubicación en vivo: el avance no se mueve solo. ',
      press('Seguir mi ubicación', onLocate, 'inline-button'));
  }
  const text = statusText[progress.status];
  if (progress.status !== 'fuera') return el('p', {class:'walk-state', 'data-status':progress.status, role:'status'}, text);
  const away = progress.offsetM ? ` A unos ${distanceLabel(progress.offsetM)} del trazado.` : '';
  if (quiet) return el('p', {class:'walk-state', 'data-status':'fuera'}, text + away + ' ',
    press('Ver opciones', () => onQuiet(false), 'inline-button'));
  return el('section', {class:'walk-away', 'data-status':'fuera'},
    paragraph(text + away + ' El recorrido y las paradas siguen como estaban.', 'walk-state'),
    el('div', {class:'walk-away-actions'},
      press('Seguir explorando', () => onQuiet(true), 'chip'),
      press('Retomar el recorrido', onResume, 'chip'),
      press('Ir al destino desde acá', onDirect, 'chip'),
      press('Otro camino desde acá', onOther, 'chip')));
}

export function formsPanel({ theme, budget, current, driftSeen, onShape, onTheme, onBudget, open, onOpen }) {
  const chips = el('div', {class:'walk-shapes', role:'group', 'aria-label':'Formas de caminar'},
    shapes.filter(([id]) => id !== 'directo').map(([id, label, help]) => press(
      id === 'deriva' && driftSeen ? 'Otra deriva' : label, () => onShape(id), 'chip',
      {'data-shape':id, 'aria-pressed':String(current === id), title:help})));
  const adjust = el('details', {class:'walk-adjust'},
    el('summary', {}, 'Ajustar: qué buscar y cuánto desviarse'),
    field('Qué queremos encontrar', themes, theme, onTheme),
    field('Tiempo adicional', budgets.map(([id, label]) => [id, label]), budget, onBudget),
    el('ul', {class:'walk-help'}, shapes.slice(1).map(([, label, help]) => el('li', {}, el('strong', {}, label + ': '), help))));
  adjust.open = open;
  adjust.addEventListener('toggle', () => onOpen(adjust.open));
  return el('section', {class:'walk-forms'}, el('h2', {}, 'Otra manera de caminar'), chips, adjust);
}

export function stopsPanel(stops, { onMove, onMark, onRemove, onAdd, extraTitles }) {
  const pending = stops.filter(stop => stop.status === 'pendiente');
  const rest = stops.filter(stop => stop.status !== 'pendiente');
  if (!pending.length && !rest.length && !extraTitles.length) return null;
  const tool = (label, name, run, disabled) => press(label, run, 'chip', {'aria-label':name, disabled});
  return el('section', {class:'walk-stops'}, el('h2', {}, 'Paradas'),
    extraTitles.length > 0 && paragraph('El trazado elegido incluye: ' + extraTitles.join(', ') + '.', 'muted'),
    pending.length > 0 && el('ol', {class:'walk-stop-list'}, pending.map((stop, index) => el('li', {'data-stop':stop.id},
      el('strong', {}, stop.title),
      el('div', {class:'walk-stop-tools'},
        pending.length > 1 && tool('↑', 'Subir ' + stop.title, () => onMove(stop.id, -1), index === 0),
        pending.length > 1 && tool('↓', 'Bajar ' + stop.title, () => onMove(stop.id, 1), index === pending.length - 1),
        tool('Visitada', 'Marcar como visitada: ' + stop.title, () => onMark(stop.id, 'visitada')),
        tool('Omitir', 'Omitir: ' + stop.title, () => onMark(stop.id, 'omitida')),
        tool('Quitar', 'Quitar parada: ' + stop.title, () => onRemove(stop.id)))))),
    rest.length > 0 && el('ul', {class:'walk-stop-done'}, rest.map(stop => el('li', {},
      el('span', {}, `${stop.title} · ${stop.status === 'visitada' ? 'visitada' : 'omitida'}`),
      tool('Volver a sumar', 'Volver a sumar ' + stop.title, () => onAdd(stop.id)),
      tool('Quitar', 'Quitar parada: ' + stop.title, () => onRemove(stop.id))))),
    pending.length > mapsStops && paragraph(`Google Maps recibe sólo las primeras ${mapsStops} paradas.`, 'muted'));
}

export function needsPanel(active, results, { onNeed, onPick, moment, date, loading, along }) {
  const chips = el('div', {class:'walk-shapes', role:'group', 'aria-label':'Necesidades'},
    needs.map(([id, label]) => press(label, () => onNeed(active === id ? '' : id), 'chip',
      {'data-need':id, 'aria-pressed':String(active === id)})));
  const list = active && (loading ? paragraph('Buscando en la copia guardada…', 'muted')
    : results.length ? el('ul', {class:'walk-found'}, results.map(({ item, offsetM, aheadM, straightM }) => el('li', {},
      el('button', {type:'button', class:'map-point-row', 'data-place':item.id, onclick:() => onPick(item.id)},
        el('span', {class:'map-result-text'},
          el('strong', {}, item.title), ' ',
          el('span', {}, [utilKinds[item.kind], offsetM !== null
            ? `${along ? 'en ' + distanceLabel(aheadM) + ' de recorrido · ' : ''}a ${distanceLabel(offsetM)} del trazado`
            : `${distanceLabel(straightM)} en línea recta`].join(' · ')), ' ',
          el('span', {class:'walk-hours'}, hoursLine(item, moment.day, moment.minute)))))))
      : paragraph('No hay datos cargados para esto cerca del tramo ni de la posición.', 'muted'));
  return el('section', {class:'walk-needs'}, el('h2', {}, '¿Necesitan algo?'), chips, list,
    active && date && paragraph(`Datos de OpenStreetMap del ${date}. No confirman que sigan existiendo ni que estén abiertos.`, 'muted ofdm-map-hint'));
}

export function sequenceRows(entries, { selected, paceM, onPick, badge, kind }) {
  return entries.map(entry => el('li', {},
    el('button', {type:'button', class:'map-point-row', 'data-place':entry.place.id,
      'aria-current':entry.place.id === selected ? 'true' : null, onclick:() => onPick(entry.place.id)},
      el('span', {class:'walk-number', 'aria-hidden':'true'}, String(entry.number)), badge(entry),
      el('span', {class:'map-result-text'},
        el('strong', {}, entry.place.title), ' ',
        el('span', {}, [entry.stop && 'Parada', !entry.stop && kind(entry.place),
          entry.passed ? 'ya quedó atrás'
            : entry.aheadM < 40 ? 'a la altura de ustedes' : `en ${distanceLabel(entry.aheadM)} de recorrido · unos ${Math.max(1, Math.round(entry.aheadM / paceM))} min`,
          `a ${distanceLabel(entry.offsetM)} del trazado`].filter(Boolean).join(' · '))))));
}
