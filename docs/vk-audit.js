/* Token-free helpers for comparing VK app sections with imported playlists. */
(function(root){
'use strict';
const normalize=value=>String(value??'').normalize('NFKC').toLocaleLowerCase('ru')
 .replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
const clean=value=>String(value??'').trim().slice(0,180);
function names(text){
 return String(text??'').split(/\r?\n/).map(clean).filter(Boolean).slice(0,150);
}
function compare(lists,expected){
 const requested=[...names(expected?.playlistsText).map(name=>({name,kind:'playlist'})),
  ...names(expected?.albumsText).map(name=>({name,kind:'album'}))];
 const found=(Array.isArray(lists)?lists:[]).filter(g=>g&&g.source==='vk'&&g.kind!=='liked');
 const used=new Set();
 const entries=requested.map(want=>{
  const matches=found.map((g,i)=>({g,i})).filter(({g,i})=>!used.has(i)&&normalize(g.name)===normalize(want.name));
  const preferred=matches.find(({g})=>g.kind===want.kind)
    ||matches.find(({g})=>g.kind==='collection')||matches[0];
  if(!preferred)return {...want,status:'not-found'};
  used.add(preferred.i);
  return {...want,status:preferred.g.kind===want.kind?'matched':
   preferred.g.kind==='collection'?'unknown-type':'different-type',importedKind:preferred.g.kind,
   trackCount:preferred.g.tracks?.length||0};
 });
 const counts={matched:0,unknownType:0,differentType:0,notFound:0};
 for(const e of entries){
  if(e.status==='matched')counts.matched++;
  else if(e.status==='unknown-type')counts.unknownType++;
  else if(e.status==='different-type')counts.differentType++;
  else counts.notFound++;
 }
 return {requested:entries.length,found:found.length,counts,entries,
  unlisted:found.filter((_,i)=>!used.has(i)).map(g=>({name:clean(g.name),kind:g.kind,trackCount:g.tracks?.length||0}))};
}
function snapshot(lists,comparison=null){
 const src=(Array.isArray(lists)?lists:[]).filter(g=>g&&g.source==='vk');
 const audit=src.find(g=>g.vkCollectionAudit)?.vkCollectionAudit||null;
 return {
  schema:'music-bridge-audit-v1',
  note:'Без VK-токенов, user_id, ссылок на файлы и идентификаторов аудиозаписей. Названия подборок включены.',
  collectionAudit:audit?{
   apiReported:Number(audit.apiReported)||0,
   received:Number(audit.received)||0,
   initialReceived:Number(audit.initialReceived)||0,
   filters:audit.filters||{},
   probe:audit.probe||{},
   categoryCounts:audit.categoryCounts||{},
   incomplete:!!audit.incomplete
  }:null,
  lists:src.map(g=>({
   name:clean(g.name),type:g.kind||'collection',
   typeConfidence:g.categoryConfidence||null,
   total:Number(g.totalCount)||g.tracks?.length||0,
   available:g.tracks?.length||0,
   unavailable:Number(g.unavailableCount)||0,
   unavailablePositions:(g.missingTracks||[]).map(x=>Number(x.position)).filter(Number.isSafeInteger)
  })),
  comparison:comparison?{requested:comparison.requested,counts:comparison.counts,
   entries:comparison.entries,unlisted:comparison.unlisted}:null
 };
}
root.MusicBridgeAudit=Object.freeze({compare,snapshot});
})(typeof window==='undefined'?globalThis:window);
