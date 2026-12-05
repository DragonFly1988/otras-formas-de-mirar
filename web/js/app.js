import { appBase, namespace, themes, applyTheme } from './shell.js';
import { createContext } from './context.js';
import { createEventLog } from './storage.js';
import { createLocationTracking } from './location-tracking.js';
import { advance, savedWalk, removeStop } from './walk.js';
import { chooseIdentity, keepIdentity, editorialType } from './identity.js';
import { recommend, stabilize, toPoint, timeLabel } from './recommendations.js';
import { createExplore } from './explore-view.js';
import { el, mount, link, press, paragraph, imageAsset, normalize, labeledSummary, icon } from './view.js';
import { moods, applyEditorial, createDeck, cardBody } from './mazo.js';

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
const deck = createDeck(state,save,record);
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
let closeJournalTracking = null;
let identity = null;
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
// Sin el archivo editorial el paseo sigue funcionando con los textos documentados.
const editorial = json('data/cartas.json').catch(()=>null);
const compiled = Promise.all([content, walks, editorial]).then(([content, walking, edits])=>{
  if (!content) return null;
  const {data}=content;
  const collections = ['places','events','objects','games','game_content','prompts','stories','relations','assets','sources','botanical'];
  if (!collections.every(key=>Array.isArray(data[key]))) return null;
  applyEditorial(data,edits);
  const routes = (walking?.routes ?? []).map(item=>({...item,type:'route'}));
  const items = [...data.places,...data.events,...data.objects,...data.prompts,...data.games,...data.game_content,...data.stories,...routes];
  const byId = new Map([...items,...data.cards].map(item=>[item.id,item]));
  for (const item of data.places) for (const alias of item.alias_ids ?? item.aliases ?? []) {
    if (typeof alias==='string') byId.set(alias,item);
  }
  const garden = byId.get(gardenId);
  // Un recorrido generado vuelve a estar disponible para las propuestas después de recargar.
  const kept = savedWalk(state, state.destination ?? gardenId);
  if (kept && !state.activeRoute) {
    const route = kept.route;
    state.activeRoute = {id:route.id,destinationId:kept.destinationId,originId:route.origin_id,geometry:route.geometry,
      distanceM:route.distance_m,durationS:route.duration_seconds,stops:route.stop_ids,detours:{}};
    advance(state);
  }
  function savedPlan(routeGroup) {
    const selected=routeGroup?.find(item=>item.id===state.walkingRoute) ?? routeGroup?.find(item=>!item.stop_ids?.length);
    if (!selected) return null;
    const detours=Object.fromEntries(routeGroup.flatMap(item=>(item.stop_ids ?? []).flatMap(id=>
      item.relative_to_direct ? [[id,{distanceM:item.relative_to_direct.distance_m,durationS:item.relative_to_direct.duration_seconds,
        basis:'direct',provider:'Valhalla',originTitle:'Plaza Primero de Mayo',origin:toPoint(routeGroup.find(route=>!route.stop_ids.length)?.geometry.coordinates[0])}]] : [])));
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
    if (item?.type==='card') return '#juegos/mazo/'+key;
    if (item?.type==='prompt') return '#miradas/'+key;
    return '#explorar/ficha/'+key;
  }
  function open(id) { browse(href(id).slice(1)); }
  function setDestination(id) {
    if ((state.destination ?? gardenId)!==id) {
      delete state.activeRoute;
      delete state.walkingRoute;
      delete state.walk;
      delete state.progress;
      delete state.destinationExtra;
    }
    removeStop(state,id);
    state.destination=id;
    save();
    record('cambiar-destino',id);
    browse('mapa');
  }
  // Mirar dónde queda no cambia el destino elegido.
  const showOnMap=id=>{state.mapFocus=id;browse('mapa');};
  const ui=createExplore({data,items,byId,href,state,save,record,notify,getContext:context,setDestination,showOnMap,pick});
  return {data,walking,items,byId,href,open,garden,context,pick,ui,setDestination};
});

const tracking=createLocationTracking({state,notify,onChange:()=>{advance(state);save();queueMicrotask(()=>refreshCards?.(true));}});

function themeFor(section,id,context,{app,rows=[],item,background=false}={}) {
  const garden=toPoint(app?.walking?.access?.coordinates ?? app?.garden?.coordinates);
  const recent=context.interactions.consulted.slice(-4).map(id=>app?.byId.get(id)).filter(Boolean);
  const next=chooseIdentity({section,id,context,garden,selection:themeSetting,intent:context.intent,
    item,recommendations:rows.map(row=>row.item),recent});
  identity=keepIdentity(identity,next,background);
  applyTheme(identity.current.theme);
  document.documentElement.dataset.edition=identity.current.edition;
}

const timeDescription = context => {
  const {date,hour,minute}=context.local;
  const day = new Intl.DateTimeFormat('es-AR',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'})
    .format(new Date(date+'T12:00:00Z'));
  return `${day} · ${timeLabel(hour*60+minute)}`;
};

function showHome(app) {
  const cityImage=app.data.assets.find(asset=>asset.id.includes('pasaje-carlos-gardel'));
  const moment=el('p',{class:'home-moment'});
  const locationName=el('strong',{},'');
  const localTime=el('p',{class:'eyebrow date-line'},timeDescription(app.context()));
  const illustration=el('div',{class:'editorial-art','aria-hidden':'true'});
  const agendaAction=link('¿Qué hacemos hoy?','#explorar/agenda','home-action');
  const recommendationRegion=el('section',{class:'section',id:'suggestions','aria-labelledby':'suggestion-title'});
  const primaryActions=[
    ['¿Qué hay cerca?','cerca'],['De camino','camino'],['Sorprendeme','sorpresa'],
  ];
  const switches=primaryActions.map(([text,mode])=>press(text,()=>{
    homeMode=homeMode===mode && mode!=='sorpresa'?'explorar':mode;
    crypto.getRandomValues(seed);
    tracks.delete(homeMode);
    refreshCards(false);
    if (recommendationRegion.getBoundingClientRect().top>innerHeight-140) recommendationRegion.scrollIntoView({block:'start'});
  },mode==='camino'?'chip':'home-action',{'data-mode':mode}));
  const shortcuts=el('nav',{class:'home-shortcuts','aria-label':'Accesos directos'},
    el('a',{class:'chip',href:'#explorar/picada'},icon('picada'),'Picada'),
    el('a',{class:'chip',href:'#explorar/helado'},icon('helado'),'Helado'),
    el('a',{class:'chip',href:'#explorar/libros'},icon('libros'),'Libros'),
    link('Jardín Botánico','#explorar/botanico','chip'));
  const [sessionId,session]=Object.entries(state.gamesProgress ?? {}).at(-1) ?? [];
  const running=session && app.byId.get(sessionId);
  const resume=running && el('a',{class:'home-resume',href:app.href(session.entry ?? sessionId)},
    el('span',{},'Partida en curso'),el('strong',{},`Seguir · ${running.title}`));
  const primary=el('div',{class:'home-actions'},
    link('¿A dónde vamos?','#mapa/destino','home-action primary'),switches[0],agendaAction,switches[2]);
  mount(root,
    el('header',{class:'home-cover'},
      el('div',{},localTime,el('h1',{},'Otras formas de mirar'),moment),illustration),
    el('div',{class:'home-origin'},
      el('div',{},el('span',{},'Punto de partida'),locationName),
      link('Cambiar ubicación','#mapa/ubicacion','inline-action')),
    resume,primary,shortcuts,
    app.data.cards.length>0 && el('section',{class:'mood-access'},el('h2',{},'¿Qué tienen ganas de hacer?'),
      el('nav',{class:'mood-nav','aria-label':'Una carta según las ganas'},
        [...moods,['azar','Que decida el azar']].map(([id,label])=>el('a',{class:'chip',href:'#juegos/mazo/'+id,'data-mood':id},label)))),
    recommendationRegion,
    el('section',{class:'section'},el('h2',{},'Mirar de a dos'),
      el('div',{class:'cards'},
        el('article',{class:'card tap-card'},paragraph('Miradas','eyebrow'),el('h3',{},link('Dentro de cincuenta años','#miradas/prompt.fifty-years','')),paragraph('Tres futuros posibles para el mismo lugar.')))),
    cityImage && labeledSummary('Pasaje Carlos Gardel · fotografía y créditos',imageAsset(cityImage)));

  function draw(background=false) {
    const holdCards=background && recommendationRegion.contains(document.activeElement);
    const context=app.context();
    localTime.textContent=timeDescription(context)+(state.simulated?' · hora simulada':'');
    const modes={explorar:'Ideas para el paseo',cerca:'¿Qué hay cerca?',sorpresa:'Una sorpresa',camino:'Ideas de camino'};
    for (const sw of switches) sw.setAttribute('aria-pressed',String(homeMode===sw.dataset.mode));
    const group = app.pick(homeMode,'',4).filter(row=>row.item.id!==context.location.id).slice(0,3);
    const snapshot = background ? stabilize(tracks.get(homeMode),group) : {rows:group};
    tracks.set(homeMode,snapshot);
    const rows=snapshot.rows;
    const origin=context.location.label || app.byId.get(context.location.id)?.title || 'tu ubicación elegida';
    const agenda=homeMode==='explorar' ? app.pick('agenda','',2) : [];
    themeFor('inicio','',context,{app,rows:rows.concat(agenda),background});
    locationName.textContent=origin;
    const lead=rows[0]?.item;
    const nextEvent=agenda[0]?.item;
    const art=lead && editorialType(lead);
    illustration.dataset.art={book:'book',garden:'leaf',urban:'street',play:'play',photo:'lens',look:'lens',
      event:'time',art:'lens'}[art] ?? (identity.current.edition==='jardin'?'leaf':'street');
    const ways={book:'Una pausa entre libros',garden:'Un rato entre plantas',play:'Un juego para la pausa',
      art:'Un detalle artístico',photo:'Una escena para encuadrar',look:'Una escena para mirar'};
    const scene=ways[art] ?? 'Un detalle de la ciudad';
    moment.textContent=lead ? (lead.type==='event' ? 'Hay algo en la agenda' :
      art==='food' ? 'Una parada para comer o tomar algo' :
      rows[0].horizon==='now' ? scene+' para descubrir ahora' : scene+' para la próxima parada')
      : nextEvent ? 'Queda agenda para hoy' : 'Buenos Aires, a tu ritmo.';
    if (holdCards) return;
    const hints=homeMode==='cerca' ? `Desde ${origin}. Distancias en línea recta.`
      : homeMode==='camino' && context.activeRoute
        ? 'Cerca del tramo que queda. La distancia geométrica al recorrido orienta la búsqueda y el desvío a pie se calcula aparte.' : '';
    const heading=el('h2',{id:'suggestion-title',tabindex:'-1'},modes[homeMode]);
    const asCard=row=>{
      if (!recentShown.has(row.item.id)) {recentShown.add(row.item.id);record('mostrar',row.item.id);}
      const card=app.ui.card(row.item,'h3',row);
      const actions=el('div',{class:'actions'},
        row.corridor && !row.detour && press('Comparar desvío',()=>{
          state.detourCandidateId=row.item.id;
          browse('mapa');
        },'chip'),
        press('Descartar',()=>{
          record('descartar',row.item.id);
          notify('Sugerencia descartada para este paseo.');
          draw(false);
          recommendationRegion.querySelector('h2')?.focus({preventScroll:true});
        },'chip discard',{'aria-label':`Descartar ${row.item.title}`}));
      if (['place','event'].includes(row.item.type) && toPoint(row.item.coordinates)) {
        actions.prepend(press('Ir',()=>app.setDestination(row.item.id),'chip go',{'aria-label':`Ir a ${row.item.title}`}));
      }
      card.append(actions);
      return card;
    };
    const immediate=rows.filter(row=>row.horizon==='now');
    const other=rows.filter(row=>row.horizon!=='now');
    const immediateDeck=immediate.length ? el('div',{class:'cards home-deck'},immediate.map(asCard)) : null;
    const otherDeck=other.length ? el('div',{class:'cards'},other.map(asCard)) : null;
    const alternative=rows.length ? null : el('div',{class:'panel'},paragraph(homeMode==='camino'
      ? (context.activeRoute ? 'Por ahora no hay fichas que encajen junto a este tramo.' : 'Elegí un recorrido en el mapa para mirar lo que hay a su alrededor.')
      : 'Por ahora no hay propuestas que encajen con esta selección.'),
      link(homeMode==='camino'?'Ver recorridos':'Explorar todas las fichas',homeMode==='camino'?'#mapa':'#explorar'));
    const focused=document.activeElement===switches[1];
    recommendationRegion.replaceChildren();
    mount(recommendationRegion,el('div',{class:'section-head'},heading,switches[1]),
      paragraph(hints,'muted mode-intro'),immediateDeck,
      otherDeck && el('h3',{class:'moment-later'},homeMode==='sorpresa'?'Para otro momento o un poco más lejos':'Para más tarde'),
      otherDeck,alternative,
      agenda.length>0 && el('div',{class:'home-agenda'},el('h3',{},'Agenda y oportunidades'),
        el('div',{class:'cards'},agenda.map(row=>app.ui.card(row.item,'h3',row)))));
    if (focused) switches[1].focus({preventScroll:true});
  }
  refreshCards=draw;
  draw();
}

const generators = {
  enfoque:['desde un punto más bajo','a través de un reflejo','sin mirar el centro','siguiendo el borde','desde el lado opuesto'],
  detalle:['un gesto repetido','una forma prestada','una sombra que cambia','una pista de otra época','una textura que parece otra cosa'],
  pregunta:['¿Qué cambiaría en silencio?','¿Quién miraría esto de otro modo?','¿Qué detalle tendría que desaparecer para cambiar la escena?','¿Dónde empieza a parecerte familiar?'],
};

// Lo último que se miró se mantiene al ir y volver.
const looks={combo:'',lens:0,limit:12,open:false};
const savedLooks=()=>Array.isArray(state.savedLooks) ? state.savedLooks.filter(text=>typeof text==='string') : [];

function showMiradas(app,id) {
  if (id==='cincuenta' || id==='prompt.fifty-years') {
    const prompt=app.byId.get('prompt.fifty-years');
    mount(root,link('Volver a Miradas','#miradas','chip'),el('h1',{class:'section'},'Dentro de cincuenta años'),
      el('div',{class:'look-feature consigna', 'data-art':'time'},paragraph('Algo que seguirá existiendo.'),paragraph('Algo que probablemente habrá desaparecido.'),
        paragraph('Algo cuya existencia dependa de cómo se lo mire.')),
      el('div',{class:'actions section'},link('Jugar de a dos','#juegos/gc-101','button primary'),
        app.ui.savedButton(prompt,'favorites','Guardar favorito','Quitar favorito'),
        press('La hicimos',()=>{record('completar',prompt.id);deck.done(prompt.id);notify('Anotada en tu cuaderno.');},'chip')));
    return;
  }
  if (id) { app.ui.details(root,app.byId.get(id),'miradas');return; }
  const cards=app.data.prompts.filter(item=>item.id!=='prompt.fifty-years');
  if (!deck.has('miradas')) {
    const first=app.pick('miradas','',3).map(row=>row.item).find(item=>cards.includes(item));
    if (first) deck.show('miradas',first.id);
  }

  /* Una carta del catálogo */
  const face=el('div',{class:'look-card-body','aria-live':'polite'});
  const keep=el('span',{class:'look-keep'});
  const earlier=press('Anterior',()=>{deck.previous('miradas',cards);showCard();if (earlier.hidden) another.focus();},'button');
  function showCard() {
    const item=deck.current('miradas',cards);
    face.replaceChildren();
    mount(face,el('h3',{},item.title),cardBody(item),link('Ver completa',app.href(item.id),'inline-action'));
    keep.replaceChildren(app.ui.savedButton(item,'favorites','Guardar carta','Carta guardada ✓'));
    earlier.hidden=!deck.hasPrevious('miradas',cards);
  }
  const another=press('Otra carta',()=>{deck.next('miradas',cards);showCard();},'button primary');
  showCard();

  /* Una combinación nueva */
  const result=el('p',{class:'look-prompt','aria-live':'polite'});
  const store=press('',()=>{
    const saved=savedLooks();
    state.savedLooks=saved.includes(looks.combo) ? saved.filter(text=>text!==looks.combo) : [...saved,looks.combo];
    save();
    showCombo();
    notify(savedLooks().includes(looks.combo) ? 'Combinación guardada en tu cuaderno.' : 'Combinación quitada de tu cuaderno.');
  },'chip');
  function showCombo() {
    result.textContent=looks.combo;
    const has=savedLooks().includes(looks.combo);
    store.textContent=has ? 'Combinación guardada ✓' : 'Guardar combinación';
    store.setAttribute('aria-pressed',String(has));
  }
  function combine() {
    const choose=options=>options[Math.floor(Math.random()*options.length)];
    const next=`Mirá ${choose(generators.enfoque)}. Buscá ${choose(generators.detalle)}. ${choose(generators.pregunta)}`;
    if (looks.combo===next) return combine();
    looks.combo=next;
    showCombo();
  }
  if (looks.combo) showCombo(); else combine();

  /* El catálogo queda en segundo plano y se carga de a tandas */
  const groups=['Todas','Fotografía','Observación','Percepción','Arte','Perspectiva','Conversación'];
  const grid=el('div',{class:'cards'});
  const count=el('p',{class:'muted',role:'status'});
  const more=press('Ver más consignas',()=>{looks.limit+=12;showCatalog();grid.children[looks.limit-12]?.querySelector('a')?.focus();});
  const lenses=groups.map((name,index)=>press(name,()=>{looks.lens=index;looks.limit=12;showCatalog();},'chip'));
  let catalog;
  function showCatalog() {
    if (!catalog?.open) return;
    const name=groups[looks.lens];
    const matches=looks.lens===0 ? cards : cards.filter(item=>normalize(item.categories?.join(' ')).includes(normalize(name)));
    lenses.forEach((lens,i)=>lens.setAttribute('aria-pressed',String(looks.lens===i)));
    grid.replaceChildren(...matches.slice(0,looks.limit).map(item=>app.ui.card(item,'h3')));
    count.textContent=`${matches.length} consignas`;
    more.hidden=matches.length<=looks.limit;
  }
  catalog=labeledSummary('Explorar el catálogo',el('div',{class:'filters'},lenses),count,grid,more);
  catalog.open=looks.open;
  showCatalog();
  catalog.addEventListener('toggle',()=>{looks.open=catalog.open;showCatalog();});

  mount(root,el('h1',{},'Miradas'),
    el('section',{class:'look-draw'},el('h2',{class:'eyebrow'},'Una carta para ahora'),face,el('div',{class:'actions'},another,earlier,keep)),
    el('section',{class:'look-feature'},el('div',{class:'editorial-art','data-art':'lens','aria-hidden':'true'}),
      el('div',{class:'look-face'},el('h2',{class:'eyebrow'},'Una combinación nueva'),result,
        el('div',{class:'actions'},press('Otra consigna',combine,'button primary'),store))),
    el('article',{class:'look-related'},
      el('div',{class:'editorial-art','data-art':'time','aria-hidden':'true'}),
      el('div',{},el('h2',{},link('Dentro de cincuenta años','#miradas/prompt.fifty-years','')),
        paragraph('Elegí una escena. Mirala desde tres futuros posibles.'))),
    catalog);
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
  const theme=el('select',{id:'app-theme',onchange:event=>{themeSetting=state.themeMode=event.target.value;save();themeFor(active,'cuaderno',app.context(),{app});}},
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
  const gpsStatus=el('p',{role:'status',class:'muted'});
  const gpsButton=press('Seguir mi ubicación',()=>{
    if (tracking.snapshot().enabled) tracking.stop(); else tracking.start();
  });
  closeJournalTracking=tracking.subscribe(status=>{
    gpsButton.textContent=status.enabled?'Dejar de seguir mi ubicación':'Seguir mi ubicación';
    gpsButton.disabled=!status.available;
    gpsStatus.textContent=status.error || (status.paused?'Seguimiento en pausa.'
      : status.waiting?'Buscando ubicación…':status.enabled?'Seguimiento activo mientras el paseo esté visible.':'Seguimiento desactivado.');
  });
  const combos=el('section',{class:'card'});
  function drawCombos() {
    const list=savedLooks();
    combos.hidden=!list.length;
    combos.replaceChildren(el('h2',{},'Combinaciones guardadas'),el('ul',{class:'saved-looks'},list.map(text=>
      el('li',{},el('span',{},text),press('Quitar',()=>{
        state.savedLooks=savedLooks().filter(other=>other!==text);save();drawCombos();notify('Combinación quitada.');
      },'chip')))));
  }
  drawCombos();
  const played=log.read().filter(event=>event.type==='completar').map(event=>event.itemId).reverse()
    .filter((id,i,all)=>all.indexOf(id)===i && app.byId.has(id)).slice(0,8);
  mount(root,el('h1',{},'Tu cuaderno'),
    el('div',{class:'cards'},el('section',{class:'card'},el('h2',{},'Favoritos'),saved),el('section',{class:'card'},el('h2',{},'Para después'),pending),
      played.length>0 && el('section',{class:'card'},el('h2',{},'Lo que ya hicieron'),app.ui.smallList(played)),combos),
    labeledSummary('Ambientación y tiempo',el('div',{class:'catalog-filters'},
      el('label',{for:theme.id},'Ambientación',theme),el('label',{for:budget.id},'Tiempo disponible para propuestas',budget)),simForm),
    labeledSummary('Ubicación durante el paseo',paragraph('Usá el GPS mientras esta página esté visible. El registro conserva acciones sobre fichas y juegos.'),gpsStatus,gpsButton),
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

// Volver devuelve a la pantalla anterior tal como estaba: misma altura, filtros y fichas cargadas.
history.scrollRestoration='manual';
const trail=[];
const offsets=[];
let position=Number.isInteger(history.state?.paso) ? history.state.paso : 0;
if (!Number.isInteger(history.state?.paso)) history.replaceState({paso:0},'');
trail[position]=location.hash;

function arrive() {
  if (location.hash==='#contenido') return render(true);
  offsets[position]=window.scrollY;
  const known=history.state?.paso;
  let offset=0;
  if (Number.isInteger(known)) {
    position=known;
    offset=offsets[known] ?? 0;
  } else {
    position+=1;
    history.replaceState({paso:position},'');
    trail.length=position;
    offsets.length=position;
  }
  trail[position]=location.hash;
  return render(true,offset);
}

function adaptBack() {
  const anchor=root.querySelector('a[data-back]');
  const previous=trail[position-1];
  if (!anchor || previous===undefined) return;
  const from=previous.split('/')[0];
  const label=from==='#mapa' ? 'Volver al mapa' : ['','#inicio'].includes(from) ? 'Volver al inicio' : null;
  if (label) {
    anchor.textContent=label;
    anchor.setAttribute('href',previous || '#inicio');
  } else if (!previous.startsWith(anchor.getAttribute('href'))) return;
  anchor.addEventListener('click',event=>{event.preventDefault();history.back();});
}

async function render(move=false,offset=0) {
  const route=location.hash.slice(1).split('/').map(decode);
  if (route[0]==='contenido') return;
  const ticket=++renderTicket;
  closeJournalTracking?.();
  closeJournalTracking=null;
  const tab = tabs.find(item=>item.dataset.tab===route[0])?.dataset.tab ?? 'inicio';
  if (active==='mapa') {mapView?.destroy();mapView=null;}
  active=tab;
  document.body.dataset.view=tab;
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
  const [_,id,key,anchor] = route;
  const ctx=app.context();
  themeFor(tab,id,ctx,{app,item:app.byId.get(key ?? id)});
  if (move) {
    document.querySelector('main').focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  if (tab==='inicio') {
    if (id==='cuaderno') showJournal(app); else showHome(app);
  } else if (tab==='explorar') {
    if (id==='botanico') {record('consultar',gardenId);app.ui.botanical(root,key,anchor);}
    else if (id==='ficha') {
      const item=app.byId.get(key);
      if (item){record('consultar',item.id);record('seleccionar',item.id);}
      app.ui.details(root,item);
    } else refreshCards=app.ui.list(root,id ?? '',key);
  } else if (tab==='miradas') {
    if (id) record('consultar',id==='cincuenta'?'prompt.fifty-years':id);
    showMiradas(app,id);
  } else if (tab==='juegos' && id==='mazo') {
    const {renderDeck}=await import('./mazo-view.js');
    if (ticket!==renderTicket) return;
    renderDeck(root,key ?? 'azar',{...app,state,save,record,notify,deck,navigate:browse});
  } else if (tab==='juegos') {
    const {createGamesView}=await import('./games-view.js');
    if (ticket!==renderTicket) return;
    if (!games) games=createGamesView({...app,state,save,record,notify,deck,navigate:browse});
    if (app.byId.get(id)?.type==='game_content') record('consultar',id);
    games.render(root,id);
  } else if (tab==='mapa') {
    mount(root,el('h1',{},'Mapa'),paragraph('Preparando el mapa…'));
    try {
      const [{createMapView}]=await Promise.all([import('./map-view.js'),loadLeaflet()]);
      if (ticket!==renderTicket) return;
      mapView=createMapView({...app,state,save,record,notify,tracking,onContextChange:()=>refreshCards?.(true)});
      mapView.render(root,id);
    } catch {
      if (ticket!==renderTicket) return;
      root.append(link('Ver acceso al Jardín Botánico','#explorar/botanico'));
      notify('El mapa no se pudo cargar.');
    }
  }
  trail[position]=location.hash;
  adaptBack();
  if (offset) window.scrollTo(0,offset);
}
addEventListener('hashchange',arrive);
setInterval(async()=>{
  if (document.hidden || !['inicio','explorar'].includes(active)) return;
  const app=await compiled;
  if (!app) return;
  if (refreshCards) refreshCards(true);
},5*60*1000);
render();
