import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseIdentity, keepIdentity, editorialType } from '../web/js/identity.js';

const day={local:{hour:15},location:{lat:-34.61,lng:-58.40},interactions:{consulted:[]}};
const garden={lat:-34.5829095,lng:-58.4189779};
const culture={id:'galeria',type:'event',title:'Escultura en papel'};
const books={id:'libreria',type:'place',categories:['librería']};
test('una misma portada cambia de concepto con intención, evidencia y lugar',()=>{
  assert.equal(chooseIdentity({context:day,garden}).theme,'explorador');
  assert.equal(chooseIdentity({context:{...day,location:garden},garden}).theme,'naturalista');
  assert.equal(chooseIdentity({context:day,garden,intent:'libros'}).theme,'literario');
  assert.equal(chooseIdentity({context:day,garden,recommendations:[culture,culture,books]}).theme,'artistico');
  assert.equal(chooseIdentity({context:{...day,local:{hour:22}},garden}).theme,'nocturno');
  assert.deepEqual(chooseIdentity({context:day,garden,selection:'ludico'}),{theme:'ludico',edition:'ciudad'});
});
test('el contexto se estabiliza en segundo plano y las fichas conservan su lenguaje',()=>{
  const a={theme:'explorador',edition:'ciudad'},b={theme:'naturalista',edition:'jardin'};
  const candidate=keepIdentity({current:a},b,true);
  assert.deepEqual(candidate.current,a);
  assert.deepEqual(keepIdentity(candidate,b,true).current,b);
  assert.equal(editorialType({type:'object'}),'art');
  assert.equal(editorialType({type:'prompt',categories:['fotografía']}),'photo');
  assert.equal(editorialType({type:'game'}),'play');
  assert.equal(editorialType({type:'place',categories:['arquitectura','curiosidad']}),'urban');
});
