import { distance } from './geometry.js';

const clean = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();

export function editorialType(item = {}) {
  const tags=clean(item.categories?.join(' '));
  if (item.type==='object') return 'art';
  if (item.type==='event') return 'event';
  if (item.type==='game' || item.type==='game_content') return 'play';
  if (item.type==='card') return 'look';
  if (item.type==='prompt') return tags.includes('fotograf') ? 'photo' : 'look';
  if (/librer|libros usados|literatur/.test(tags)) return 'book';
  if (/fiambre|helad|picada|gastronom|queso/.test(tags)) return 'food';
  if (/jardin|naturaleza|paisaje/.test(tags)) return 'garden';
  if (/arquitectur|espacio publico|curiosidad|pasaje|microdetalle/.test(tags)) return 'urban';
  if (/escultura|arte|museo/.test(tags)) return 'art';
  return 'plain';
}

function lens(item) {
  const type=editorialType(item);
  if (type==='event') {
    const title=clean(item.title);
    if (/rol|mesa de juego|juegos/.test(title)) return 'ludico';
    if (/libro|feria editorial/.test(title)) return 'literario';
    if (/arte|museo|escultura|cine|fotograf/.test(title)) return 'artistico';
  }
  return {art:'artistico',photo:'artistico',look:'artistico',garden:'naturalista',book:'literario',play:'ludico'}[type];
}

function prevalent(items, threshold = 2) {
  const tally=new Map();
  for (const item of items) {
    const mode=lens(item);
    if (mode) tally.set(mode,(tally.get(mode) ?? 0)+1);
  }
  const [top,count]=[...tally.entries()].sort((a,b)=>b[1]-a[1])[0] ?? [];
  return count>=threshold ? top : null;
}

export function chooseIdentity({section='inicio',id='',context,garden,selection='auto',intent='',recommendations=[],item,recent=[]}) {
  const where=context.location;
  const atGarden=where && garden && (where.accuracy ?? 0)<=140 && distance(where,garden)<480;
  const night=context.local.hour<7 || context.local.hour>=20;
  const inGarden=id==='botanico' || id==='esculturas' || editorialType(item)==='garden';
  const sourceLens=item && lens(item);
  const scene=section==='juegos'?'ludico':section==='miradas'?'artistico':inGarden?'naturalista'
    : id==='arte'?'artistico':id==='libros'?'literario':sourceLens;
  const intentTheme={libros:'literario',botanico:'naturalista',juegos:'ludico',miradas:'artistico'}[intent];
  const theme=selection!=='auto' ? selection : scene ?? (night ? 'nocturno' : null) ?? intentTheme
    ?? (atGarden ? 'naturalista' : null) ?? prevalent(recommendations) ?? prevalent(recent,2) ?? 'explorador';
  const edition=scene==='naturalista' || theme==='naturalista' && atGarden ? 'jardin'
    : section==='juegos' || sourceLens==='ludico' ? 'baraja'
    : section==='miradas' || sourceLens==='artistico' ? 'cuaderno'
    : intent==='camino' ? 'recorrido'
    : theme==='literario' && (id==='libros' || intent==='libros') ? 'lectura'
    : theme==='nocturno' ? 'noche' : 'ciudad';
  return {theme,edition};
}

export function keepIdentity(snapshot, candidate, background) {
  const key = identity=>identity ? identity.theme+':'+identity.edition : '';
  if (!background || !snapshot?.current || key(snapshot.current)===key(candidate) || snapshot.next===key(candidate)) {
    return {current:candidate};
  }
  return {current:snapshot.current,next:key(candidate)};
}
