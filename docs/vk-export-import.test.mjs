import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const code=await readFile(new URL('./vk-export-import.js',import.meta.url),'utf8');
const fake={window:{}};
vm.runInNewContext(code,fake,{filename:'vk-export-import.js'});
const parse=fake.window.MusicBridgeVKExport.parse;
const make=(complete=true,expected=2)=>JSON.stringify({
 schema_version:1,source:'vk',expected_count:expected,complete,
 tracks:[
  {source_id:'1_2',artist:'Linkin Park',title:'Numb',duration_ms:183000},
  {source_id:'1_3',artist:'Muse',title:'Hysteria',duration_ms:225000}
 ]
});
const ok=parse(make());
assert.equal(ok.kind,'vktify');
assert.equal(ok.expectedCount,2);
assert.equal(ok.lists.length,1);
assert.equal(ok.lists[0].tracks.length,2);
assert.equal(ok.lists[0].tracks[0].artist,'Linkin Park');
assert.throws(()=>parse(make(false)),/неполная/);
assert.throws(()=>parse(make(true,3)),/неполная/);
const badId=JSON.parse(make());badId.tracks[1].source_id='1_2';
assert.throws(()=>parse(JSON.stringify(badId)),/повторяется/);
const badTrack=JSON.parse(make());badTrack.tracks[0].title='';
assert.throws(()=>parse(JSON.stringify(badTrack)),/Не распознаны/);
const playlists=parse(JSON.stringify({playlists:[{name:'Рок',tracks:[{artist:'A',title:'B'}]}]}));
assert.equal(playlists.lists[0].name,'Рок');
const generic=parse(JSON.stringify([{artist:'B',title:'C'}]));
assert.equal(generic.lists[0].tracks.length,1);
assert.throws(()=>parse(JSON.stringify({complete:false,tracks:[{artist:'A',title:'B'}]})),/неполной/);
assert.throws(()=>parse('{"x":1}'),/JSON не распознан/);
console.log('PASS: full vktify export imported, incomplete/duplicate/invalid exports rejected');
