import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const src=await readFile(new URL('./vk-bookmarklet-core.js',import.meta.url),'utf8');
assert.ok(src.length>1000&&src.length<15000,'Bookmarklet needs a compact standalone body');
assert.doesNotMatch(src,/fetch\s*\(|XMLHttpRequest|sendBeacon|document\.cookie|localStorage|sessionStorage|location\.assign\s*\(/,'Collector must not request or transmit credentials');
assert.doesNotMatch(src,/<script\s+src/i,'Collector must not use remote scripts');

const controls={};
for(const key of ['close','count','status','choose','start','stop','save'])controls[key]={
 style:{},disabled:false,textContent:'',value:key==='count'?'3':'',onclick:null,
};
const overlay={
 id:'',style:{},innerHTML:'',
 querySelector(selector){return controls[selector.match(/\[data-k="([^"]+)"\]/)?.[1]]||null},
 querySelectorAll(selector){return selector==='button'?[controls.close,controls.choose,controls.start,controls.stop,controls.save]:[]},
 contains(){return false},
 remove(){this.removed=true}
};
const doc={
 body:{appendChild(x){assert.equal(x,overlay);}},
 createElement(tag){assert.equal(tag,'div');return overlay},
 addEventListener(){},removeEventListener(){},
 scrollingElement:{scrollTop:0,clientHeight:700},
};
const window={innerHeight:700};
const sandbox={document:doc,window,location:{hostname:'vk.com'},alert(){throw Error('Unexpected alert')},setTimeout(){},clearTimeout(){},Map,Set,Promise,Number,Math,Date,Error,String,Array,RegExp};
vm.runInNewContext(src,sandbox,{filename:'vk-bookmarklet-core.js',timeout:2500});
assert.equal(typeof window.__musicBridgeCollector.readRow,'function');
const read=window.__musicBridgeCollector.readRow;
const modern={
 hasAttribute(key){return key==='data-audio-id'},
 getAttribute(key){return key==='data-audio-id'?'777_222':null},
 querySelector(sel){
  if(sel==='[data-testid="MusicTrackRow_Title"]')return {textContent:' Numb '};
  if(sel==='[data-testid="MusicTrackRow_Duration"]')return {textContent:'3:07'};
  return null;
 },
 querySelectorAll(sel){
  if(sel==='[data-testid="MusicTrackRow_Authors"]')return [{textContent:'Linkin Park'}];
  return [];
 }
};
const track=read(modern);
assert.equal(track.source_id,'777_222');
assert.equal(track.artist,'Linkin Park');
assert.equal(track.title,'Numb');
assert.equal(track.duration_ms,187000);
const old={
 hasAttribute(){return false},
 getAttribute(key){return key==='data-full-id'?'2_99':null},
 querySelector(sel){
  if(sel==='.audio_row__performers, .audio_row__performer')return {textContent:' Muse '};
  if(sel==='.audio_row__title_inner, .audio_row__title')return {textContent:'Hysteria'};
  if(sel==='.audio_row__duration')return {textContent:'3:47'};
  return null;
 },
 querySelectorAll(){return []}
};
assert.equal(read(old).title,'Hysteria');
assert.equal(read(old).duration_ms,227000);
const missing={...old,getAttribute(){return 'not-an-id'}};
assert.equal(read(missing),null);
assert.equal(controls.start.disabled,true,'Need an explicit selected VK track list');
console.log('PASS: Bookmarklet runs within VK, validates track metadata and never contacts external APIs');