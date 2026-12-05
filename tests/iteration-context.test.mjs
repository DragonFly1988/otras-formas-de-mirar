import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { availability, recommend } from '../web/js/recommendations.js';
import { createContext } from '../web/js/context.js';

const when = (time, settings = {}) => createContext({
  now:new Date(`2026-12-05T${time}:00-03:00`),
  location:{lat:-34.61,lng:-58.40}, ...settings,
});
const place = (id,lat,lng,options={})=>({id,title:id,type:'place',categories:['curiosidad','arte público'],
  status:'CONFIRMED',coordinates:[lng,lat],observation_duration_minutes:.5,...options});
const line = [{lat:-34.61,lng:-58.41},{lat:-34.61,lng:-58.40},{lat:-34.61,lng:-58.39}];
const activeRoute = {id:'live',originId:'origen',destinationId:'destino',geometry:line,distanceM:1840,durationS:1300,stops:[]};
const choices = [
  place('already-passed',-34.61,-58.408),
  place('near-ahead',-34.6105,-58.398),
  place('far-from-line',-34.618,-58.396),
];

test('encuentra un microdetalle junto al tramo restante de una ruta nueva',()=>{
  const rows=recommend(choices,when('16:00',{activeRoute}),'camino');
  assert.equal(rows[0]?.item.id,'near-ahead');
  assert(rows[0].offsetM>0 && rows[0].offsetM<80);
  assert.equal(rows[0].observationMinutes,.5);
  assert.equal(rows[0].detour,null);
  assert(!rows.some(row=>row.item.id==='far-from-line'));
  assert(!rows.some(row=>row.item.id==='already-passed'));
});

test('separa el exceso peatonal medido de la proximidad geométrica y respeta cambio de destino',()=>{
  const measured={distanceM:130,durationS:95};
  const route={...activeRoute,detours:{'near-ahead':measured}};
  const context=when('16:00',{activeRoute:route,destination:'destino'});
  assert.deepEqual(recommend(choices,context,'camino')[0].detour,measured);
  assert.equal(recommend(choices,when('16:00',{activeRoute:route,destination:'otro'}),'camino').length,0);
});

test('horario sectorial informa sin confirmar apertura y cierra durante la pausa',()=>{
  const vendor=place('shop',-34.61,-58.4,{categories:['picada'],visit_availability:'UNKNOWN',opening_windows:[
    {days:[6],open:'10:00',close:'13:00',certainty:'partial',source_kind:'sector'},
    {days:[6],open:'16:30',close:'20:00',certainty:'partial',source_kind:'sector'},
  ]});
  assert.match(availability(vendor,when('11:00'),2).label,/declarado/);
  assert.equal(availability(vendor,when('14:30'),2).state,'future');
  assert.equal(availability(vendor,when('14:30'),2).inPublishedWindow,false);
});

test('una visita con traslado desconocido queda para planificar y no aparece como cercana',()=>{
  const visit={id:'new-agenda',title:'Escultura',type:'event',status:'CONFIRMED',date:'2026-12-05',start_time:'16:00'};
  assert.equal(availability(visit,when('15:30')).state,'future');
  const rows=recommend([visit],when('15:30'),'agenda');
  assert.equal(rows[0]?.travel,null);
  assert.equal(rows[0]?.horizon,'plan');
  assert.equal(recommend([visit],when('15:30'),'cerca').length,0);
  assert.equal(recommend([visit],when('15:30',{availabilityMinutes:120}),'agenda').length,0);
});

test('los horarios importados de Reale y Benavídez cambian las recomendaciones',async()=>{
  const json=JSON.parse(await readFile(new URL('../web/data/experiencias.json',import.meta.url),'utf8'));
  const reale=json.places.find(item=>item.id==='place.reale-gourmet');
  const benavidez=json.places.find(item=>/benav[ií]dez/i.test(item.title)&&item.opening_windows?.length===2);
  assert(benavidez,'El catálogo contiene las dos ventanas de Benavídez');
  for(const store of [reale,benavidez]) {
    const context=when('14:40');
    const row=recommend([store],context,'comprar')[0];
    assert(row);
    assert.equal(row.state,'future',store.title);
    assert.match(row.label,/desde las/);
  }
});

test('una comparación deja de describir el origen actual cuando el paseo avanzó',()=>{
  const measurement={distanceM:130,durationS:95,origin:{lat:-34.61,lng:-58.403}};
  const route={...activeRoute,detours:{'near-ahead':measurement}};
  const current=when('16:00',{activeRoute:route,destination:'destino'});
  assert.equal(recommend(choices,current,'camino')[0].detour,null);
  const atOrigin=when('16:00',{activeRoute:route,destination:'destino',location:measurement.origin});
  assert.deepEqual(recommend(choices,atOrigin,'camino')[0].detour,measurement);
});

test('la alternativa seleccionada puede hacer que se pierda el último ingreso del Botánico',async()=>{
  const data=JSON.parse(await readFile(new URL('../web/data/experiencias.json',import.meta.url),'utf8'));
  const walks=JSON.parse(await readFile(new URL('../web/data/walking.json',import.meta.url),'utf8'));
  const garden=data.places.find(item=>item.id==='place.jardin-botanico');
  const selected=walks.routes.find(item=>item.stop_ids.includes('place.reale-gourmet'));
  const activeRoute={id:selected.id,destinationId:garden.id,durationS:selected.duration_seconds,
    geometry:selected.geometry.coordinates.map(([lng,lat])=>({lat,lng}))};
  const frame={location:activeRoute.geometry[0],destination:garden.id,route:walks.routes};
  assert(recommend([garden],when('17:20',frame),'botanico').length);
  assert.equal(recommend([garden],when('17:20',{...frame,activeRoute}),'botanico').length,0);
});
