/* Pure, token-free VK import and transfer planning helpers. */
(function(root){
'use strict';
const normal=v=>String(v??'').normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
const clean=v=>String(v??'').trim().slice(0,180);
function track(t){
 if(!t||typeof t!=='object')return null;
 const artist=clean(t.artist||t.performer),title=clean(t.title||t.name);
 if(!artist||!title)return null;
 return {artist,title};
}
function group(name,id,items,kind='playlist'){
 const tracks=items.map(track);
 const invalid=tracks.findIndex(x=>!x);
 if(invalid>=0)throw Error('VK '+(name||id)+': отсутствуют метаданные трека №'+(invalid+1)+'. Неполный список не будет сохранён.');
 return {name:clean(name)||'Без названия',id,source:'vk',kind,selected:true,tracks};
}
function uniqueKey(t){return normal(t.artist)+'\u0000'+normal(t.title);}
function plan(lists,mode){
 if(!['likes','one','separate'].includes(mode))throw Error('Неизвестное назначение переноса');
 const chosen=lists.filter(g=>g.selected!==false&&g.tracks?.length);
 const seen=new Set(),entries=[],titles=new Map();
 let duplicates=0;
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
 return {entries,sourceCount:chosen.reduce((n,g)=>n+g.tracks.length,0),groups:chosen.length,duplicates,uniqueCount:mode==='separate'?new Set(entries.map(uniqueKey)).size:entries.length};
}
function collectionLabel(source){
 return source==='all'?'Аудиозаписи и плейлисты':source==='playlists'?'Плейлисты ВК':'Мои аудиозаписи';
}
async function pages(method,params,request,progress,stop=()=>false){
 const all=[];let total=null;
 const size=method==='audio.get'?200:100;
 for(let offset=0;offset<=20000;offset+=size){
  if(stop())throw Error('Загрузка ВК остановлена. Сохранённые списки не изменены.');
  const data=await request(method,{...params,count:size,offset});
  const response=data?.response;
  if(!response||!Array.isArray(response.items)||response.count===undefined||response.count===null||!Number.isSafeInteger(Number(response.count))||Number(response.count)<0)
   throw Error(method+': ВК вернул неожиданный формат данных');
  if(total===null)total=Number(response.count);
  if(Number(response.count)!==total)throw Error(method+': количество изменилось во время загрузки. Повтори импорт.');
  all.push(...response.items);
  progress?.({method,loaded:all.length,total,params});
  if(all.length>=total){
   if(all.length>total)throw Error(method+': API вернул больше записей, чем ожидалось');
   return all;
  }
  if(!response.items.length||response.items.length<size)
   throw Error(method+': загружено '+all.length+' из '+total+'. ВК не отдал следующую страницу.');
 }
 throw Error(method+': превышен безопасный предел пагинации, импорт не выполнен.');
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
 const out=[];
 if(source==='liked'||source==='all'){
  const results=await pages('audio.get',{},request,progress,stop);
  out.push(group('Мои аудиозаписи ВК','vk-liked',results,'liked'));
 }
 if(source==='playlists'||source==='all'){
  const lists=await pages('audio.getPlaylists',{owner_id:resolvedOwner},request,progress,stop);
  const ids=new Set();
  for(const [index,p] of lists.entries()){
   const owner=Number(p.owner_id??resolvedOwner),id=Number(p.id);
   if(!Number.isSafeInteger(owner)||!Number.isSafeInteger(id)||id<0)
    throw Error('Плейлист №'+(index+1)+': ВК не вернул owner_id или id');
   const key='vk-'+owner+'-'+id;
   if(ids.has(key))throw Error('ВК повторил плейлист '+key);ids.add(key);
   const songs=await pages('audio.get',{owner_id:owner,album_id:id},request,progress,stop);
   out.push(group(p.title||'Плейлист '+(index+1),key,songs,'playlist'));
   progress?.({method:'playlist-complete',index:index+1,playlists:lists.length,name:p.title||'Плейлист',loaded:songs.length});
  }
 }
 return out;
}
root.MusicBridgeLibrary=Object.freeze({plan,load,pages,collectionLabel});
})(typeof window==='undefined'?globalThis:window);
