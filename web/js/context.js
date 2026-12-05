export const localZone = 'America/Argentina/Buenos_Aires';

export function createContext({
  now = new Date(), timeZone = localZone, location = null, destination = null,
  availabilityMinutes = null, route = null, activeRoute = null, proximity = null, preferences = {}, history = [],
  intent = null, availableContent = [],
} = {}) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const parts = Object.fromEntries(formatter.formatToParts(now).map(({ type, value }) => [type, value]));
  return {
    now: now.toISOString(),
    local: { timeZone, date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), minute: Number(parts.minute) },
    location, destination, availabilityMinutes, route, activeRoute, proximity, preferences, intent,
    availableContent: [...availableContent],
    history: [...history],
    interactions: {
      shown: [...new Set(history.filter(event => event.type === 'mostrar').map(event => event.itemId))],
      consulted: [...new Set(history.filter(event => event.type === 'consultar').map(event => event.itemId))],
      selected: [...new Set(history.filter(event => event.type === 'seleccionar').map(event => event.itemId))],
      discarded: [...new Set(history.filter(event => event.type === 'descartar').map(event => event.itemId))],
      completed: [...new Set(history.filter(event => event.type === 'completar').map(event => event.itemId))],
    },
  };
}
