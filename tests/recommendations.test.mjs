import test from 'node:test';
import assert from 'node:assert/strict';
import { availability, recommend, stabilize } from '../web/js/recommendations.js';
import { createContext } from '../web/js/context.js';

const context = (time, settings = {}) => createContext({ now: new Date(`2026-12-05T${time}:00-03:00`),
  location: {lat: -34.61, lng: -58.39}, ...settings });
const shop = { id: 'place.picada', title: 'Almacén', type: 'place', categories: ['picada'],
  coordinates: [-58.391,-34.611], visit_availability: 'UNKNOWN',
  opening_windows: [{days:[6],open:'10:00',close:'18:00',last_entry:'17:30',certainty:'published'}] };
const event = { id:'event.goya', title:'Visita guiada: Goya', type:'event', date:'2026-12-05', start_time:'16:00', status:'CONFIRMED', coordinates:shop.coordinates };
const street = { id:'place.esquina', title:'La esquina', type:'place', status:'CONFIRMED', coordinates:shop.coordinates, categories:['arte público'], observation_duration_minutes:3 };
const prompt = { id:'prompt.look', title:'Mirá arriba', type:'prompt', categories:['observación'] };

test('horarios y viaje se aplican antes del ranking', () => {
  assert.equal(availability(shop, context('16:00'), 5).state, 'unknown');
  assert.equal(availability(shop, context('17:28'), 5).state, 'unavailable');
  assert.equal(availability(event, context('15:20'), 5).state, 'future');
  assert.equal(availability(event, context('15:58'), 5).state, 'unavailable');
  assert.deepEqual(recommend([shop,event,street,prompt], context('18:01'), 'explorar').map(r=>r.item.id).sort(), [street.id,prompt.id].sort());
});
test('perfiles, falta de coordenadas, descartes y ventana estable', () => {
  const c = context('15:20', { history:[{type:'descartar',itemId:street.id}] });
  assert.deepEqual(recommend([street,prompt], c, 'explorar').map(r=>r.item.id), [prompt.id]);
  assert.equal(recommend([{...shop, coordinates:null}], c, 'cerca').length, 0);
  assert.equal(recommend([shop,prompt], c, 'miradas')[0].item.id, prompt.id);
  const first = [{item:shop,score:.35}], next = [{item:street,score:.6},...first];
  const snapshot = stabilize({rows:first}, next);
  assert.equal(snapshot.rows[0].item.id, shop.id);
  assert.equal(stabilize(snapshot, next).rows[0].item.id, street.id);
  assert.equal(stabilize(snapshot, []).rows.length, 0);
});
test('funciones múltiples, margen publicado y cierre comercial tras medianoche', () => {
  const screening = {...event, start_times:['16:00','20:00']};
  assert.match(availability(screening, context('17:00'), 5).label,/20:00/);
  assert.equal(availability({...event,arrival_buffer_minutes:15}, context('15:45'), 5).state,'unavailable');
  const cadore = {...shop,opening_windows:[{days:[6],open:'12:00',close:'02:00',valid_on:'2026-12-05',certainty:'published'}]};
  assert.match(availability(cadore,context('17:00'),5).label,/02:00/);
  const sunday=createContext({now:new Date('2026-12-06T00:50:00-03:00')});
  assert.equal(availability(cadore,sunday,5).state,'unknown');
});
