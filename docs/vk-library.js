/* Pure, token-free VK import and transfer planning helpers. */
(function(root){
'use strict';
const normal=v=>String(v??'').normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
const clean=v=>String(v??'').trim().slice(0,180);
function track(t){
 if(!t||typeof t!=='object')return null;
 // Some VK responses nest an audio object; prefer its actual metadata.
 const payload=t.audio&&typeof t.audio==='object'?t.audio:t;
 const artist=clean(payload.artist||payload.performer||payload.artist_name);
 const title=clean(payload.title||payload.name);
 if(!artist||!title)return null;
 return {artist,title};
}
function group(name,id,items,kind='playlist'){
 const tracks=[],missingTracks=[];
 let unavailableCount=0;
 for(let i=0;i<items.length;i++){
  const t=track(items[i]);
  if(t)tracks.push(t);
  else{
   unavailableCount++;
   // Retain positions for an honest local report, not the API payload,
   // audio URLs, cookies or authentication details.
   if(missingTracks.length<100)missingTracks.push({position:i+1});
  }
 }
 return {
  name:clean(name)||'Без названия',id,source:'vk',kind,selected:true,tracks,
  totalCount:items.length,unavailableCount,missingTracks
 };
}
function uniqueKey(t){return normal(t.artist)+'\u0000'+normal(t.title);}
function plan(lists,mode){
 if(!['likes','one','separate'].includes(mode))throw Error('Неизвестное назначение переноса');
 const chosen=lists.filter(g=>g.selected!==false&&(g.tracks?.length||g.unavailableCount));
 const seen=new Set(),entries=[],titles=new Map();
 let duplicates=0;
 const unavailableCount=chosen.reduce((n,g)=>n+(Number(g.unavailableCount)||0),0);
 for(const g of chosen){
  const base=clean(g.name)||'Плейлист без названия';
  let title=base;
  if(mode==='separate'){
   const number=(titles.get(normal(base))||0)+1;
   titles.set(normal(base),number);
   if(number>1)title=base.slice(0,160)+' ('+number+')';
  }
  for(const t of g.tracks){
   if(!t?.artist||!t?.title)continue;
   const key=uniqueKey(t);
   // "Мне нравится" and one collective playlist should not re-add the same
   // artist/title found in multiple source playlists.
   if(mode!=='separate'&&seen.has(key)){duplicates++;continue;}
   if(mode!=='separate')seen.add(key);
   entries.push({artist:t.artist,title:t.title,listName:g.name,sourceId:String(g.id),targetTitle:mode==='separate'?title:null});
  }
 }
 return {entries,sourceCount:chosen.reduce((n,g)=>n+g.tracks.length+(Number(g.unavailableCount)||0),0),groups:chosen.length,duplicates,unavailableCount,uniqueCount:mode==='separate'?new Set(entries.map(uniqueKey)).size:entries.length};
}
function collectionLabel(source){
 return source==='all'?'Аудиозаписи и плейлисты':source==='playlists'?'Плейлисты ВК':'Мои аудиозаписи';
}
async function pages(method,params,request,progress,stop=()=>false){
 const all=[];let total=null,offset=0,emptySkips=0,duplicateCount=0;
 const isPlaylists=method==='audio.getPlaylists';
 const seenPlaylists=isPlaylists?new Set():null;
 const size=method==='audio.get'?200:100;
 // VK sometimes returns fewer playlist items than requested, even when count
 // indicates more. Do not infer end-of-list from a short page.
 for(let turn=0;turn<300&&offset<=20000;turn++){
  if(stop())throw Error('Загрузка ВК остановлена. Сохранённые списки не изменены.');
  const data=await request(method,{...params,count:size,offset});
  const response=data?.response;
  if(!response||!Array.isArray(response.items)||response.count===undefined||response.count===null||!Number.isSafeInteger(Number(response.count))||Number(response.count)<0)
   throw Error(method+': ВК вернул неожиданный формат данных');
  if(total===null)total=Number(response.count);
  if(Number(response.count)!==total)throw Error(method+': количество изменилось во время загрузки. Повтори импорт.');
  const batch=response.items;
  if(!batch.length&&all.length<total){
   if(isPlaylists){
    // Some VK playlist slots may be hidden/deleted. Probe two adjacent
    // offsets, then return the accessible items with an explicit warning.
    if(emptySkips<2&&offset<total){offset++;emptySkips++;continue}
    all.vkExpectedCount=total;
    all.vkMissingCount=Math.max(0,total-all.length);
    all.vkDuplicateCount=duplicateCount;
    return all;
   }
   throw Error(method+': загружено '+all.length+' из '+total+'. ВК не отдал следующую страницу.');
  }
  emptySkips=0;
  if(isPlaylists){
   for(const p of batch){
    const key=String(p?.owner_id??params.owner_id??'')+'_'+String(p?.id??'');
    if(seenPlaylists.has(key)){duplicateCount++;continue}
    seenPlaylists.add(key);all.push(p);
   }
  }else all.push(...batch);
  progress?.({method,loaded:all.length,total,params});
  if(all.length>=total){
   if(all.length>total)throw Error(method+': API вернул больше записей, чем ожидалось');
   if(isPlaylists){all.vkExpectedCount=total;all.vkMissingCount=0;all.vkDuplicateCount=duplicateCount}
   return all;
  }
  // Advance by the items *actually delivered*, not by requested count.
  // Otherwise a 14-item response with count=16 wrongly aborts the import.
  offset+=batch.length;
 }
 throw Error(method+': превышен безопасный предел пагинации, импорт не выполнен.');
}
async function repairMissingTracks(items,request,stop=()=>false){
 const candidates=new Map();
 for(const [index,item] of items.entries()){
  if(track(item))continue;
  const payload=item?.audio&&typeof item.audio==='object'?item.audio:item;
  const id=String(payload?.id??''),owner=String(payload?.owner_id??'');
  if(/^\d{1,15}$/.test(id)&&/^-?\d{1,15}$/.test(owner)){
   const key=owner+'_'+id;
   if(!candidates.has(key))candidates.set(key,[]);
   candidates.get(key).push(index);
  }
 }
 const ids=[...candidates.keys()];
 for(let offset=0;offset<ids.length;offset+=20){
  if(stop())throw Error('Загрузка ВК остановлена. Сохранённые списки не изменены.');
  try{
   const response=await request('audio.getById',{audios:ids.slice(offset,offset+20).join(',')});
   const returned=response?.response;
   if(!Array.isArray(returned))continue;
   for(const t of returned){
    if(!track(t))continue;
    const key=String(t.owner_id)+'_'+String(t.id);
    for(const position of candidates.get(key)||[])items[position]=t;
   }
  }catch(_error){
   // audio.getById might be restricted for this token. Missing entries
   // remain flagged; never block the rest of the collection.
  }
 }
 return items;
}
async function recoverPlaylistSlots(lists,expected,ownerId,request,progress,stop){
 // A default getPlaylists response can report 16 yet expose 14.
 // As a final bounded read-only attempt, request individual positions.
 // Restrict this expensive probe to small collections and small deficits.
 const report={requested:0,added:0,rejected:0};
 if(!Number.isSafeInteger(expected)||expected>30||expected<1||expected-lists.length>5)return report;
 const known=new Set(lists.map(p=>String(p.owner_id??ownerId)+'_'+String(p.id)));
 for(let offset=0;offset<expected&&lists.length<expected;offset++){
  if(stop())throw Error('Загрузка ВК остановлена. Сохранённые списки не изменены.');
  // Keep under ~3 requests/s and stop immediately if VK enforces a rate limit.
  if(offset>0)await new Promise(resolve=>setTimeout(resolve,380));
  report.requested++;
  try{
   const response=await request('audio.getPlaylists',{owner_id:ownerId,offset,count:1});
   if(!Array.isArray(response?.response?.items)){report.rejected++;break}
   for(const playlist of response.response.items){
    if(!playlist||!Number.isSafeInteger(Number(playlist.id)))continue;
    const key=String(playlist.owner_id??ownerId)+'_'+String(playlist.id);
    if(known.has(key))continue;
    known.add(key);lists.push(playlist);report.added++;
   }
  }catch(err){
   report.rejected++;
   if(/VK API (?:6|29):|too many requests|flood control/i.test(String(err?.message||err)))break;
  }
  progress?.({method:'playlists-probe',loaded:lists.length,total:expected,offset:offset+1});
 }
 return report;
}
// Offline second pass: audio missing title/artist may still have VK IDs,
// and the same audio in a different collection can supply its metadata.
function audioIdentity(t){
 const payload=t?.audio&&typeof t.audio==='object'?t.audio:t;
 const owner=String(payload?.owner_id??''),id=String(payload?.id??'');
 return /^-?\d{1,15}$/.test(owner)&&/^\d{1,15}$/.test(id)?owner+'_'+id:'';
}
function recoverFromCollections(rawGroups){
 const known=new Map();
 for(const entry of rawGroups){
  for(const item of entry.items){
   const key=audioIdentity(item),meta=track(item);
   if(key&&meta&&!known.has(key))known.set(key,meta);
  }
 }
 let restored=0;
 for(const entry of rawGroups){
  let improved=0;
  for(let i=0;i<entry.items.length;i++){
   if(track(entry.items[i]))continue;
   const key=audioIdentity(entry.items[i]),meta=known.get(key);
   if(!meta)continue;
   const original=entry.items[i];
   entry.items[i]=original?.audio&&typeof original.audio==='object'
    ?{...original,audio:{...original.audio,...meta}}
    :{...original,...meta};
   improved++;
  }
  if(improved){
   const fresh=group(entry.list.name,entry.list.id,entry.items,entry.list.kind);
   entry.list.tracks=fresh.tracks;
   entry.list.totalCount=fresh.totalCount;
   entry.list.unavailableCount=fresh.unavailableCount;
   entry.list.missingTracks=fresh.missingTracks;
   entry.list.recoveredFromCollection=improved;
   restored+=improved;
  }
 }
 return restored;
}
function playlistCategory(playlist,match,filterSets){
 const declared=String(playlist?.type||'').toLocaleLowerCase('en');
 if(playlist?.is_album===true||declared==='album'||declared==='music_album')return 'album';
 if(declared==='playlist'||declared==='user_playlist')return 'playlist';
 const albums=filterSets.albums?.has(match);
 const owned=filterSets.owned?.has(match);
 const followed=filterSets.followed?.has(match);
 // Some VK clients silently ignore a filters parameter. A strict album-only
 // match is useful; an item present in all three is ambiguous.
 if(albums&&!(owned||followed))return 'album';
 if(!albums&&(owned||followed))return 'playlist';
 return 'collection';
}
async function load(source,request,progress,stop=()=>false,ownerId=null){
 if(!['liked','playlists','all'].includes(source))throw Error('Неизвестный источник ВК');
 let resolvedOwner=String(ownerId??'');
 if(source!=='liked'&&!/^[1-9]\d{0,14}$/.test(resolvedOwner)){
  // Compatibility with an older cached app.js: resolve the owner inside the
  // library too, rather than sending an undefined owner_id to audio.getPlaylists.
  const data=await request('users.get',{});
  resolvedOwner=String(data?.response?.[0]?.id??data?.response?.id??'');
  if(!/^[1-9]\d{0,14}$/.test(resolvedOwner))
   throw Error('VK users.get не вернул ID аккаунта. Обнови страницу приложения и повтори подключение VK Music.');
 }
 const out=[],rawGroups=[];
 if(source==='liked'||source==='all'){
  const results=await pages('audio.get',{},request,progress,stop);
  await repairMissingTracks(results,request,stop);
  const liked=group('Мои аудиозаписи ВК','vk-liked',results,'liked');
  out.push(liked);rawGroups.push({list:liked,items:results});
 }
 if(source==='playlists'||source==='all'){
  const lists=await pages('audio.getPlaylists',{owner_id:resolvedOwner},request,progress,stop);
  const expected=lists.vkExpectedCount??lists.length;
  const originalCount=lists.length;
  // VK app shows separate "Мои альбомы" and "Мои плейлисты".
  // Compare documented filter sets, not title heuristics.
  const makeKey=p=>String(p.owner_id??resolvedOwner)+'_'+String(p.id);
  const known=new Set(lists.map(makeKey));
  const filterSets={},filterCounts={};
  for(const filters of ['owned','followed','albums']){
   if(stop())throw Error('Загрузка ВК остановлена. Сохранённые списки не изменены.');
   try{
    const filtered=await pages('audio.getPlaylists',{owner_id:resolvedOwner,filters},request,progress,stop);
    const ids=new Set(filtered.filter(p=>p&&Number.isSafeInteger(Number(p.id))).map(makeKey));
    filterSets[filters]=ids;
    filterCounts[filters]={received:filtered.length,reported:filtered.vkExpectedCount??filtered.length};
    for(const p of filtered){
     if(!p||!Number.isSafeInteger(Number(p.id)))continue;
     const key=makeKey(p);
     if(known.has(key))continue;
     known.add(key);lists.push(p);
    }
   }catch(_error){
    // Classification is best-effort; never discard a valid playlist.
   }
  }
  const initialKeys=new Set(lists.map(makeKey));
  // Only complete, genuinely narrower filter results can classify groups.
  // VK sometimes ignores filters or returns partial filtered pages.
  const classifier={};
  for(const [filter,ids] of Object.entries(filterSets)){
   const counts=filterCounts[filter];
   if(ids.size>0&&ids.size<initialKeys.size&&counts.received===counts.reported)
    classifier[filter]=ids;
  }
  const effective=Object.keys(classifier).length>0;
  const probe=lists.length<expected
   ?await recoverPlaylistSlots(lists,expected,resolvedOwner,request,progress,stop)
   :{requested:0,added:0,rejected:0};
  if(lists.length<expected){
   out.vkWarnings=['Метод ВК сообщил о '+expected+' музыкальных подборках, но вернул '+lists.length+
    ' даже после проверки категорий'+(probe.requested?' и '+probe.requested+' отдельных позиций':'')+
    '. Разница в '+(expected-lists.length)+
    ' позиции не обязательно означает столько же недостающих пользовательских плейлистов. Полученные подборки сохранены.'];
  }
  progress?.({method:'playlists-discovered',loaded:lists.length,total:expected,originalCount});
  const ids=new Set();
  for(const [index,p] of lists.entries()){
   const owner=Number(p.owner_id??resolvedOwner),id=Number(p.id);
   if(!Number.isSafeInteger(owner)||!Number.isSafeInteger(id)||id<0)
    throw Error('Плейлист №'+(index+1)+': ВК не вернул owner_id или id');
   const key='vk-'+owner+'-'+id;
   if(ids.has(key))throw Error('ВК повторил плейлист '+key);ids.add(key);
   const songs=await pages('audio.get',{owner_id:owner,album_id:id},request,progress,stop);
   await repairMissingTracks(songs,request,stop);
   const category=playlistCategory(p,makeKey(p),classifier);
   const entry=group(p.title||'Подборка '+(index+1),key,songs,category);
   const declared=String(p.type||'').toLowerCase();
   entry.categoryConfidence=category==='collection'?'unknown':
    (p.is_album===true||['album','music_album','playlist','user_playlist'].includes(declared))?'declared':'filtered';
   out.push(entry);rawGroups.push({list:entry,items:songs});
   progress?.({method:'playlist-complete',index:index+1,playlists:lists.length,name:p.title||'Подборка',loaded:songs.length});
  }
  const first=out.find(x=>x.kind!=='liked');
  if(first){
   if(out.vkWarnings?.length)first.vkCollectionWarning=out.vkWarnings[0];
   // Array metadata is not serialized by JSON.stringify: persist here.
   // No VK user ID, playlist ID, access token or audio URL.
   first.vkCollectionAudit={
    apiReported:expected,received:lists.length,initialReceived:originalCount,
    filters:filterCounts,probe,incomplete:lists.length<expected,
    categoryCounts:{
     albums:out.filter(x=>x.kind==='album').length,
     playlists:out.filter(x=>x.kind==='playlist').length,
     unidentified:out.filter(x=>x.kind==='collection').length
    }
   };
  }
  out.vkCategories={
   albums:out.filter(x=>x.kind==='album').length,
   playlists:out.filter(x=>x.kind==='playlist').length,
   unidentified:out.filter(x=>x.kind==='collection').length,
   apiCount:expected,received:lists.length,filtersEffective:effective
  };
 }
 // Raw audio IDs stay in memory only; returned lists retain their playlist IDs for stable updates.
 out.vkRestoredFromOtherLists=recoverFromCollections(rawGroups);
 return out;
}
// Recovery path for a specific playlist or album missed by bulk listing.
// The share URL / access key stays in memory; only title, counts and tracks
// (without URLs) are included in the returned persistent group.
function parseSharedUrl(value){
 const raw=String(value??'').trim();
 if(!raw||raw.length>600)throw Error('Вставь ссылку на плейлист или альбом ВК');
 let url;
 try{url=new URL(/^https?:\/\//i.test(raw)?raw:'https://'+raw)}catch{
  throw Error('Неправильная ссылка ВК');
 }
 if(url.protocol!=='https:'||url.username||url.password||
  !['vk.com','m.vk.com'].includes(url.hostname.toLowerCase()))
  throw Error('Нужна HTTPS-ссылка на vk.com или m.vk.com');
 const match=url.pathname.match(/^\/music\/(playlist|album)\/(-?\d{1,15})_(\d{1,15})(?:_([A-Za-z0-9_-]{1,128}))?\/?$/);
 if(!match)throw Error('Ссылка должна иметь вид vk.com/music/playlist/owner_id_accesskey или vk.com/music/album/owner_id_accesskey');
 const owner=Number(match[2]),id=Number(match[3]);
 if(!Number.isSafeInteger(owner)||!Number.isSafeInteger(id)||id<1||owner===0)
  throw Error('В ссылке некорректный ID подборки');
 return {ownerId:owner,playlistId:id,accessKey:match[4]||'',kind:match[1]};
}
async function loadShared(url,title,request,progress,stop=()=>false){
 const ref=parseSharedUrl(url);
 let name=clean(title);
 if(!name){
  try{
   const details=await request('audio.getPlaylistById',{
    owner_id:ref.ownerId,playlist_id:ref.playlistId,access_key:ref.accessKey
   });
   const payload=details?.response?.playlist||details?.response?.items?.[0]||details?.response;
   name=clean(payload?.title||'');
  }catch(_error){
   // Not every client token has access to metadata; audio.get may still work.
  }
 }
 const items=await pages('audio.get',{
  owner_id:ref.ownerId,album_id:ref.playlistId,access_key:ref.accessKey
 },request,progress,stop);
 await repairMissingTracks(items,request,stop);
 const result=group(name||'Подборка ВК '+ref.playlistId,
  'vk-'+ref.ownerId+'-'+ref.playlistId,items,ref.kind);
 result.importedFromLink=true;
 result.categoryConfidence='link';
 return result;
}
root.MusicBridgeLibrary=Object.freeze({plan,load,pages,collectionLabel,playlistCategory,parseSharedUrl,loadShared});
})(typeof window==='undefined'?globalThis:window);
