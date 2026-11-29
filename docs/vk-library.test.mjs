import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const src=await readFile(new URL('./vk-library.js',import.meta.url),'utf8');
const window={};
vm.runInNewContext(src,{window,Number,String,Map,Set,Array,Error,URL,setTimeout:(callback)=>callback()});
const {pages,load,plan}=window.MusicBridgeLibrary;
const calls=[];
const songs={};
const base=(n,artist='Muse')=>Array.from({length:n},(_,i)=>({id:i+1,owner_id:100,artist,title:'Track '+(i+1)}));
songs['liked']=base(902);
songs['1']=base(205);
songs['2']=[{artist:'Muse',title:'Track 2'},{artist:'Linkin Park',title:'Numb'}];
async function api(method,params){
 calls.push({method,params});
 if(method==='users.get')return {response:[{id:100}]};
 const a=method==='audio.getPlaylists'?[{owner_id:100,id:1,title:'Rock'},{owner_id:100,id:2,title:'Rock'}]:
 !('album_id' in params)?songs.liked:songs[String(params.album_id)];
 if(!a)throw Error('unexpected query '+method+' '+JSON.stringify(params));
 return {response:{count:a.length,items:a.slice(params.offset,params.offset+params.count)}};
}
const got=await load('all',api,null,undefined,'100');
assert.equal(got.length,3);
assert.equal(got[0].tracks.length,902);
assert.equal(got[1].tracks.length,205);
assert.equal(got[2].tracks.length,2);
assert.equal(got[1].name,'Rock');
assert.equal(got[2].name,'Rock');
const p=plan(got,'likes');
assert.equal(p.groups,3);
assert.equal(p.sourceCount,1109);
assert.equal(p.entries.length,903);
assert.equal(p.duplicates,206);
assert.equal(p.uniqueCount,903);
const separate=plan(got,'separate');
assert.equal(separate.entries.length,1109);
assert.equal(separate.entries[902].targetTitle,'Rock');
assert.equal(separate.entries[1107].targetTitle,'Rock (2)');
const one=plan(got,'one');
assert.equal(one.entries.length,903);
assert.equal(calls.filter(x=>x.method==='audio.get'&&!('album_id' in x.params)).length,5);
assert.equal(calls.filter(x=>x.method==='audio.get'&&x.params.album_id===1).length,2);
assert.equal(calls.filter(x=>x.method==='audio.getPlaylists').length,4); // default + three category checks
assert.equal(calls.find(x=>x.method==='audio.getPlaylists')?.params.owner_id,'100');
assert.equal((await load('playlists',api,null,undefined,'100')).length,2);
// A cached older app may call load without ownerId; the library must
// resolve users.get itself and still send owner_id to the audio API.
assert.equal((await load('playlists',api)).length,2);
const identity=calls.findLast(x=>x.method==='users.get');
assert.ok(identity,'fallback must query users.get');
assert.equal(calls.filter(x=>x.method==='audio.getPlaylists').at(-1).params.owner_id,'100');
assert.equal((await load('liked',api)).length,1);
await assert.rejects(load('playlists',async(method)=>{
 if(method==='users.get')return {response:[]};
 throw Error('Unexpected request');
}),/не вернул ID аккаунта/);
const missing=async(_m,{count,offset})=>({response:{count:205,items:offset===0?base(200):[]}});
await assert.rejects(pages('audio.get',{},missing),/загружено 200 из 205/);
const mismatch=async(_m,{offset})=>({response:{count:offset?899:902,items:base(200)}});
await assert.rejects(pages('audio.get',{},mismatch),/количество изменилось/);
const badOwner=async m=>({response:m==='audio.getPlaylists'?{count:1,items:[{id:1,title:'No owner'}]}:{count:0,items:[]}});
const inherited=await load('playlists',badOwner,null,undefined,'100');
assert.equal(inherited[0].id,'vk-100-1');
// VK returned a short playlist page: count=16 but only 14 items.
const sixteen=Array.from({length:16},(_,i)=>({owner_id:100,id:i+1,title:'Список '+(i+1)}));
const playlistCalls=[];
const shortPage=async(method,{count,offset})=>{
 assert.equal(method,'audio.getPlaylists');
 playlistCalls.push(offset);
 return {response:{count:16,items:offset===0?sixteen.slice(0,14):sixteen.slice(offset,offset+count)}};
};
const fixed=await pages('audio.getPlaylists',{owner_id:'100'},shortPage);
assert.equal(fixed.length,16);
assert.deepEqual(playlistCalls,[0,14]);
assert.equal(fixed.vkMissingCount,0);

// If VK hides two playlists despite reporting 16, keep 14 visible ones,
// make the discrepancy explicit, and don't claim the import is complete.
const missingCalls=[];
const missingPlaylists=async(method,{offset})=>{
 missingCalls.push(offset);
 return {response:{count:16,items:offset===0?sixteen.slice(0,14):[]}};
};
const partial=await pages('audio.getPlaylists',{owner_id:'100'},missingPlaylists);
assert.equal(partial.length,14);
assert.equal(partial.vkExpectedCount,16);
assert.equal(partial.vkMissingCount,2);
assert.deepEqual(missingCalls,[0,14,15,16]);
const partialLoad=await load('playlists',async(method,params)=>{
 if(method==='audio.getPlaylists')return {response:{count:16,items:params.offset===0?sixteen.slice(0,14):[]}};
 return {response:{count:1,items:[{artist:'Muse',title:'Track 1'}]}};
},null,undefined,'100');
assert.equal(partialLoad.length,14);
assert.match(partialLoad.vkWarnings[0],/16.*14/);
assert.equal(partialLoad[0].vkCollectionWarning,partialLoad.vkWarnings[0]);
assert.equal(partialLoad[0].tracks.length,1);
// If VK's large request sees only 14/16, single-item offset probes may
// expose the remaining two even when filtered bulk requests don't.
const perSlotCalls=[];
const bySlot=await load('playlists',async(method,params)=>{
 if(method==='audio.getPlaylists'){
  perSlotCalls.push({offset:params.offset,count:params.count,filter:params.filters});
  const items=params.count===1?sixteen.slice(params.offset,params.offset+1):
    params.offset===0?sixteen.slice(0,14):[];
  return {response:{count:16,items}};
 }
 return {response:{count:1,items:[{artist:'Muse',title:'One'}]}};
},null,undefined,'100');
assert.equal(bySlot.length,16);
assert.equal(bySlot.vkWarnings,undefined);
assert.ok(perSlotCalls.some(c=>c.count===1&&c.offset===14));
assert.ok(perSlotCalls.some(c=>c.count===1&&c.offset===15));

// A deleted/restricted song (#208) lacks artist/title. It must not prevent
// the other 208 songs or other playlists from being imported.
const withGap=Array.from({length:209},(_,i)=>i===207?{id:208,owner_id:100}:{
 id:i+1,owner_id:100,artist:'Muse',title:'Track '+(i+1)
});
const unavailable=await load('playlists',async(method,params)=>{
 if(method==='audio.getPlaylists')return {response:{count:1,items:[{owner_id:100,id:7,title:'РАЗРЫВНАЯ'}]}};
 const all=withGap;
 return {response:{count:all.length,items:all.slice(params.offset,params.offset+params.count)}};
},null,undefined,'100');
assert.equal(unavailable.length,1);
assert.equal(unavailable[0].name,'РАЗРЫВНАЯ');
assert.equal(unavailable[0].totalCount,209);
assert.equal(unavailable[0].tracks.length,208);
assert.equal(unavailable[0].unavailableCount,1);
assert.equal(unavailable[0].missingTracks[0].position,208);
const unavailablePlan=plan(unavailable,'likes');
assert.equal(unavailablePlan.sourceCount,209);
assert.equal(unavailablePlan.unavailableCount,1);
assert.equal(unavailablePlan.entries.length,208);
const allMissing=await load('playlists',async(method)=>{
 return method==='audio.getPlaylists'
  ?{response:{count:1,items:[{owner_id:100,id:8,title:'Недоступные'}]}}
  :{response:{count:1,items:[null]}};
},null,undefined,'100');
assert.equal(allMissing[0].tracks.length,0);
assert.equal(allMissing[0].unavailableCount,1);
assert.equal(plan(allMissing,'likes').unavailableCount,1);
// If VK returns raw IDs for an audio row without artist/title, getById
// may recover it without altering the original playlist.
const healedCalls=[];
const healed=await load('playlists',async(method,params)=>{
 healedCalls.push({method,params});
 if(method==='audio.getPlaylists')return {response:{count:1,items:[{owner_id:100,id:9,title:'Восстановленная'}]}};
 if(method==='audio.getById')return {response:[{owner_id:100,id:208,artist:'Muse',title:'Recovered 208'}]};
 const arr=[{owner_id:100,id:207,artist:'Muse',title:'Before'},
            {owner_id:100,id:208},
            {owner_id:100,id:209,artist:'Muse',title:'After'}];
 return {response:{count:arr.length,items:arr.slice(params.offset,params.offset+params.count)}};
},null,undefined,'100');
assert.equal(healed[0].unavailableCount,0);
assert.equal(healed[0].tracks.length,3);
assert.equal(healed[0].tracks[1].title,'Recovered 208');
assert.ok(healedCalls.some(x=>x.method==='audio.getById'&&x.params.audios==='100_208'));

// VK may report four playlists but default pagination exposes only two.
// Read-only followed filter can discover the others.
const filterCalls=[];
const filtered=await load('playlists',async(method,params)=>{
 filterCalls.push({method,params});
 if(method==='audio.getPlaylists'){
  const first=[{owner_id:100,id:1,title:'Owned 1'},{owner_id:100,id:2,title:'Owned 2'}];
  const others=[{owner_id:100,id:3,title:'Followed 1'},{owner_id:100,id:4,title:'Followed 2'}];
  const arr=params.filters==='followed'?others:first;
  const count=params.filters?arr.length:4;
  return {response:{count,items:arr.slice(params.offset,params.offset+params.count)}};
 }
 return {response:{count:1,items:[{artist:'Muse',title:'A song'}]}};
},null,undefined,'100');
assert.equal(filtered.length,4);
assert.equal(filtered.vkWarnings,undefined);
assert.ok(filterCalls.some(x=>x.method==='audio.getPlaylists'&&x.params.filters==='followed'));
assert.deepEqual(Array.from(filtered,x=>x.name),['Owned 1','Owned 2','Followed 1','Followed 2']);
// User's VK app shows 6 saved albums and 7 playlists, whereas the
// default audio API reports count=16 and returns 14 objects. Do not invent
// the category of the extra object or mistake counts for missing playlists.
const appObjects=Array.from({length:14},(_,i)=>({owner_id:100,id:i+1,title:'Item '+(i+1)}));
const categorySets={
 albums:appObjects.slice(0,6),
 owned:appObjects.slice(6,10),
 followed:appObjects.slice(10,13)
};
const appReconciled=await load('playlists',async(method,params)=>{
 if(method==='audio.getPlaylists'){
  const items=params.filters?categorySets[params.filters]:appObjects;
  return {response:{count:params.filters?items.length:16,items:items.slice(params.offset,params.offset+params.count)}};
 }
 return {response:{count:1,items:[{artist:'Muse',title:'Test'}]}};
},null,undefined,'100');
assert.equal(appReconciled.length,14);
assert.equal(appReconciled.vkCategories.albums,6);
assert.equal(appReconciled.vkCategories.playlists,7);
assert.equal(appReconciled.vkCategories.unidentified,1);
assert.equal(appReconciled.vkCategories.apiCount,16);
assert.equal(appReconciled[0].kind,'album');
assert.equal(appReconciled[6].kind,'playlist');
assert.equal(appReconciled[13].kind,'collection');
assert.match(appReconciled.vkWarnings[0],/не обязательно/);

// If the API ignores all filter flags, classify conservatively as
// "collection", not as albums or user-created playlists.
const ignored=await load('playlists',async(method,params)=>{
 if(method==='audio.getPlaylists')return {response:{count:2,items:appObjects.slice(0,2)}};
 return {response:{count:0,items:[]}};
},null,undefined,'100');
assert.equal(ignored.vkCategories.albums,0);
assert.equal(ignored.vkCategories.playlists,0);
assert.equal(ignored.vkCategories.unidentified,2);
assert.equal(partialLoad[0].vkCollectionAudit.apiReported,16);
assert.equal(partialLoad[0].vkCollectionAudit.received,14);
assert.equal(bySlot[0].vkCollectionAudit.probe.added,2);
assert.equal(appReconciled[0].vkCollectionAudit.categoryCounts.albums,6);
// A partial albums-filter response must NOT misclassify its first item.
const untrusted=await load('playlists',async(method,params)=>{
 if(method==='audio.getPlaylists'){
  if(params.filters==='albums')return {response:{count:3,items:params.offset===0?[appObjects[0]]:[]}};
  return {response:{count:2,items:appObjects.slice(0,2).slice(params.offset,params.offset+params.count)}};
 }
 return {response:{count:0,items:[]}};
},null,undefined,'100');
assert.equal(untrusted[0].kind,'collection');
assert.equal(untrusted[0].vkCollectionAudit.filters.albums.reported,3);
assert.equal(untrusted[0].vkCollectionAudit.filters.albums.received,1);
const link=window.MusicBridgeLibrary.parseSharedUrl('https://vk.com/music/playlist/-200_55_a1b2c3');
assert.equal(link.ownerId,-200);
assert.equal(link.playlistId,55);
assert.equal(link.accessKey,'a1b2c3');
assert.equal(link.kind,'playlist');
assert.equal(window.MusicBridgeLibrary.parseSharedUrl('https://m.vk.com/music/album/100_42').kind,'album');
assert.throws(()=>window.MusicBridgeLibrary.parseSharedUrl('https://evil.example/music/playlist/100_42'),/vk.com/);
assert.throws(()=>window.MusicBridgeLibrary.parseSharedUrl('http://vk.com/music/playlist/100_42'),/HTTPS/);
assert.throws(()=>window.MusicBridgeLibrary.parseSharedUrl('https://vk.com/music/playlist/not-id'),/Ссылка должна/);
const sharedCalls=[];
const importedShared=await window.MusicBridgeLibrary.loadShared(
 'https://vk.com/music/album/-200_55_a1b2c3','',async(method,params)=>{
  sharedCalls.push({method,params});
  if(method==='audio.getPlaylistById')return {response:{title:'VK Album'}};
  if(method==='audio.get')return {response:{count:1,items:[{artist:'Muse',title:'New Track'}]}};
  throw Error('Unexpected '+method);
 });
assert.equal(importedShared.name,'VK Album');
assert.equal(importedShared.id,'vk--200-55');
assert.equal(importedShared.kind,'album');
assert.equal(importedShared.importedFromLink,true);
assert.equal(importedShared.tracks.length,1);
assert.ok(!JSON.stringify(importedShared).includes('a1b2c3'));
assert.equal(sharedCalls[1].params.access_key,'a1b2c3');
// A track with no metadata in a playlist can be recovered from the liked
// collection if both reference exactly the same owner_id + audio id.
const cross=await load('all',async(method,params)=>{
 if(method==='audio.getPlaylists')return {response:{count:1,items:[{owner_id:100,id:21,title:'Lost metadata'}]}};
 if(method==='audio.getById')throw Error('access denied');
 if(method==='audio.get'&&!('album_id' in params))
  return {response:{count:1,items:[{owner_id:404,id:208,artist:'Artist',title:'Restored'}]}};
 return {response:{count:1,items:[{owner_id:404,id:208}]}};
},null,undefined,'100');
assert.equal(cross.length,2);
assert.equal(cross[1].tracks.length,1);
assert.equal(cross[1].tracks[0].title,'Restored');
assert.equal(cross[1].unavailableCount,0);
assert.equal(cross[1].recoveredFromCollection,1);
assert.equal(cross.vkRestoredFromOtherLists,1);
assert.ok(!JSON.stringify(cross).includes('owner_id'));
const cannotRecover=await load('all',async(method,params)=>{
 if(method==='audio.getPlaylists')return {response:{count:1,items:[{owner_id:100,id:22,title:'Unknown'}]}};
 if(method==='audio.getById')throw Error('access denied');
 if(method==='audio.get'&&!('album_id' in params))
  return {response:{count:1,items:[{owner_id:404,id:208,artist:'Artist',title:'Known'}]}};
 return {response:{count:1,items:[{owner_id:404,id:209}]}};
},null,undefined,'100');
assert.equal(cannotRecover[1].unavailableCount,1);
assert.equal(cannotRecover.vkRestoredFromOtherLists,0);
const g=got.slice(1);g[0].selected=false;
assert.equal(plan(g,'likes').entries.length,2);
console.log('PASS: VK 902 songs, playlist pagination, duplicate titles, likes dedup, incomplete-page rejection');
