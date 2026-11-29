/* Local-only metadata reader for VK exports (no token, no uploads). */
(function(root) {
 'use strict';
 function str(v) { return typeof v==='string' ? v.trim() : ''; }
 function validTrack(track) {
   return track && typeof track==='object' && str(track.artist||track.performer)
     && str(track.title||track.name);
 }
 function parseVktify(data) {
   if(data?.schema_version!==1||!Array.isArray(data.tracks))
     throw Error('Формат vktify не распознан');
   if(data.complete!==true)throw Error('Выгрузка ВК неполная (complete: false). Сначала завершите сбор треков на сайте ВК.');
   const expected=data.expected_count;
   if(!Number.isSafeInteger(expected)||expected<1)throw Error('Выгрузка vktify не содержит корректное ожидаемое количество');
   if(data.tracks.length!==expected)throw Error('Выгрузка неполная: найдено '+data.tracks.length+' из '+expected+' треков');
   const ids=new Set();
   for(const [i,t] of data.tracks.entries()) {
     if(!validTrack(t))throw Error('Не распознаны исполнитель или название трека №'+(i+1));
     if(!str(t.source_id))throw Error('Выгрузка не содержит source_id для трека №'+(i+1));
     if(ids.has(t.source_id))throw Error('В выгрузке повторяется source_id '+t.source_id+' (проверь полноту коллекции)');
     ids.add(t.source_id);
   }
   return {kind:'vktify',lists:[{name:'Мои аудиозаписи ВК',tracks:data.tracks.map(t=>({
     artist:str(t.artist),title:str(t.title),source_id:str(t.source_id),duration_ms:t.duration_ms??null
   }))}],expectedCount:expected};
 }
 function parse(text) {
   const data=JSON.parse(text);
   if(data && typeof data==='object' && (data.schema_version===1||data.source==='synthetic-example'))return parseVktify(data);
   if(data && typeof data==='object' && data.complete===false)throw Error('Файл сообщает о неполной выгрузке (complete: false).');
   if(Array.isArray(data?.playlists)){
      const lists=data.playlists.map((g,i)=>({
        name:str(g.name||g.title)||'Плейлист '+(i+1),
        tracks:Array.isArray(g.tracks)?g.tracks:[]
      }));
      if(lists.some(g=>g.tracks.some(t=>!validTrack(t))))throw Error('Один из плейлистов содержит запись без исполнителя или названия');
      return {kind:'playlists',lists};
   }
   if(Array.isArray(data?.tracks)||Array.isArray(data)){
      const list=Array.isArray(data)?data:data.tracks;
      if(list.some(t=>!validTrack(t)))throw Error('Список содержит записи без исполнителя или названия');
      if(Number.isSafeInteger(data.expected_count)&&list.length!==data.expected_count)throw Error('Количество песен не совпадает с expected_count');
      return {kind:'tracks',lists:[{name:str(data.name)||'Мои треки',tracks:list}]};
   }
   throw Error('JSON не распознан. Нужен формат vktify, массив треков или {playlists: [...]}');
 }
 root.MusicBridgeVKExport=Object.freeze({parse});
})(typeof window==='undefined'?globalThis:window);
