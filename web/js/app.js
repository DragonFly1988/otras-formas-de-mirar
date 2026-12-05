import { appBase, namespace, themes, applyTheme } from './shell.js';
import { createContext } from './context.js';
import { createEventLog } from './storage.js';
import { recommend, stabilize, toPoint, timeLabel } from './recommendations.js';
import { createExplore } from './explore-view.js';
import { el, mount, link, press, paragraph, imageAsset, normalize, labeledSummary } from './view.js';

const root = document.querySelector('#view');
const tabs = [...document.querySelectorAll('[data-tab]')];
const announcement = document.querySelector('#announcement');
const stateKey = namespace + ':paseo:v1';
const themesLabels = ['Naturalista','Explorador','Artístico','Literario','Lúdico','Nocturno'];
const originId = 'place.plaza-primero-de-mayo';
const gardenId = 'place.jardin-botanico';
const today = '2026-12-05';
const memory = new Map();
const store = {
  getItem(key) { try { return localStorage.getItem(key); } catch { return memory.get(key) ?? null; } },
  setItem(key,value) { try { localStorage.setItem(key,value); } catch { memory.set(key,value); } },
  removeItem(key) { try { localStorage.removeItem(key); } catch { memory.delete(key); } },
};
const getState = () => { try { return JSON.parse(store.getItem(stateKey)) ?? {}; } catch { return {}; } };
const state = {favorites:[],pending:[],...getState()};
for (const key of ['favorites','pending']) if (!Array.isArray(state[key])) state[key]=[];
const log = createEventLog(store,namespace);
const now = () => state.simulated ? new Date(`${today}T${state.simulated}:00-03:00`) : new Date();
const dismissalsKey=namespace+':dismissed';
function loadDismissals() {
  try {
    const saved=JSON.parse(sessionStorage.getItem(dismissalsKey));
    return Array.isArray(saved)?saved.filter(id=>typeof id==='string'):[];
  } catch { return []; }
}
const sessionDismissed = new Set(loadDismissals());
function saveDismissals() {
  try { sessionStorage.setItem(dismissalsKey,JSON.stringify([...sessionDismissed])); } catch {}
}
const tracks = new Map();
const recentShown = new Set();
let themeSetting = state.themeMode ?? 'auto';
let active = 'inicio';
let seed = new Uint32Array(1);
crypto.getRandomValues(seed);
let homeMode = 'explorar';
let refreshCards = null;
let mapView;
let games;
let renderTicket = 0;

function notify(message) {
  announcement.textContent = message;
}

function record(type,id) {
  if (type==='descartar') {sessionDismissed.add(id);saveDismissals();}
  try { log.record(type,id); } catch { notify('El registro de esta acción no se pudo guardar.'); }
}

function save() {
  const {activeRoute,detourCandidateId,...serial} = state;
  if (serial.location && !['public'].includes(serial.location.kind)) delete serial.location;
  store.setItem(stateKey,JSON.stringify(serial));
}

function browse(hash) {
  const target = '#' + hash;
  if (location.hash===target) render(false);
  else location.hash=target;
}

function decode(value='') {
  try { return decodeURIComponent(value); } catch { return ''; }
}

async function json(file) {
  const response = await fetch(new URL(file,appBase),{credentials:'omit',signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

const content = json('data/experiencias.json').then(data=>({data})).catch(()=>null);
const walks = json('data/walking.json').catch(()=>null);
const compiled = Promise.all([content, walks]).then(([content, walking])=>{
  if (!content) return null;
  const {data}=content;
  const collections = ['places','events','objects','games','game_content','prompts','stories','relations','assets','sources','botanical'];
  if (!collections.every(key=>Array.isArray(data[key]))) return null;
  const routes = (walking?.routes ?? []).map(item=>({...item,type:'route'}));
  const items = [...data.places,...data.events,...data.objects,...data.prompts,...data.games,...data.game_content,...data.stories,...routes];
  const byId = new Map(items.map(item=>[item.id,item]));
  for (const item of data.places) for (const alias of item.alias_ids ?? item.aliases ?? []) {
    if (typeof alias==='string') byId.set(alias,item);
  }
  const garden = byId.get(gardenId);
  function savedPlan(routeGroup) {
    const selected=routeGroup?.find(item=>item.id===state.walkingRoute) ?? routeGroup?.find(item=>!item.stop_ids?.length);
    if (!selected) return null;
    const detours=Object.fromEntries(routeGroup.flatMap(item=>(item.stop_ids ?? []).flatMap(id=>
      item.relative_to_direct ? [[id,{distanceM:item.relative_to_direct.distance_m,durationS:item.relative_to_direct.duration_seconds,
        basis:'direct',provider:'Valhalla',originTitle:'Plaza Primero de Mayo'}]] : [])));
    return {id:selected.id,destinationId:selected.destination_id,originId:selected.origin_id,
      geometry:selected.geometry.coordinates.map(toPoint).filter(Boolean),distanceM:selected.distance_m,
      durationS:selected.duration_seconds,stops:selected.stop_ids,detours};
  }
  const anchor = toPoint(byId.get(originId)?.coordinates) ?? {lat:-34.6115121,lng:-58.3981153};
  function context() {
    const cutoff = Date.now() - 24*60*60*1000;
    const history = log.read().filter(event=>event.type !== 'descartar' && Date.parse(event.at)>=cutoff);
    for (const id of sessionDismissed) history.push({type:'descartar',itemId:id});
    const location = state.location ?? {...anchor,id:originId,kind:'public'};
    const route = location.id===originId ? routes.filter(route=>route.destination_id===(state.destination ?? gardenId)) : null;
    const activeRoute=state.activeRoute ?? savedPlan(route);
    return createContext({now:now(),location,destination:state.destination ?? gardenId,route,activeRoute,history,intent:homeMode,
      availabilityMinutes:state.availableMinutes || null,preferences:{topic:state.topic ?? ''}});
  }
  const pick = (mode, topic='', limit=3) => recommend(items,context(),mode,{limit,topic,seed:Number(seed[0])});
  function href(id) {
    const item=byId.get(id);
    const key=encodeURIComponent(item?.id ?? id);
    if (item?.type==='game' || item?.type==='game_content') return '#juegos/'+key;
    if (item?.type==='prompt') return '#miradas/'+key;
    return '#explorar/ficha/'+key;
  }
  function open(id) { browse(href(id).slice(1)); }
  function setDestination(id) {
    if ((state.destination ?? gardenId)!==id) {
      delete state.activeRoute;
      delete state.walkingRoute;
    }
    state.destination=id;
    save();
    record('cambiar-destino',id);
    browse('mapa');
  }
  const ui=createExplore({data,items,byId,href,state,save,record,notify,getContext:context,setDestination,pick});
  return {data,walking,items,byId,href,open,garden,context,pick,ui,setDestination};
});

function themeFor(section,id,ctx) {
  const night=ctx.local.hour<7 || ctx.local.hour>=20;
  const selected=themeSetting!=='auto' ? themeSetting
    : section==='juegos' ? 'ludico'
    : section==='explorar' && ['botanico','esculturas'].includes(id) ? 'naturalista'
    : section==='miradas' || ['arte','esculturas'].includes(id) ? 'artistico'
    : id==='libros' ? 'literario' : night ? 'nocturno' : 'explorador';
  applyTheme(selected);
}

const timeDescription = context => {
  const {date,hour,minute}=context.local;
  const day = new Intl.DateTimeFormat('es-AR',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'})
    .format(new Date(date+'T12:00:00Z'));
  return `${day} · ${timeLabel(hour*60+minute)}`;
};

function showHome(app) {
  const hero = app.data.assets.find(asset=>asset.id.includes('pasaje-carlos-gardel'));
  const game = app.pick('juegos','',1)[0]?.item;
  const localTime = el('p',{class:'eyebrow date-line'},timeDescription(app.context()));
  const recommendationRegion = el('section',{class:'section', id:'suggestions','aria-labelledby':'suggestion-title'});
  const primaryActions = [
    ['¿Qué hay cerca?','cerca'], ['Sorprendeme','sorpresa'], ['De camino','camino'],
  ];
  const switches = primaryActions.map(([text,mode])=>press(text,()=>{
    homeMode=homeMode===mode && mode!=='sorpresa'?'explorar':mode;
    crypto.getRandomValues(seed);
    tracks.delete(homeMode);
    refreshCards(false);
    if (recommendationRegion.getBoundingClientRect().top > innerHeight-140) recommendationRegion.scrollIntoView({block:'start'});
  },'chip',{'data-mode':mode}));
  const links=el('div',{class:'filters quick-links'},
    switches,link('Picada','#explorar/picada','chip'),link('Helado','#explorar/helado','chip'),link('Libros','#explorar/libros','chip'),
    link('Jardín Botánico','#explorar/botanico','chip'));
  mount(root,
    el('div',{class:'hero hero-illustrated'},
      el('div',{class:'hero-copy'},localTime,el('h1',{},'Otras formas de mirar'),
        paragraph('Un paseo por Buenos Aires, a tu ritmo.'),
        el('div',{class:'actions'},link('¿A dónde vamos?','#mapa','button primary'),link('¿Qué hacemos hoy?','#explorar/agenda'))),
      imageAsset(hero,true)),
    links, recommendationRegion,
    el('section',{class:'section'},el('h2',{},'Mirar de a dos'),
      el('div',{class:'cards'},
        el('article',{class:'card'},paragraph('Miradas','eyebrow'),el('h3',{},link('Dentro de cincuenta años','#miradas/prompt.fifty-years','')),paragraph('Tres futuros posibles para el mismo lugar.')),
        el('article',{class:'card'},paragraph('Juegos','eyebrow'),el('h3',{},link(game?.title || 'Un juego para el paseo',game ? app.href(game.id) : '#juegos','')),paragraph('Jueguen cooperativamente o por turnos.')))));

  function draw(background=false) {
    if (background && recommendationRegion.contains(document.activeElement)) return;
    const context=app.context();
    localTime.textContent=timeDescription(context)+(state.simulated?' · hora simulada':'');
    const modes={explorar:'Ideas para el paseo',cerca:'¿Qué hay cerca?',sorpresa:'Una sorpresa',camino:'Ideas de camino'};
    for (const sw of switches) sw.setAttribute('aria-pressed',String(homeMode===sw.dataset.mode));
    const group = app.pick(homeMode,'',3);
    const snapshot = background ? stabilize(tracks.get(homeMode),group) : {rows:group};
    tracks.set(homeMode,snapshot);
    const rows=snapshot.rows;
    const origin=context.location.label || app.byId.get(context.location.id)?.title || 'tu ubicación elegida';
    const future = homeMode==='explorar' ? app.pick('agenda','',2) : [];
    const hints = homeMode==='cerca' ? `Desde ${origin}. Distancias orientativas en línea recta.`
      : homeMode==='camino' ? 'Paradas sobre recorridos peatonales precalculados.' : '';
    const heading=el('h2',{id:'suggestion-title',tabindex:'-1'},modes[homeMode]);
    const desktopCards=rows.map(row=>{
      if (!recentShown.has(row.item.id)) { recentShown.add(row.item.id);record('mostrar',row.item.id); }
      const card=app.ui.card(row.item,'h3',row);
      card.append(press('Descartar',()=>{
        record('descartar',row.item.id);
        notify('Sugerencia descartada para este paseo.');
        draw(false);
        recommendationRegion.querySelector('h2')?.focus({preventScroll:true});
      },'chip discard',{'aria-label':`Descartar ${row.item.title}`}));
      return card;
    });
    recommendationRegion.replaceChildren(heading,...[paragraph(hints,'muted')].filter(Boolean),
      rows.length ? el('div',{class:'cards'},desktopCards) :
        el('div',{class:'panel'},paragraph(homeMode==='camino'?'No hay una alternativa calculada para este origen y destino.':'No hay una propuesta que encaje con la selección actual.'),
          link(homeMode==='camino'?'Ver recorridos':'Explorar todas las fichas',homeMode==='camino'?'#mapa':'#explorar')),
      ...(future.length?[el('h3',{class:'section'},'Agenda y oportunidades'),el('div',{class:'cards'},future.map(row=>app.ui.card(row.item,'h3',row)))]:[]));
  }
  refreshCards=draw;
  draw();
}

const generators = {
  enfoque:['desde un punto más bajo','a través de un reflejo','sin mirar el centro','siguiendo el borde','desde el lado opuesto'],
  detalle:['un gesto repetido','una forma prestada','una sombra que cambia','una pista de otra época','una textura que parece otra cosa'],
  pregunta:['¿Qué cambiaría en silencio?','¿Quién miraría esto de otro modo?','¿Qué detalle tendría que desaparecer para cambiar la escena?','¿Dónde empieza a parecerte familiar?'],
};

function showMiradas(app,id) {
  if (id==='cincuenta' || id==='prompt.fifty-years') {
    const prompt=app.byId.get('prompt.fifty-years');
    mount(root,link('Volver a Miradas','#miradas','chip'),el('h1',{class:'section'},'Dentro de cincuenta años'),
      el('div',{class:'panel consigna'},paragraph('Algo que seguirá existiendo.'),paragraph('Algo que probablemente habrá desaparecido.'),
        paragraph('Algo cuya existencia dependa de cómo se lo mire.')),
      el('div',{class:'actions section'},link('Jugar de a dos','#juegos/gc-101','button primary'),
        app.ui.savedButton(prompt,'favorites','Guardar favorito','Quitar favorito'),
        press('Marcar como hecha',()=>{record('completar',prompt.id);notify('Consigna completada.');})));
    return;
  }
  if (id) { app.ui.details(root,app.byId.get(id),'miradas');return; }
  const result=el('p',{class:'consigna','aria-live':'polite'},'Combiná un punto de vista, un detalle y una pregunta.');
  const draw=()=> {
    const chosen=arrays=>arrays[Math.floor(Math.random()*arrays.length)];
    const next=`Mirá ${chosen(generators.enfoque)}. Buscá ${chosen(generators.detalle)}. ${chosen(generators.pregunta)}`;
    if (result.textContent===next) return draw();
    result.textContent=next;
  };
  const groups=['Todas','Fotografía','Observación','Percepción','Arte','Perspectiva'];
  const top=app.pick('miradas','',3).map(row=>row.item);
  const entries=[...top,...app.data.prompts.filter(item=>!top.includes(item))];
  const grid=el('div',{class:'cards'});
  const lenses=groups.map((name,index)=>press(name,()=>{
    const matches=index===0 ? entries : entries.filter(item=>normalize(item.categories?.join(' ')).includes(normalize(name)));
    lenses.forEach((lens,i)=>lens.setAttribute('aria-pressed',String(index===i)));
    grid.replaceChildren(...matches.filter(item=>item.id!=='prompt.fifty-years').map(item=>app.ui.card(item,'h3')));
  },'chip',{'aria-pressed':String(index===0)}));
  mount(root,el('h1',{},'Miradas'),
    el('article',{class:'hero'},el('h2',{},link('Dentro de cincuenta años','#miradas/prompt.fifty-years','')),
      paragraph('Elegí una escena. Mirala desde tres futuros posibles.')),
    el('section',{class:'section panel'},el('h2',{},'Una consigna al azar'),result,press('Combinar otra mirada',draw,'button primary')),
    el('section',{class:'section'},el('h2',{},'Consignas'),el('div',{class:'filters section'},lenses),grid));
  lenses[0].click();
}

function downloadLog() {
  const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,events:log.read()},null,2)],{type:'application/json'}));
  const a=el('a',{href:url,download:'otras-formas-registro.json'});
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function showJournal(app) {
  const rows=el('div',{class:'journal-rows'});
  function drawRows() {
    const records = log.read().slice().reverse();
    const labels={mostrar:'Mostrada',consultar:'Consulta',seleccionar:'Selección',descartar:'Descarte',completar:'Completada',
      'cambiar-destino':'Destino elegido','iniciar-juego':'Juego iniciado','finalizar-juego':'Juego finalizado',guardar:'Guardada'};
    rows.replaceChildren(records.length?
      el('ol',{},records.map(event=>el('li',{},`${labels[event.type]} · ${app.byId.get(event.itemId)?.title ?? event.itemId} · `,
        el('time',{datetime:event.at},new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',dateStyle:'short',timeStyle:'short'}).format(new Date(event.at))))))
      : paragraph('El registro está vacío.'));
  }
  const confirmation=el('div',{class:'actions',hidden:true});
  const clear=press('Eliminar el registro',()=>{confirmation.hidden=false;confirmation.querySelector('button')?.focus();});
  confirmation.append(press('Confirmar eliminación',()=>{
    log.clear();sessionDismissed.clear();saveDismissals();tracks.clear();recentShown.clear();
    confirmation.hidden=true;drawRows();clear.focus();notify('Registro eliminado de este dispositivo.');
  }),press('Cancelar',()=>{confirmation.hidden=true;clear.focus();}));
  const theme=el('select',{id:'app-theme',onchange:event=>{themeSetting=state.themeMode=event.target.value;save();themeFor(active,'cuaderno',app.context());}},
    el('option',{value:'auto'},'Automática'), themes.map((name,i)=>el('option',{value:name},themesLabels[i])));
  theme.value=themeSetting;
  const simulation=el('input',{id:'simulated-time',type:'time'});
  simulation.value=state.simulated ?? '';
  const budget=el('select',{id:'time-budget',onchange:event=>{state.availableMinutes=Number(event.target.value);save();}},
    [0,15,30,60,120].map(v=>el('option',{value:v},v===0?'Sin límite':`${v} minutos`)));
  budget.value=String(state.availableMinutes ?? 0);
  const simStatus=el('p',{class:'muted',role:'status'},state.simulated?timeDescription(app.context())+' · hora simulada':'Usando la hora de Buenos Aires.');
  const saved = state.favorites.length ? app.ui.smallList(state.favorites) : paragraph('Todavía no hay favoritos.');
  const pending = state.pending.length ? app.ui.smallList(state.pending) : paragraph('Todavía no hay fichas pendientes.');
  const simForm=el('form',{class:'section',onsubmit:event=>{
    event.preventDefault();if(!simulation.value)return;
    state.simulated=simulation.value;tracks.clear();save();simStatus.textContent=timeDescription(app.context())+' · hora simulada';
  }},el('label',{for:simulation.id},'Hora simulada del 5 de diciembre'),simulation,
    el('div',{class:'actions section'},el('button',{type:'submit'},'Aplicar hora'),
      press('Volver a la hora actual',()=>{
        delete state.simulated;simulation.value='';tracks.clear();save();simStatus.textContent='Usando la hora de Buenos Aires.';
      })),simStatus);
  mount(root,el('h1',{},'Tu cuaderno'),
    el('div',{class:'cards'},el('section',{class:'card'},el('h2',{},'Favoritos'),saved),el('section',{class:'card'},el('h2',{},'Para después'),pending)),
    labeledSummary('Ambientación y tiempo',el('div',{class:'catalog-filters'},
      el('label',{for:theme.id},'Ambientación',theme),el('label',{for:budget.id},'Tiempo disponible para propuestas',budget)),simForm),
    el('section',{class:'section'},el('h2',{},'Registro en este dispositivo'),
      paragraph('Se guardan acciones sobre fichas y juegos. Podés consultarlas, exportarlas o eliminarlas.'),
      el('div',{class:'actions'},press('Exportar registro',downloadLog),clear),confirmation,rows));
  drawRows();
}

async function loadLeaflet() {
  if (globalThis.L) return;
  await new Promise((resolve,reject)=>{
    const script = el('script',{src:new URL('vendor/leaflet/leaflet.js',appBase).href,onload:resolve,onerror:reject});
    document.head.append(script);
  });
}

async function render(move=false) {
  const route=location.hash.slice(1).split('/').map(decode);
  if (route[0]==='contenido') return;
  const ticket=++renderTicket;
  const tab = tabs.find(item=>item.dataset.tab===route[0])?.dataset.tab ?? 'inicio';
  if (active==='mapa') {mapView?.destroy();mapView=null;}
  active=tab;
  refreshCards=null;
  for (const element of tabs) {
    if (element.dataset.tab===tab) element.setAttribute('aria-current','page');
    else element.removeAttribute('aria-current');
  }
  const app=await compiled;
  if (ticket!==renderTicket) return;
  root.replaceChildren();
  if (!app) {
    mount(root,el('h1',{},'Otras formas de mirar'),paragraph('El catálogo todavía no está disponible. Conectate para preparar el paseo.'),press('Volver a cargar',()=>location.reload()));
    return;
  }
  const [_,id,key] = route;
  const ctx=app.context();
  themeFor(tab,id,ctx);
  if (move) {
    document.querySelector('main').focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  if (tab==='inicio') {
    if (id==='cuaderno') showJournal(app); else showHome(app);
  } else if (tab==='explorar') {
    if (id==='botanico') {record('consultar',gardenId);app.ui.botanical(root,key);}
    else if (id==='ficha') {
      const item=app.byId.get(key);
      if (item){record('consultar',item.id);record('seleccionar',item.id);}
      app.ui.details(root,item);
    } else app.ui.list(root,id ?? '',key);
  } else if (tab==='miradas') {
    if (id) record('consultar',id==='cincuenta'?'prompt.fifty-years':id);
    showMiradas(app,id);
  } else if (tab==='juegos') {
    const {createGamesView}=await import('./games-view.js');
    if (ticket!==renderTicket) return;
    if (!games) games=createGamesView({...app,state,save,record,notify,navigate:browse});
    games.render(root,id);
  } else if (tab==='mapa') {
    mount(root,el('h1',{},'Mapa'),paragraph('Preparando el mapa…'));
    try {
      const [{createMapView}]=await Promise.all([import('./map-view.js'),loadLeaflet()]);
      if (ticket!==renderTicket) return;
      mapView=createMapView({...app,state,save,record,notify});
      mapView.render(root);
    } catch {
      if (ticket!==renderTicket) return;
      root.append(link('Ver acceso al Jardín Botánico','#explorar/botanico'));
      notify('El mapa no se pudo cargar.');
    }
  }
}
addEventListener('hashchange',()=>render(true));
setInterval(async()=>{
  if (document.hidden || !['inicio','explorar'].includes(active)) return;
  const app=await compiled;
  if (!app) return;
  themeFor(active,decode(location.hash.split('/')[1]),app.context());
  refreshCards?.(true);
},5*60*1000);
render();
