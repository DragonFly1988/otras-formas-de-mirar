import { editorialType } from './identity.js';
import { availability, stabilize, toPoint } from './recommendations.js';
import { distance } from './geometry.js';
import { distanceLabel, usefulSummary } from './places.js';
import { el, mount, link, press, paragraph, normalize, itemText, readText, outside, imageAsset, labeledSummary, formats } from './view.js';
import { cardFor, cardBody, facts } from './mazo.js';

export const categories = [
  ['agenda','Agenda cultural', item=>item.type==='event'],
  ['inadvertida','Buenos Aires inadvertida', item=>item.type==='place' && /curiosidad|microdetalle|observacion|pasaje|patrimonio|historia/.test(tags(item))],
  ['arte','Arte', item=>item.type==='object' || /arte|escultura|museo|mural/.test(tags(item))],
  ['arquitectura','Arquitectura', item=>/arquitectura|patrimonio|urbanismo/.test(tags(item))],
  ['libros','Librerías', item=>/librer|libros usados/.test(tags(item)) || /feria de libros/i.test(item.title)],
  ['gastronomia','Gastronomía', item=>/gastronom|queso|almacen|picada|fiambre/.test(tags(item))],
  ['picada','Picada y fiambrerías', item=>/picada|queso|fiambre|charcuter|deli/.test(tags(item))],
  ['helado','Heladerías', item=>/helad/.test(tags(item))],
  ['ludicos','Espacios lúdicos', item=>item.type==='place' && /jueg|ludic|juguet/.test(tags(item))],
  ['cine','Cine', item=>item.type==='event' && /cine|film|taymor|lugones|maslloren|pelicula/.test(normalize(itemText(item))) || item.type==='place' && /cine/.test(tags(item))],
  ['astronomia','Astronomía', item=>item.type==='event' && /astrono|planetario|observacion del cielo/.test(normalize(itemText(item)))],
  ['mesa','Juegos de mesa y rol', item=>item.type==='event' && /mesa|juego de rol|one-shot/.test(normalize(itemText(item)))],
  ['esculturas','Esculturas del Botánico', item=>item.type==='object'],
  ['historias','Historias',item=>item.type==='story'],
  ['recorridos','Recorridos',item=>item.type==='route'],
];
const tags = item=>normalize(item.categories?.join(' '));
// En comercios se compara: una fila por local, con lo que cambia entre uno y otro.
const shopCategories = new Set(['helado','libros','gastronomia','picada']);
const shortHours = label => label.replace(/ · (disponibilidad por confirmar|confirmá el acceso)$/,'')
  .replace('Horario declarado a la asociación sectorial','Horario sectorial')
  .replace(/^Disponibilidad por confirmar$/,'Horario por confirmar');
const profileFor = {agenda:'agenda',picada:'comprar',helado:'comprar',libros:'comprar',gastronomia:'comprar'};
const certainty = { CONFIRMED:'Datos confirmados en la fuente', PARTIAL:'Verificación parcial', UNKNOWN:'Datos por verificar',
  CONTRADICTED:'Las fuentes difieren', PROPOSED:'Propuesta editorial', CONFIRMED_AS_OF_REQUEST:'Calculado por el proveedor' };

// El número de orden del catálogo no le dice nada a quien está frente a la obra.
const cleanSummary = item => /^Obra del catálogo de arte/.test(item.summary ?? '') ? item.observation_question : item.summary;

const note = (...lines) => lines.some(Boolean) ? el('div',{class:'card-note'},lines) : null;

export function createExplore({data, items, byId, href, state, save, record, notify, getContext, setDestination, showOnMap, pick}) {
  const assetMap = new Map(data.assets.map(item=>[item.id,item]));
  const sourceMap = new Map(data.sources.map(item=>[item.id,item]));
  const guideMap = new Map(data.botanical.map(item=>[item.id,item]));
  const garden = byId.get('place.jardin-botanico');
  const searches = new Map();
  const tokenize=value=>normalize(value).match(/[\p{L}\p{N}]+/gu) ?? [];
  const queryIndex=new Map(items.map(item=>[item.id,{words:tokenize(itemText(item)),title:tokenize(item.title)}]));
  const sources = item=>[...new Map((item.source_ids ?? []).map(id=>[id,sourceMap.get(id)]).filter(([,src])=>src)).values()];
  const assets = item => [...new Set([...(item.asset_ids ?? []), ...data.assets.filter(asset=>asset.related_ids?.includes(item.id)).map(asset=>asset.id)])]
    .map(id=>assetMap.get(id)).filter(Boolean);

  function smallList(ids) {
    const records = [...new Set(ids.map(id=>byId.get(id)))].filter(Boolean);
    return records.length ? el('ul',{class:'related'}, records.map(item=>el('li',{},link(item.title,href(item.id),'')))) : null;
  }

  function sourceList(item) {
    const notes = sources(item);
    const external = [...new Set([...(item.source_urls ?? []),...(item.evidence ?? []).map(entry=>entry.url)])]
      .filter(url=>url && !notes.some(entry=>entry.url===url));
    if (!notes.length && !external.length) return null;
    return el('ul',{class:'related'},
      notes.map(entry=>el('li',{},outside(entry.title,entry.url,'') ?? entry.title)),
      external.map(url=>{const a=outside('Fuente directa',url,''); return a && el('li',{},a);}));
  }

  function card(item, level = 'h3', row = null) {
    const kind=editorialType(item);
    const eventLine=[item.date,item.start_times?.join(' y ') || item.start_time].filter(Boolean).join(' · ');
    const group=item.type==='event' ? item.venue || 'Agenda' : item.neighborhood || formats[item.type] || 'Paseo';
    const distanceLine=row?.corridor ? `${row.offsetM} m del trazado` : row?.range != null
      ? `${(row.range/1000).toLocaleString('es-AR',{maximumFractionDigits:1})} km en línea recta` : null;
    const horizon={later:'Más tarde',far:'Para otro tramo',plan:'A planificar'}[row?.horizon];
    const duration=row?.observationMinutes && (item.type==='place' || item.type==='object') && row.observationMinutes<=3
      ? (row.observationMinutes<1 ? `${Math.round(row.observationMinutes*60)} segundos para mirar` : `${row.observationMinutes} min para mirar`) : null;
    const signed=value=>new Intl.NumberFormat('es-AR',{signDisplay:'exceptZero',maximumFractionDigits:0}).format(value);
    const measured=row?.detour;
    const extra=measured?.distanceM!=null
      ? `${signed(measured.distanceM)} m · ${signed(measured.durationS/60)} min frente a la directa${measured.originTitle ? ` desde ${measured.originTitle}`:''} (${measured.provider ?? 'red peatonal'})` : null;
    const secondary=kind==='event'?item.date:item.type==='place'?item.address:'';
    return el('article',{class:'card listing-card','data-editorial':kind},
      kind==='event' && el('div',{class:'card-clock'},item.start_times?.join(' / ') || item.start_time || 'Agenda'),
      paragraph([horizon,group].filter(Boolean).join(' · '),'eyebrow'),
      el(level,{},link(item.title,href(item.id),'')),
      paragraph(kind==='event'?secondary || eventLine:secondary,'muted card-meta'),
      paragraph(usefulSummary({summary:cleanSummary(item) ?? item.description ?? item.text}).slice(0,170)),
      row ? note(row.label!=='A tu ritmo' && paragraph(row.label),paragraph(distanceLine,'muted'),
        paragraph(duration,'muted'),row.corridor && paragraph(item.quick_observation?.prompt),paragraph(extra,'muted'),
        row.travel!=null && paragraph(`${row.travel} min de caminata estimada${row.corridor ? ' por el trazado' : row.selectedRoute ? ' por el recorrido elegido' : row.route ? ' por ruta calculada' : ' (orientativa)'}`,'muted'))
        : item.visit_availability==='UNKNOWN' && paragraph('Apertura por confirmar','muted'));
  }

  function shopRow(item, range, status) {
    const spot=toPoint(item.coordinates);
    const address=readText(item.address);
    const title=el('h3',{id:'shop-'+item.id},link(item.title,href(item.id),''));
    const directions=!spot && address && outside('Cómo llegar ↗',
      `https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${encodeURIComponent(address+', Buenos Aires')}`,'chip go');
    const save=savedButton(item,'favorites','Guardar','Guardado ✓');
    const go=spot ? press('Cómo llegar',()=>setDestination(item.id),'chip go') : directions;
    for (const node of [go,save]) node && node.setAttribute('aria-describedby',title.id);
    return el('li',{class:'shop-row','data-state':status.state},
      title,
      paragraph([address,item.neighborhood && !address.includes(item.neighborhood) && item.neighborhood].filter(Boolean).join(' · ') || 'Dirección por confirmar','shop-address'),
      paragraph([range!=null && `${distanceLabel(range)} en línea recta`,shortHours(status.label)].filter(Boolean).join(' · '),'shop-facts'),
      paragraph(usefulSummary({summary:item.summary}),'shop-note'),
      el('div',{class:'actions'},go,save));
  }

  function savedButton(item, field, addText, removeText) {
    const has = ()=>state[field].includes(item.id);
    const button = press(has()?removeText:addText,()=>{
      const exists = has();
      state[field] = exists ? state[field].filter(id=>id!==item.id) : [...state[field],item.id];
      if (!exists) record('guardar',item.id);
      save();
      button.textContent = has()?removeText:addText;
      button.setAttribute('aria-pressed',String(has()));
      notify(has() ? 'Guardado en este dispositivo.' : 'Quitado de tu cuaderno.');
    },'chip',{'aria-pressed':String(has())});
    return button;
  }

  function actions(item, offerDestination=true) {
    const address = readText(item.address);
    const canMap = ['place','event'].includes(item.type) && (address || Array.isArray(item.coordinates));
    const search = address ? `${address}, Buenos Aires` : Array.isArray(item.coordinates) ? item.coordinates.slice().reverse().join(',') : '';
    const maps = search && outside('Abrir en Google Maps',`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(search)}`);
    return el('div',{class:'actions section'},
      canMap && offerDestination && press('Elegir como destino',()=>setDestination(item.id),'button primary'),
      canMap && offerDestination && toPoint(item.coordinates) && showOnMap && press('Ver en el mapa',()=>showOnMap(item.id),'button'),
      canMap && maps,
      savedButton(item,'favorites','Guardar favorito','Quitar favorito'),
      item.type!=='prompt' && savedButton(item,'pending','Leer después','Quitar pendiente'),
      item.type==='prompt' && press('La hicimos',()=>{record('completar',item.id);notify('Anotada en tu cuaderno.');},'chip'));
  }

  function details(root, item, parent='explorar') {
    if (!item) { mount(root,el('h1',{},'Ficha no disponible'),link('Volver a Explorar','#explorar')); return; }
    const role = item.type ?? (item.location_place_id ? 'object' : '');
    const photo = assets(item);
    const source = sourceList(item);
    const nearby = data.relations.filter(rel=>rel.from_id===item.id || rel.to_id===item.id)
      .map(rel=>rel.from_id===item.id?rel.to_id:rel.from_id);
    const related = smallList([...(item.related_ids ?? []),...nearby,
      ...(role==='object' ? ['place.jardin-botanico'] : [])].filter(id=>id!==item.id));
    const idea = role!=='prompt' && cardFor(data,{...item,type:role});
    const status = availability({...item,type:role},getContext());
    const summary = [role==='object' ? null : item.summary,item.description,item.history,item.text,item.note,item.catalog_note].filter(Boolean);
    const back=link(parent==='miradas'?'Volver a Miradas':role==='object'?'Volver al Botánico':'Volver a Explorar',
      parent==='miradas'?'#miradas':role==='object'?'#explorar/botanico':'#explorar','chip');
    back.dataset.back='';
    mount(root,
      back,
      el('div',{class:'detail-lead','data-editorial':editorialType(item)},paragraph(formats[role],'eyebrow'),el('h1',{},item.title),
        paragraph([item.venue,item.address,!String(item.address ?? '').includes(item.neighborhood) && item.neighborhood].filter(Boolean).join(' · '),'muted')),
      item.is_fiction && paragraph(item.fiction_label || 'Ficción para jugar','notice'),
      // La decisión (ir, guardar) queda arriba: no hace falta leer toda la ficha para elegir.
      ['place','event'].includes(role) && paragraph(status.label,'notice'),
      role!=='prompt' && actions(item.address ? {...item,type:role} : item),
      el('div',{class:role==='prompt'?'panel consigna':'detail-body'},[...new Set(summary)].map(s=>String(s).split('\n').filter(Boolean).map(line=>paragraph(line))),
        role==='prompt' && paragraph(facts(item),'card-facts')),
      role==='prompt' && actions(item),
      role==='route' && paragraph(`${(item.distance_m/1000).toLocaleString('es-AR',{maximumFractionDigits:2})} km · ${Math.round(item.duration_seconds/60)} min de caminata estimada`),
      role==='route' && link('Comparar en el mapa','#mapa'),
      photo.length>0 && el('div',{class:'photos'},photo.map(asset=>imageAsset(asset))),
      item.date && paragraph(`${item.date}${item.start_time ? ` · ${item.start_times?.join(' y ') ?? item.start_time}`:''}${item.end_time ? ` a ${item.end_time}`:''}`,'notice'),
      paragraph(item.hours_note),
      readText(item.price) && paragraph(`Precio · ${readText(item.price)}`),
      paragraph(readText(item.reservation)),
      paragraph(readText(item.access)),
      paragraph(item.creator && `Autoría · ${Array.isArray(item.creator)?item.creator.join(', '):item.creator}`),
      (item.observation_question || item.quick_observation) && el('aside',{class:'art-notes'},el('h2',{},item.quick_observation?'Treinta segundos para mirar':'Para mirar'),paragraph(item.quick_observation?.prompt ?? item.observation_question)),
      paragraph(/^En el catálogo del Botánico/.test(item.location_note ?? '')
        ? 'Ubicación individual dentro del jardín sin verificar. Tampoco si hoy está exhibida.' : item.location_note),paragraph(item.fiction_label),paragraph(item.material && `Material · ${item.material}`),
      role==='object' && !item.location_note && paragraph('Ubicación individual dentro del jardín sin verificar.','muted'),
      role==='place' && item.coordinates == null && !normalize(item.title).includes('botanico') && paragraph('Disponible por dirección o barrio. Punto en el mapa sin verificar.','muted'),
      idea && el('section',{class:'section carta ficha-idea','data-mood':idea.card.moods?.[0] ?? 'azar'},
        el('p',{class:'eyebrow'},'Para hacer acá'),el('h2',{},idea.card.title),cardBody(idea.card),
        el('div',{class:'actions'},link('Abrir la carta','#juegos/mazo/'+idea.card.id,'button'),
          link('Otras para este lugar','#juegos/mazo/'+idea.context,'inline-action'))),
      related && el('section',{class:'section'},el('h2',{},'Seguir mirando'),related),
      role!=='prompt' && (source || item.status || item.coordinate_provenance || item.missing_information?.length) &&
        labeledSummary('Fuentes y datos por verificar',source,paragraph(certainty[item.status]),
          paragraph(item.last_verified && `Consulta de la documentación · ${item.last_verified}`),
          paragraph(readText(item.coordinate_provenance?.precision_class),'muted'),
          item.missing_information?.length>0 && el('ul',{},item.missing_information.map(note=>el('li',{},note)))));
  }

  function botanical(root, key, anchor) {
    const perspective = guideMap.get(key);
    if (perspective) {
      const back=link('Volver al Botánico','#explorar/botanico','chip');
      back.dataset.back='';
      mount(root,back,el('h1',{class:'section'},perspective.title),
        paragraph(perspective.summary), (perspective.asset_ids ?? []).map(id=>imageAsset(assetMap.get(id))).filter(Boolean),
        ...(perspective.sections ?? []).map((section,index)=>el('section',{class:'panel section',
          id:key==='botanical.construido' && index===1?'garden-plans':null},
          el('h2',{tabindex:'-1'},section.title),
          key==='botanical.construido' && index===1 && el('div',{class:'garden-diagrams','aria-label':'Esquemas editoriales de las dos geometrías'},
            el('figure',{'data-diagram':'regular'},el('div',{'aria-hidden':'true'}),el('figcaption',{},'Jardín francés · ejes rectos')),
            el('figure',{'data-diagram':'curved'},el('div',{'aria-hidden':'true'}),el('figcaption',{},'Jardín paisajista · caminos curvos'))),
          Array.isArray(section.text)?section.text.map(line=>paragraph(line)):paragraph(section.text),
          section.asset_ids?.map(id=>imageAsset(assetMap.get(id))).filter(Boolean),
          smallList(section.related_ids ?? []))),
        smallList(perspective.related_ids ?? []),sourceList(perspective));
      if (anchor==='planos') root.querySelector('#garden-plans h2')?.focus();
      return;
    }
    const perspectives=[
      ['street','Construido'],['book','Artístico'],['leaf','Vivo'],['lens','Invisible'],['play','Como juego'],
    ];
    const gardenLinks=[
      ['Ver las esculturas','#explorar/esculturas'],
      ['Historia','#explorar/botanico/botanical.construido'],
      ['Planos','#explorar/botanico/botanical.construido/planos'],
      ['Juegos','#explorar/botanico/botanical.juego'],
      ['Consignas','#explorar/botanico/botanical.invisible'],
    ];
    mount(root,
      el('header',{class:'garden-header'},link('Explorar','#explorar','inline-action'),
        el('h1',{},'Jardín Botánico'),paragraph('Cinco perspectivas · Av. Santa Fe 3951')),
      el('div',{class:'garden-atlas'},data.botanical.map((item,index)=>{
        const [art,label]=perspectives[index];
        return el('a',{class:'garden-lens','data-lens':art,
          href:`#explorar/botanico/${encodeURIComponent(item.id)}`},
          el('span',{class:'editorial-art','data-art':art,'aria-hidden':'true'}),
          el('strong',{},label),paragraph(item.summary));
      })),
      el('nav',{class:'garden-index','aria-label':'Índice del Botánico'},gardenLinks.map(([label,url])=>link(label,url,'chip'))),
      garden && press('Elegir como destino',()=>setDestination(garden.id),'button garden-destination'),
      labeledSummary('Horarios, acceso y fuentes',
        garden && paragraph(availability(garden,getContext()).label,'notice'),
        paragraph(garden?.hours_note),paragraph(garden?.access),garden && actions(garden,false),
        link('Ver ficha y fuentes','#explorar/ficha/place.jardin-botanico'),
        imageAsset(data.assets.find(asset=>asset.id.includes('arcibel')))));

  }

  function list(root, categoryId, queryValue) {
    const saved = searches.get(categoryId) ?? {query:'', neighborhood:'', limit:18};
    if (queryValue) saved.query=queryValue;
    searches.set(categoryId,saved);
    const category = categories.find(([id])=>id===categoryId);
    const match = category?.[2] ?? (()=>true);
    const heading = category?.[1] ?? 'Explorar';
    const dateSort = (a,b)=>(a.date || '').localeCompare(b.date || '') || (a.start_time || '').localeCompare(b.start_time || '');
    const pool=items.filter(match);
    if (categoryId==='agenda') pool.sort(dateSort);
    const neighborhoods = [...new Set(pool.map(item=>item.neighborhood).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'));
    const input = el('input',{id:'catalog-search',type:'search',autocomplete:'off', placeholder:'Lugar, obra, juego o dirección…'});
    input.value = saved.query;
    const barrio = el('select',{id:'catalog-barrio'},el('option',{value:''},'Todos los barrios'),neighborhoods.map(name=>el('option',{value:name},name)));
    barrio.value = saved.neighborhood;
    const shops = shopCategories.has(categoryId);
    const results = el('div',{class:shops?'shop-list':'cards'});
    const ag = el('p',{class:'muted',role:'status'});
    const more = press('Ver más fichas',()=>{saved.limit+=18;update(true);});
    const advanced = labeledSummary('Filtros y todos los catálogos',
      neighborhoods.length>0 && el('label',{class:'catalog-neighborhood'},'Barrio',barrio),
      el('nav',{class:'filters catalog-index','aria-label':'Catálogos'},
        link('Todo','#explorar','chip'),
        categories.map(([id,label])=>link(label,`#explorar/${id}`,'chip'))));
    const savedChoices=[
      ['agenda','Agenda cultural','time'],['inadvertida','Buenos Aires inadvertida','street'],
      ['botanico','Jardín Botánico','leaf'],['arte','Arte','lens'],
      ['libros','Librerías','book'],['ludicos','Espacios lúdicos','play'],
    ];
    const atlas=el('nav',{class:'explore-atlas','aria-label':'Principales categorías'},
      savedChoices.map(([id,label,art])=>el('a',{class:'atlas-entry',href:`#explorar/${id}`},
        el('span',{class:'editorial-art','data-art':art,'aria-hidden':'true'}),el('strong',{},label))));
    const recType=profileFor[categoryId];
    const topic={helado:'helad',libros:'librer',picada:'picada',gastronomia:'gastronom'}[categoryId] ?? '';
    const featuredGrid=el('div',{class:'cards'});
    const featured=el('section',{class:'section'},el('h2',{},categoryId==='agenda'?'Próximas posibilidades':categoryId?'Para considerar':'Para empezar a explorar'),featuredGrid);
    let recommendations=null;
    let signature=null;
    function refresh(background=false) {
      if (shops) {
        if (background && !results.contains(document.activeElement)) update();
        return;
      }
      if (categoryId && !recType || background && featured.contains(document.activeElement)) return;
      const rows=pick(recType ?? 'explorar',topic,categoryId ? 3 : 2);
      recommendations=background ? stabilize(recommendations,rows) : {rows};
      featured.hidden=!recommendations.rows.length || Boolean(saved.query.trim() || saved.neighborhood);
      const version=recommendations.rows.map(row=>[row.item.id,row.label,row.travel,row.range,row.horizon]).flat().join('|');
      if (version===signature) return;
      signature=version;
      featuredGrid.replaceChildren(...recommendations.rows.map(row=>card(row.item,'h3',row)));
    }
    function update(move=false) {
      const terms=tokenize(saved.query);
      featured.hidden=shops || terms.length>0 || Boolean(saved.neighborhood) || !recommendations?.rows.length;
      const source = terms.length ? items : pool;
      const matches=source.filter(item=>(!saved.neighborhood || item.neighborhood===saved.neighborhood)
        && terms.every(term=>queryIndex.get(item.id)?.words.some(word=>word.startsWith(term))));
      if (terms.length) {
        const weight=item=>Number(Boolean(category && match(item)))*4
          + terms.filter(term=>queryIndex.get(item.id).title.some(word=>word.startsWith(term))).length*2;
        matches.sort((a,b)=>weight(b)-weight(a));
      }
      if (shops) {
        const context=getContext();
        const rows=matches.map(item=>{
          const spot=toPoint(item.coordinates);
          return {item,range:spot && context.location ? distance(context.location,spot) : null,
            status:item.type==='place' ? availability(item,context) : null};
        });
        // Sin búsqueda: primero lo cercano; lo que está fuera de horario queda al final.
        if (!terms.length) rows.sort((a,b)=>Number(a.status?.state==='unavailable')-Number(b.status?.state==='unavailable')
          || (a.range ?? Infinity)-(b.range ?? Infinity) || a.item.title.localeCompare(b.item.title,'es'));
        const list=el('ul',{},rows.slice(0,saved.limit).map(({item,range,status})=>
          status ? shopRow(item,range,status) : el('li',{},card(item,'h3'))));
        results.replaceChildren(list);
      } else results.replaceChildren(...matches.slice(0,saved.limit).map(item=>card(item,'h3')));
      const scope = terms.length && category ? ' · búsqueda en todo el paseo' : '';
      ag.textContent = matches.length ? `${matches.length} ${matches.length===1?'ficha':'fichas'}${scope}` : 'No encontré fichas. Probá otro nombre o barrio.';
      more.hidden=matches.length<=saved.limit;
      if (move) (shops ? results.firstElementChild : results)?.children[Math.max(0,saved.limit-18)]?.querySelector('a')?.focus();

    }
    input.addEventListener('input',()=>{saved.query=input.value;saved.limit=18;update();});
    barrio.addEventListener('change',()=>{saved.neighborhood=barrio.value;saved.limit=18;update();});
    mount(root,el('h1',{},heading),!categoryId && atlas,
      el('div',{class:'catalog-search'},el('label',{},'Buscar en el paseo',input),
        categoryId && link('Jardín Botánico','#explorar/botanico','inline-action'),advanced),
      (!categoryId || recType) && !shops && featured,
      el('section',{class:'section'},el('h2',{},categoryId==='agenda'?'Programación del 5 de diciembre':shops?'Para comparar':'Fichas'),
        shops && paragraph(`Por distancia en línea recta desde ${getContext().location?.label || byId.get(getContext().location?.id)?.title || 'la partida'}. Horarios publicados, a confirmar con cada local.`,'muted shop-legend'),
        ag,results,more));
    refresh();
    update();
    return refresh;
  }

  return {list,botanical,details,card,smallList,savedButton};
}
