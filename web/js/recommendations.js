import { distance, nearRoute, point } from './geometry.js';

const minutes = time => /^\d\d:\d\d$/.test(time ?? '') ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : null;
const words = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const tagsOf = item => words((item.categories ?? []).join(' '));
export const timeLabel = minute => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

export function toPoint(coordinates) {
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  try { return point(coordinates[1], coordinates[0]); } catch { return null; }
}

const street = item => /espacio publico|arte publico|pasaje|microdetalle|mirar desde|arquitectura/.test(tagsOf(item))
  && !/museo|comercio|teatro|cultural venue/.test(tagsOf(item));
const commercial = item => /comercio|helad|librer|gastronomia|picada|quesos|fiambre/.test(tagsOf(item));

function attention(item) {
  const quick = item.quick_observation?.seconds;
  const duration = (Number.isFinite(quick) && quick>0 ? quick/60 : null)
    ?? item.observation_duration_minutes ?? item.duration_minutes;
  return typeof duration === 'number' ? duration : duration?.min ?? (item.type === 'event' ? 30 : 12);
}

function eventAvailability(item, context, arrival, delay) {
  const {date, hour, minute} = context.local;
  const now = hour * 60 + minute;
  if (!item.date || item.status !== 'CONFIRMED') return { state:'unknown', label:'Programación por confirmar' };
  if (item.date < date) return { state:'unavailable', label:'Fecha pasada' };
  const starts = (item.start_times ?? [item.start_time]).map(minutes).filter(Number.isFinite).sort((a,b)=>a-b);
  if (!starts.length) return { state:'unknown', label:'Horario por confirmar' };
  if (item.date > date) return { state:'future', label:'En la agenda · cupo por confirmar' };
  const start = starts[0];
  const midnightEnd = minutes(item.end_time);
  const end = midnightEnd !== null && midnightEnd <= start ? midnightEnd + 1440 : midnightEnd;
  const buffer = item.arrival_buffer_minutes ?? 5;
  const dropIn = starts.length===1 && /festival|feria|lutheria|jornada patrimonial|juegos de mesa/.test(words(item.title)) && end !== null;
  if (delay === null) {
    if (dropIn && now>=end || !dropIn && now>starts.at(-1)-buffer) return {state:'unavailable',label:'Pasó la ventana de llegada'};
    const next = starts.find(slot=>slot>now);
    const when = next === undefined ? 'En la agenda' : `Programado a las ${timeLabel(next)}`;
    return {state:'future',label:`${when} · tiempo de llegada y cupo por confirmar`};
  }
  if (dropIn) {
    const latest = end - attention(item) - buffer - delay;
    if (now > latest) return { state:'unavailable', label: now >= end ? 'Terminó' : 'Queda poco margen' };
    if (arrival < start) return { state:'future', label:`Empieza a las ${item.start_time} · cupo por confirmar`, latest, wait:start-arrival };
    return { state:'scheduled', label:`Programado hasta las ${item.end_time} · cupo por confirmar`, latest };
  }
  const next = starts.find(slot=>arrival + buffer <= slot);
  if (next === undefined) return { state:'unavailable', label: now > starts.at(-1) ? 'Ya empezó' : 'Queda poco margen para llegar' };
  return { state:'future', label:`Empieza a las ${timeLabel(next)} · cupo por confirmar`, latest:next-buffer-delay, wait:next-arrival };
}

export function availability(item, context, travel = null) {
  const { date, hour, minute } = context.local;
  const now = hour * 60 + minute;
  const delay = travel ?? 0;
  const arrival = travel === null ? null : now + delay;
  if (/^(CLOSED|CANCELLED|CANCELED|UNAVAILABLE|RESTRICTED)$/.test(item.status ?? '')
      || /^(CLOSED|CANCELLED|CANCELED|UNAVAILABLE|RESTRICTED)$/.test(item.availability ?? '')) {
    return { state:'unavailable', label:'Sin acceso confirmado' };
  }
  if (item.type === 'event') return eventAvailability(item, context, arrival, travel);
  if (item.type === 'prompt' || item.type === 'game') return { state:'anytime', label:'A tu ritmo' };
  const day = new Date(`${date}T12:00:00Z`);
  const previous = new Date(day.getTime()-86400000);
  const previousDate = previous.toISOString().slice(0,10);
  const published = (item.opening_windows ?? []).filter(window=>['published','partial'].includes(window.certainty)).flatMap(window=>{
    const start = minutes(window.open);
    const ending = minutes(window.close);
    if (start===null || ending===null) return [];
    const crossesMidnight=ending<start;
    const today=window.valid_on ? window.valid_on===date : window.days?.includes(day.getUTCDay());
    const yesterday=window.valid_on ? window.valid_on===previousDate : window.days?.includes(previous.getUTCDay());
    const toWindow = offset => {
      const open=start+offset;
      const close=ending+offset+(crossesMidnight?1440:0);
      const entry=minutes(window.last_entry);
      const last=entry===null ? close : entry+offset+(crossesMidnight&&entry<start?1440:0);
      return {open,close,last,sector:window.source_kind==='sector' || window.certainty==='partial'};
    };
    return [...(yesterday&&crossesMidnight ? [toWindow(-1440)] : []), ...(today ? [toWindow(0)] : [])];
  }).sort((a,b)=>a.open-b.open);
  for (const {open,close,last,sector} of published) {
    const latest = Math.min(last-4,close-attention(item)-5)-delay;
    if (Math.max(now,open-delay)>latest) continue;
    const unknown = sector || item.visit_availability === 'UNKNOWN' || (commercial(item) && item.visit_availability !== 'CONFIRMED');
    const schedule = sector ? 'Horario declarado a la asociación sectorial' : 'Horario publicado';
    if (now < open) return {state:'future',label:`${schedule} desde las ${timeLabel(open)} · disponibilidad por confirmar`,
      latest,wait:arrival===null ? null : Math.max(0,open-arrival),inPublishedWindow:false,sector};
    if (travel === null) return {state:'unknown',label:`${schedule} hasta las ${timeLabel(close%1440)} · confirmá el acceso`,
      inPublishedWindow:true,sector};
    return {state:unknown ? 'unknown' : 'scheduled',label:`${schedule} hasta las ${timeLabel(close%1440)} · confirmá el acceso`,
      latest,inPublishedWindow:true,sector};
  }
  if (published.length) return { state:'unavailable',label:'Fuera de la ventana de visita' };
  if ((item.opening_windows ?? []).some(window => window.complete_week === true)) return { state:'unavailable', label:'Cerrado según el horario publicado' };
  if (street(item)) return { state:'anytime', label:'Observación desde el espacio público' };
  return { state:'unknown', label:'Disponibilidad por confirmar' };
}

const profiles = {
  explorar:    { filter:item=>item.type==='place' || item.type==='prompt', weights:[.26,.1,.24,.12,.15,.13] },
  cerca:       { filter:item=>item.type==='place' || item.type==='event', weights:[.62,.08,.11,.07,.05,.07] },
  comprar:     { filter:item=>item.type==='place'&&commercial(item), weights:[.18,.22,.04,.29,.14,.13] },
  camino:      { filter:item=>['place','event','object'].includes(item.type), weights:[.56,.13,.1,.06,.08,.07] },
  sorpresa:    { filter:item=>item.type!=='event', weights:[.07,.04,.45,.12,.26,.06] },
  agenda:      { filter:item=>item.type==='event', weights:[.07,.1,.04,.16,.04,.59] },
  botanico:    { filter:item=>item.id==='place.jardin-botanico'||/botanic|escultura|paisaj/.test(tagsOf(item)), weights:[.03,.15,.21,.25,.26,.1] },
  juegos:      { filter:item=>item.type==='game', weights:[0,.31,.13,.08,.42,.06] },
  miradas:     { filter:item=>item.type==='prompt', weights:[0,.23,.24,.07,.43,.03] },
};

function estimate(item, context, origin) {
  const destination=toPoint(item.coordinates);
  const range=origin && destination ? distance(origin,destination) : null;
  if (context.activeRoute?.destinationId===item.id) {
    const active=routeProgress(context);
    if (!active || active.progress===null) return {range,travel:null,route:false};
    const remaining=Math.max(0,active.length-active.progress);
    const approach=active.approach*1.4/72;
    return {range,travel:Math.ceil(remaining/active.pace+approach),
      route:active.approach<=20,selectedRoute:active.approach<=20};
  }
  const planned=context.route?.find?.(entry=>entry.destination_id===item.id && entry.stop_ids?.length===0);
  if (planned) return {range,travel:Math.ceil(planned.duration_seconds/60),route:true};
  if (range===null || (origin?.accuracy ?? 0)>700) return {range:null,travel:null,route:false};
  return {range,travel:Math.ceil((range+Math.max(0,origin?.accuracy ?? 0))*1.4/72),route:false};
}

function routeProgress(context) {
  const route=context.activeRoute;
  if (!route?.geometry?.length || route.geometry.length<2 || context.destination && context.destination!==route.destinationId) return null;
  const origin=context.location;
  const accuracy=origin?.accuracy ?? 0;
  const location=origin && accuracy<=140 ? nearRoute(origin,route.geometry) : null;
  // El avance seguido por el mapa manda: salir del trazado no devuelve el paseo al comienzo.
  const tracked=route.progress && route.progress.status!=='sin-gps' ? route.progress : null;
  const liveProgress=tracked ? tracked.alongM : location && location.offsetM<=Math.max(140,accuracy*2) ? location.alongM : null;
  const length=route.geometry.reduce((sum,pos,index,line)=>index ? sum+distance(line[index-1],pos) : 0,0);
  const approach=liveProgress===null ? null : location?.offsetM ?? tracked?.offsetM ?? 0;
  const pace=route.durationS>0 && length>0 ? length/(route.durationS/60) : 72;
  return {route,origin,progress:liveProgress,length,approach,pace};
}

function corridorMetrics(item, corridor, direct) {
  if (!corridor || item.id===corridor.route.destinationId) return null;
  const coordinate=toPoint(item.coordinates);
  if (!coordinate) return null;
  const {route,origin,progress,approach,pace}=corridor;
  const hit=nearRoute(coordinate,route.geometry);
  if (!hit || hit.offsetM>320 || progress!==null && hit.alongM+100<progress) return null;
  const aheadM=progress===null ? null : hit.alongM-progress;
  const aliases=[item.id,...(item.alias_ids ?? [])];
  const detour=aliases.map(id=>route.detours?.[id]).find(measured=>
    measured && (!measured.origin || origin && (origin.accuracy ?? 0)<=140 && distance(origin,measured.origin)<=120)) ?? null;
  const travel=aheadM===null ? null : Math.ceil(Math.max(0,aheadM)/pace+(approach+hit.offsetM)*1.4/72);
  return {range:direct.range,travel,route:false,offsetM:Math.round(hit.offsetM),aheadM,detour,corridor:true,
    behind:aheadM!==null && aheadM<-20};
}

const bound = n => Math.min(1, Math.max(0,n));
const stableNumber = (id, seed) => [...id].reduce((hash,char)=>Math.imul(31,hash)+char.charCodeAt(0)|0,seed) >>> 0;

export function recommend(items, context, mode = 'explorar', { limit = 3, topic = '', seed = 0 } = {}) {
  const profile = profiles[mode] ?? profiles.explorar;
  const origin = context.location;
  const corridor=mode==='camino' ? routeProgress(context) : null;
  const discarded = new Set(context.interactions.discarded);
  const viewed = new Set(context.interactions.shown);
  const consulted = new Set(context.interactions.consulted);
  const completed = new Set(context.interactions.completed);
  const now = context.local.hour * 60 + context.local.minute;
  const ranked = items.flatMap(item=>{
    if (!profile.filter(item) || discarded.has(item.id) || (topic && !tagsOf(item).includes(words(topic)))) return [];
    if (completed.has(item.id) && !['prompt','game'].includes(item.type)) return [];
    const direct = estimate(item,context,origin);
    const travel=mode==='camino' ? corridorMetrics(item,corridor,direct) : direct;
    if (!travel || mode==='cerca' && (travel.range === null || travel.range > 1700)) return [];
    const {state,label,latest,wait=0,inPublishedWindow,sector} = availability(item,context,travel.travel);
    if (state==='unavailable') return [];
    const standalone=['prompt','game'].includes(item.type);
    if (context.availabilityMinutes && (!standalone && (travel.travel===null || wait===null)
      || (travel.travel ?? 0)+(wait ?? 0)+attention(item)>context.availabilityMinutes)) return [];
    const horizon=!standalone && travel.travel===null ? 'plan' : state==='future' ? 'later'
      : !travel.corridor && travel.range>2500 ? 'far' : 'now';
    const time = context.availabilityMinutes ?? 45;
    const novelty = completed.has(item.id) ? .1 : consulted.has(item.id) ? .34 : viewed.has(item.id) ? .7 : 1;
    const urgency = Number.isFinite(latest) ? bound(1-(latest-now)/180) : 0;
    const evidence = sector ? .25 : state === 'unknown' ? .32 : item.status === 'CONFIRMED' ? 1 : .67;
    const discovery = /microdetalle|curiosidad|perspectiva|observacion/.test(tagsOf(item)) ? 1 : .35;
    const proximity = travel.corridor
      ? .73*bound(1-(travel.offsetM/320))+.27*bound(1-((travel.aheadM ?? 600)/1700))
      : travel.range===null ? 0 : bound(1-travel.range/3600);
    const vector = [proximity,bound(1-attention(item)/time),discovery,evidence,novelty,urgency];
    let score = vector.reduce((sum,value,index)=>sum + value * profile.weights[index],0);
    if (mode === 'sorpresa') score += ((stableNumber(item.id,seed) % 997) / 997) * .28;
    if (travel.behind) score-=.31;
    if (horizon==='plan') score-=.08;
    if (horizon==='far' && mode!=='sorpresa' && mode!=='agenda') score-=.16;
    if (horizon==='later' && ['cerca','camino','comprar'].includes(mode)) score-=.13;
    if (score < .12 && !(horizon==='plan' && mode==='agenda')) return [];
    return [{item,score,state,label,horizon,inPublishedWindow,observationMinutes:attention(item),
      group:item.categories?.[0] ?? item.type,...travel}];
  }).sort((a,b)=> b.score-a.score || a.item.id.localeCompare(b.item.id));
  const rows = [];
  for (const candidate of ranked) {
    if (rows.filter(row=>row.group===candidate.group).length >= 2) continue;
    rows.push(candidate);
    if (rows.length === limit) break;
  }
  return rows;
}

export function stabilize(previous, rows) {
  if (!previous?.rows.length || !rows.length) return {rows};
  const active = new Map(rows.map(row=>[row.item.id,row]));
  const carry = previous.rows.map(row=>active.get(row.item.id)).filter(Boolean);
  if (!carry.length || carry.length < previous.rows.length) return {rows};
  const lead = rows[0];
  if (lead.item.id === carry[0].item.id) return {rows:carry};
  if (+lead.score - +carry[0].score < .15) return {rows:carry};
  if (previous.challenger === lead.item.id) return {rows};
  return {rows:carry,challenger:lead.item.id};
}
