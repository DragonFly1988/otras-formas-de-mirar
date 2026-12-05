import './shell.js';

const root = document.querySelector('#view');
const tabs = [...document.querySelectorAll('[data-tab]')];
const fifty = `<div class="panel consigna">
  <p>Algo que seguirá existiendo.</p>
  <p>Algo que probablemente habrá desaparecido.</p>
  <p>Algo cuya existencia dependa de cómo se lo mire.</p>
</div>`;
const views = {
  inicio: `<div class="hero"><p class="eyebrow">Buenos Aires a pie</p><h1>Otras formas de mirar</h1>
    <p>Elegí un rumbo, hacé una pausa o mirá de nuevo algo que ya conocés.</p>
    <div class="actions"><a class="button primary" href="#mapa">¿A dónde vamos?</a><a class="button" href="#explorar">¿Qué hacemos hoy?</a></div></div>
    <section class="section"><h2>Una primera mirada</h2><div class="cards">
      <article class="card"><h3>Jardín Botánico</h3><p>Santa Fe 3951, Palermo.</p><a class="button" href="#explorar/botanico">Abrir el jardín</a></article>
      <article class="card"><h3>Para mirar de a dos</h3><p>Tres preguntas para hacerle a un mismo lugar.</p><a class="button" href="#miradas/cincuenta">Dentro de cincuenta años</a></article>
    </div></section>`,
  mapa: `<h1>Mapa</h1><div class="panel"><h2>Jardín Botánico</h2><p>Entrada por Av. Santa Fe 3951, Palermo.</p><a class="button primary" href="https://www.google.com/maps/dir/?api=1&destination=Av.%20Santa%20Fe%203951%2C%20Buenos%20Aires&travelmode=walking" target="_blank" rel="noopener">Abrir Google Maps</a></div>`,
  explorar: `<h1>Explorar</h1><article class="panel"><h2>Jardín Botánico</h2><p>Jardines, esculturas y un invernáculo para recorrer a tu ritmo.</p><p>La programación oficial de verano indica que los sábados abre de 9:30 a 19 h. Último ingreso a las 18:30, sujeto a condiciones climáticas.</p><div class="actions"><a class="button" href="#mapa">Ver acceso</a><a class="button" href="https://buenosaires.gob.ar/gcaba_historico/vicejefatura/ambiente/dias-y-horarios-de-visitas-los-espacios-verdes-de-la-subsecretaria-de">Horarios oficiales</a></div></article>`,
  miradas: `<h1>Miradas</h1><h2>Dentro de cincuenta años</h2>${fifty}`,
  juegos: `<h1>Juegos</h1><article class="panel"><h2>Dos sombras</h2><details open><summary>Cómo jugar</summary><p>Busquen dos sombras que se toquen aunque los objetos que las proyectan estén separados.</p></details><details><summary>Si necesitan una pista</summary><p>Miren en el borde de una vereda o junto a un árbol. Si encuentran dos sombras que casi se tocan, señalen el espacio entre ellas.</p></details></article>`,
};

function show(move = false) {
  const hash = location.hash.slice(1).split('/')[0];
  if (hash === 'contenido') return;
  const section = Object.hasOwn(views, hash) ? hash : 'inicio';
  root.innerHTML = views[section];
  for (const tab of tabs) {
    if (tab.dataset.tab === section) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  if (move) {
    document.querySelector('main').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}
addEventListener('hashchange', () => show(true));
show();
