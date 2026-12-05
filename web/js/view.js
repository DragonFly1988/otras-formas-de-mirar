export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  mount(node, children);
  return node;
}

export function mount(node, ...children) {
  for (const child of children.flat(Infinity)) {
    if (child !== null && child !== undefined && child !== false) node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

export const link = (text, href, css = 'button') => el('a', {href, class:css}, text);
export const press = (text, handler, css = 'button', attrs = {}) => el('button', {type:'button', class:css, onclick:handler, ...attrs}, text);
export const paragraph = (value, css = '') => value ? el('p',{class:css},value) : null;
export const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
export const itemText = item => [item.title,item.subtitle,item.address,item.neighborhood,item.venue,item.summary,(item.categories ?? []).join(' ')].filter(Boolean).join(' ');
export const readText = value => typeof value === 'string' && !/^(UNKNOWN|N\/?A|NONE|null)$/i.test(value.trim()) ? value.trim() : '';

export function outside(text, value, css = 'button') {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return el('a',{href:url.href, class:css, target:'_blank', rel:'noopener noreferrer'},text);
  } catch { return null; }
}

export function imageAsset(asset, priority = false) {
  if (!asset?.local_path || !/^media\/[\w.-]+\.webp$/.test(asset.local_path)) return null;
  const origin = asset.source_url ?? asset.original_url ?? asset.file_page_url;
  const license = asset.license_url ? outside(asset.license,asset.license_url,'') : asset.license;
  return el('figure', {class:'photo'},
    el('img', {src:`./${asset.local_path}`, alt:asset.alt ?? asset.caption ?? asset.title,
      width:asset.width ?? asset.width_px, height:asset.height ?? asset.height_px,
      loading:priority?'eager':'lazy', fetchpriority:priority?'high':null, decoding:'async'}),
    el('figcaption',{}, outside(asset.title,origin,'') ?? asset.title, ' · ', asset.creator ?? asset.author, ' · ',license, asset.modification ? ' · ' + asset.modification : '', asset.caption ? el('span',{class:'photo-caption'},asset.caption) : null));
}

export function labeledSummary(name, ...content) {
  return el('details',{class:'section details'},el('summary',{},name),el('div',{class:'details-body'},content));
}

export const formats = {
  place:'Lugar', object:'Pieza del Botánico', event:'Agenda', prompt:'Consigna', game:'Juego', game_content:'Ronda', story:'Historia', card:'Carta',
};

const iconPaths={
  picada:'M4 18h16M6 15l4-8 6 4 2 4zM8 12h1m4 1h1',
  helado:'M8 11.5h8l-4 9zm-.2-.1a4.2 4.2 0 1 1 8.4 0',
  libros:'M12 7v13M3 5c4-1 6 0 9 2 3-2 5-3 9-2v13c-4-1-6 0-9 2-3-2-5-3-9-2z',
};

export function icon(name) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS('http://www.w3.org/2000/svg','path');
  path.setAttribute('d',iconPaths[name]);
  svg.append(path);
  return svg;
}
