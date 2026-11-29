/* Music Bridge: browser UI. OAuth tokens stay in sessionStorage, not in GitHub. */
(()=>{'use strict';
const $=s=>document.querySelector(s),$$=s=>Array.from(document.querySelectorAll(s));
const PREFIX='music-bridge-v2',FLOW=PREFIX+'-vk-flow',DEFAULT_VK_APP_ID='54930018',DEFAULT_API_URL='https://vk-yandex-music-transfer.djoker100500.workers.dev';
function read(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
const s={
 config:read(PREFIX+'-config',{vkAppId:DEFAULT_VK_APP_ID,apiUrl:DEFAULT_API_URL}),
 lists:read(PREFIX+'-lists',[]),
 cache:read(PREFIX+'-cache',{}),
 map:read(PREFIX+'-map',{}),
 source:'liked',dest:'likes',running:false,stop:false,authCancel:false,report:[],
 vkToken:sessionStorage.getItem(PREFIX+'-vk-token')||'',
 vkMusicToken:'', // only in memory; never persist
 yaToken:sessionStorage.getItem(PREFIX+'-ya-token')||'',
 vkName:sessionStorage.getItem(PREFIX+'-vk-name')||'',
 yaName:sessionStorage.getItem(PREFIX+'-ya-name')||'',
 yaUid:sessionStorage.getItem(PREFIX+'-ya-uid')||''
};
// Preserve custom settings, but migrate earlier visitors with blank connection fields.
if(!String(s.config.vkAppId||'').trim())s.config.vkAppId=DEFAULT_VK_APP_ID;
if(!String(s.config.apiUrl||'').trim())s.config.apiUrl=DEFAULT_API_URL;
const persist=()=>{localStorage.setItem(PREFIX+'-lists',JSON.stringify(s.lists));localStorage.setItem(PREFIX+'-cache',JSON.stringify(s.cache));localStorage.setItem(PREFIX+'-map',JSON.stringify(s.map))};
const sleep=ms=>new Promise(ok=>setTimeout(ok,ms));
const error=e=>String(e&&e.message||e||'Неизвестная ошибка').slice(0,350);
const norm=v=>String(v||'').normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
const clean=v=>String(v||'').trim().slice(0,180);
function toast(text){let el=$('#toast');el.textContent=text;el.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove('show'),6200)}
function updateAuth(){
 $('#vk-status').textContent=s.vkToken?'VK ID: вход выполнен'+(s.vkName?' · '+s.vkName:'')+' · доступ к музыке не подтверждён':'Не подключён';
 $('#ya-status').textContent=s.yaToken?'Подключена'+(s.yaName?' · '+s.yaName:''):'Не подключена';
 for(const p of ['vk','ya']){$('#'+p+'-connect').hidden=!!s[p+'Token'];$('#'+p+'-disconnect').hidden=!s[p+'Token']}
 const vkSetupHint=$('#vk-setup-hint');if(vkSetupHint)vkSetupHint.hidden=Number.isSafeInteger(Number(s.config.vkAppId))&&Number(s.config.vkAppId)>0;
}
function updateLists(){
 const root=$('#playlist-list');root.replaceChildren();
 $('#playlist-count').textContent=String(s.lists.length);
 $('#track-count').textContent=s.lists.filter(x=>x.selected!==false).reduce((n,x)=>n+x.tracks.length,0).toLocaleString('ru');
 if(!s.lists.length){const e=document.createElement('p');e.className='empty';e.textContent='Список пуст. Получи музыку ВК или загрузи TXT, CSV, JSON.';root.append(e);return}
 for(const item of s.lists){
   const div=document.createElement('div');div.className='listitem';const label=document.createElement('label');
   const check=document.createElement('input');check.type='checkbox';check.checked=item.selected!==false;
   check.addEventListener('change',()=>{item.selected=check.checked;persist();updateLists()});
   const desc=document.createElement('span');const strong=document.createElement('strong');strong.textContent=item.name;
   const count=document.createElement('small');count.textContent=item.tracks.length+' композиций · '+(item.source==='vk'?'ВКонтакте':'Файл');
   desc.append(strong,count);label.append(check,desc);div.append(label);root.append(div);
 }
}
function setRunning(value){s.running=value;$('#preview').disabled=value;$('#transfer-start').disabled=value;$('#transfer-stop').hidden=!value}
function progress(n,total,title){$('#progress-box').hidden=false;$('#progress-title').textContent=title;$('#progress-value').textContent=n+' / '+total;$('#progress-fill').style.width=Math.round(100*n/Math.max(total,1))+'%'}
async function api(route,body={},token=''){
 const base=s.config.apiUrl.replace(/\/+$/,'');
 if(!/^https:\/\//i.test(base)&&!/^http:\/\/localhost(?::\d+)?$/i.test(base))throw Error('Укажи HTTPS-адрес Worker в настройках');
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),35000);
 try{
  const r=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json',...(token?{'Authorization':'Bearer '+token}:{})},body:JSON.stringify(body),cache:'no-store',signal:ctrl.signal});
  const data=await r.json().catch(()=>null);
  if(!r.ok||!data||data.error)throw Error(data?.error||'API HTTP '+r.status);
  return data;
 }finally{clearTimeout(timer)}
}
async function connectVK(){
 const id=Number(s.config.vkAppId);
 if(!Number.isSafeInteger(id)||id<1){$('#settings-details').open=true;$('#settings-details').scrollIntoView({behavior:'smooth',block:'start'});toast('Создай приложение VK ID и скопируй его App ID по инструкции ниже');return}
 const SDK=window.VKIDSDK||window.VKID;if(!SDK){toast('Не загрузился официальный VK ID SDK');return}
 const state=crypto.randomUUID().replace(/-/g,'');
 const random=new Uint8Array(32);crypto.getRandomValues(random);const verifier=Array.from(random,x=>x.toString(16).padStart(2,'0')).join('');
 sessionStorage.setItem(FLOW,JSON.stringify({state,verifier,id,created:Date.now()}));
 try{SDK.Config.init({app:id,redirectUrl:location.origin+location.pathname,codeVerifier:verifier,state,scope:''});await SDK.Auth.login()}
 catch(e){toast('ВК: '+error(e))}
}
async function vkCallback(){
 const url=new URL(location.href);let params=url.searchParams;
 if(!params.has('code')&&url.hash.includes('code='))params=new URLSearchParams(url.hash.slice(1));
 const code=params.get('code'),deviceId=params.get('device_id');
 if(!code)return;
 history.replaceState(null,'',location.origin+location.pathname);
 const flow=JSON.parse(sessionStorage.getItem(FLOW)||'null');sessionStorage.removeItem(FLOW);
 if(!flow||Date.now()-flow.created>600000||!deviceId){toast('VK ID: неполный или устаревший ответ авторизации');return}
 if(params.get('state')!==flow.state){toast('VK ID: OAuth state не совпадает');return}
 try{
   const SDK=window.VKIDSDK||window.VKID;if(!SDK)throw Error('SDK не загрузился');
   SDK.Config.init({app:flow.id,redirectUrl:location.origin+location.pathname,codeVerifier:flow.verifier,state:flow.state,scope:''});
   const auth=await SDK.Auth.exchangeCode(code,deviceId,flow.verifier);
   if(!auth?.access_token)throw Error('Не получен access_token');
   s.vkToken=auth.access_token;sessionStorage.setItem(PREFIX+'-vk-token',auth.access_token);
   const u=await SDK.Auth.userInfo(auth.access_token).catch(()=>null);
   s.vkName=clean([u?.user?.first_name,u?.user?.last_name].filter(Boolean).join(' '));
   sessionStorage.setItem(PREFIX+'-vk-name',s.vkName);updateAuth();toast('VK ID: вход выполнен. Доступ к аудиозаписям ещё не подтверждён.');
 }catch(e){toast('VK ID: '+error(e))}
}
async function connectYA(){
 if(!s.config.apiUrl){$('#settings-details').open=true;toast('Нужно настроить URL Worker');return}
 s.authCancel=false;
 try{
  const c=await api('/yandex/device/start');
  const code=c.user_code,url=new URL(c.verification_url);
  if(!code||url.protocol!=='https:'||!['oauth.yandex.ru','oauth.yandex.com'].includes(url.hostname))throw Error('Неправильный OAuth ответ Яндекса');
  $('#auth-code').textContent=code;$('#auth-url').href=url.href;$('#authbox').hidden=false;
  const until=Date.now()+Math.min(Number(c.expires_in||600),600)*1000;
  while(Date.now()<until&&!s.authCancel){
    await sleep(Math.max(Number(c.interval||5)*1000,3000));
    if(s.authCancel)break;
    const t=await api('/yandex/device/poll',{device_code:c.device_code});
    if(t.pending)continue;
    if(!t.access_token)throw Error('OAuth-токен не выдан');
    const status=await api('/yandex/status',{},t.access_token);
    if(!status.account?.uid)throw Error('Яндекс не вернул UID');
    s.yaToken=t.access_token;s.yaUid=String(status.account.uid);s.yaName=clean(status.account.displayName||status.account.login||'');
    sessionStorage.setItem(PREFIX+'-ya-token',s.yaToken);sessionStorage.setItem(PREFIX+'-ya-uid',s.yaUid);sessionStorage.setItem(PREFIX+'-ya-name',s.yaName);
    updateAuth();toast('Яндекс подключён');return;
  }
  if(!s.authCancel)throw Error('Время авторизации истекло');
 }catch(e){toast('Яндекс: '+error(e))}
 finally{$('#authbox').hidden=true}
}
function item(artist,title){return {artist:clean(artist),title:clean(title)}}
function group(name,id,tracks,source){return {name:clean(name)||'Без названия',id,source,selected:true,tracks:tracks.filter(t=>t.artist&&t.title)}}
async function pagedVK(method,params){
 if(!window.MusicBridgeVK)throw Error('Модуль прямых запросов ВК не загрузился. Обнови страницу.');
 const out=[];let total=0;
 for(let offset=0,n=0;n<90&&!s.stop;n++){
  const count=method==='audio.get'?200:100;
  const data=await window.MusicBridgeVK.request(method,{...params,count,offset},s.vkMusicToken||s.vkToken);
  const res=data.response||{},batch=res.items||[];out.push(...batch);total=Number(res.count)||out.length;
  $('#library-hint').textContent='ВК: '+out.length+' из '+total;
  if(batch.length<count||out.length>=total)break;
  offset+=batch.length;await sleep(250);
 }
 return out;
}
async function loadVK(){
 if(!s.vkMusicToken&&!s.vkToken){toast('Сначала подключи VK Music или войди через VK ID');return}
 s.stop=false;$('#vk-load').disabled=true;
 try{
  const found=[];
  if(s.source==='liked'||s.source==='all'){const a=await pagedVK('audio.get',{});found.push(group('Мои аудиозаписи','vk-liked',a.map(t=>item(t.artist,t.title)),'vk'))}
  if(s.source==='playlists'||s.source==='all'){
    const lists=await pagedVK('audio.getPlaylists',{});
    for(const l of lists){
      const tracks=await pagedVK('audio.get',{owner_id:l.owner_id,album_id:l.id});
      found.push(group(l.title||'Плейлист', 'vk-'+l.owner_id+'-'+l.id,tracks.map(t=>item(t.artist,t.title)),'vk'))
    }
  }
  if(!found.some(x=>x.tracks.length))throw Error('ВК не вернул аудиозаписи (возможен запрет Audio API)');
  for(const g of found.filter(x=>x.tracks.length)){
   const index=s.lists.findIndex(x=>x.id===g.id);
   if(index>=0)s.lists[index]=g;else s.lists.push(g);
  }
  persist();updateLists();$('#vk-blocked').hidden=true;$('#library-hint').textContent='Загружено из ВК';toast('Музыка ВК загружена');
 }catch(e){
   const message=error(e),unknown=/VK API 3:|Unknown method passed/i.test(message),
     ip=/another ip address/i.test(message),
     permission=/VK API (?:7|15|27|28|1051)|permission|access denied/i.test(message);
   $('#library-hint').textContent='Ответ VK API: '+message;
   $('#vk-blocked').hidden=false;
   $('#vk-reconnect').hidden=unknown;
   $('#vk-export-guide').hidden=!unknown;
   $('#vk-blocked-title').textContent=unknown?'VK API не предоставляет музыкальный метод':ip?'VK ID-токен отклонён музыкальным API':permission?'Нет доступа к музыкальному API ВК':'Музыку из ВК получить не удалось';
   $('#vk-blocked-message').textContent=unknown
     ?(s.vkMusicToken?'ВК ответил «Unknown method passed» даже с выбранным токеном VK Music. Этот способ на данном аккаунте пока не дал доступа к audio.get.':'VK ID вернул ошибку 3. Попробуй отдельное подключение VK Music в первом блоке страницы — у него другой OAuth-клиент и запрашивается право audio.')
     :ip?'ВК вернул ошибку IP даже при прямом запросе с устройства. Это может быть ограничением типа токена VK ID. Повторный вход не гарантирует доступ к audio.get.'
     :permission?'ВК не разрешил вызов музыкального метода. Вход через VK ID не предоставляет автоматически право читать аудиозаписи.':'Ошибка VK API: '+message;
   toast(unknown?'VK Audio API недоступен для этого приложения. Открой инструкцию по выгрузке.':'ВК не предоставил доступ. Причина указана ниже.');
 }
 finally{$('#vk-load').disabled=false}
}
function parseCSVrow(text,delimiter){
 const parts=[];let v='',q=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(q&&text[i+1]==='"'){v+='"';i++}else q=!q}else if(c===delimiter&&!q){parts.push(v.trim());v=''}else v+=c}
 parts.push(v.trim());return parts;
}
function parseInput(text,name){
 if(name.toLowerCase().endsWith('.json')){
  if(!window.MusicBridgeVKExport)throw Error('Не загрузился обработчик экспорта ВК. Обнови страницу.');
  const parsed=window.MusicBridgeVKExport.parse(text);
  const prefix=parsed.kind==='vktify'?'vktify-v1-'+parsed.expectedCount:'file-'+Date.now();
  return parsed.lists.map((p,i)=>group(p.name,prefix+'-'+i,p.tracks.map(t=>item(t.artist||t.performer,t.title||t.name)),'file'));
 }
 const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(name.toLowerCase().endsWith('.csv')){
  const separator=lines[0]?.includes(';')?';':',';
  const rows=lines.map(line=>parseCSVrow(line,separator)),keys=(rows.shift()||[]).map(norm);
  const ai=keys.findIndex(x=>['artist','исполнитель','артист'].includes(x)),ti=keys.findIndex(x=>['title','название','трек'].includes(x)),pi=keys.findIndex(x=>['playlist','плейлист'].includes(x));
  if(ai<0||ti<0)throw Error('CSV: требуются столбцы artist,title или Исполнитель,Название');
  const sets=new Map();
  for(const row of rows){const label=clean(pi<0?name:row[pi]||name),track=item(row[ai],row[ti]);if(!track.artist||!track.title)continue;if(!sets.has(label))sets.set(label,[]);sets.get(label).push(track)}
  return Array.from(sets,([label,tracks],i)=>group(label,'file-'+Date.now()+'-'+i,tracks,'file'));
 }
 return [group(name,'file-'+Date.now(),lines.map(line=>{const m=line.match(/^(.+?)\s+[-–—]\s+(.+)$/);return m?item(m[1],m[2]):item('','')}),'file')];
}
async function importFiles(files){
 try{
  let total=0;
  for(const file of files){
   if(file.size>8*1024*1024)throw Error('Файл больше 8 МБ: '+file.name);
   const groups=parseInput(await file.text(),file.name).filter(g=>g.tracks.length);
   if(!groups.length)throw Error('Нет распознанных аудиозаписей в '+file.name);
   for(const g of groups){
    const existing=s.lists.findIndex(old=>old.id===g.id);
    if(existing>=0)s.lists[existing]=g;else s.lists.push(g);
    total+=g.tracks.length;
   }
  }
  persist();updateLists();toast('Импортировано '+total+' песен. Проверь счётчик и первые треки.');
 }catch(e){toast('Импорт: '+error(e))}
}
const selected=()=>s.lists.filter(x=>x.selected!==false).flatMap(g=>g.tracks.map(t=>({...t,listName:g.name})));
function matchFound(song,data){
 const a=data?.tracks?.results||[];
 if(!Array.isArray(a))return {status:'missing'};
 const exact=a.filter(x=>norm(x.title)===norm(song.title)&&Array.isArray(x.artists)&&x.artists.some(y=>norm(y.name)===norm(song.artist)));
 if(exact.length!==1)return {status:exact.length?'ambiguous':'missing'};
 return {status:'matched',id:exact[0].id,albumId:exact[0].albums?.[0]?.id||null};
}
async function findTrack(song){
 const key=norm(song.artist)+'|'+norm(song.title);
 if(s.cache['match:'+key])return s.cache['match:'+key];
 const result=matchFound(song,await api('/yandex/search',{query:song.artist+' '+song.title},s.yaToken));
 s.cache['match:'+key]=result;persist();return result;
}
async function playlist(name){
 const key=s.yaUid+'|'+norm(name);
 if(s.map[key])return s.map[key];
 const created=await api('/yandex/playlist/create',{title:name},s.yaToken);
 s.map[key]=created.kind;persist();return created.kind;
}
function showReport(){
 const div=$('#report');div.replaceChildren();
 for(const item of s.report.slice(-100)){
  const p=document.createElement('p');p.className=item.status==='error'?'failed':item.status==='added'?'success':'';
  p.textContent=item.artist+' — '+item.title+' · '+item.status+' · '+item.details;div.append(p);
 }
 $('#report-download').hidden=!s.report.length;
}
async function transfer(preview){
 if(s.running)return;if(!s.yaToken){toast('Сначала подключи Яндекс Музыку');return}
 const tracks=selected();if(!tracks.length){toast('Сначала выбери музыку');return}
 if(!preview&&!confirm('Перенести '+tracks.length+' композиций в Яндекс Музыку?'))return;
 const list=preview?tracks.slice(0,20):tracks;s.report=[];s.stop=false;setRunning(true);
 try{
  let i=0;
  for(const t of list){
   if(s.stop)break;
   let status='error',details='';
   try{
    const m=await findTrack(t);
    if(m.status!=='matched'){status=m.status;details='Нет однозначного совпадения'}
    else if(preview){status='matched';details='ID '+m.id+', без изменений'}
    else{
     const name=s.dest==='likes'?'likes':s.dest==='one'?(clean($('#playlist-title').value)||'Музыка из ВК'):t.listName;
     const key='done:'+s.yaUid+'|'+norm(name)+'|'+m.id;
     if(s.cache[key]){status='skipped';details='Уже обработано'}
     else{
      if(s.dest==='likes')await api('/yandex/likes/add',{ids:[m.id]},s.yaToken);
      else{if(!m.albumId)throw Error('Нет album ID для плейлиста');await api('/yandex/playlist/add',{kind:await playlist(name),id:m.id,albumId:m.albumId},s.yaToken)}
      s.cache[key]=true;persist();status='added';details='ID '+m.id;
     }
    }
   }catch(e){details=error(e)}
   s.report.push({...t,status,details});i++;progress(i,list.length,preview?'Проверка совпадений':'Перенос музыки');showReport();
   if(!preview)await sleep(350);
  }
  toast(s.stop?'Остановлено. Прогресс сохранён.':preview?'Проверка завершена. Ничего не добавлено.':'Перенос завершён. Смотри отчёт.');
 }finally{setRunning(false)}
}
function exportReport(){
 const rows=[['Исполнитель','Название','Исходный список','Статус','Комментарий'],...s.report.map(x=>[x.artist,x.title,x.listName,x.status,x.details])];
 const csv='\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\r\n');
 const href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=href;a.download='music-bridge-report.csv';a.click();setTimeout(()=>URL.revokeObjectURL(href),2000);
}
$('#vk-connect').onclick=connectVK;$('#ya-connect').onclick=connectYA;$('#vk-load').onclick=loadVK;
$('#vk-legacy-clipboard').onclick=async()=>{
 try{
  if(!navigator.clipboard?.readText)throw Error('Safari не разрешает читать буфер обмена. Вставь ссылку в поле вручную.');
  const raw=await navigator.clipboard.readText();
  if(!raw.trim())throw Error('Буфер обмена пуст. Сначала скопируй ссылку из официальной страницы ВК.');
  $('#vk-legacy-url').value=raw;
  $('#vk-legacy-test').click();
 }catch(e){$('#vk-legacy-status').textContent='Вставка: '+error(e)}
};
$('#vk-legacy-test').onclick=async()=>{
 const input=$('#vk-legacy-url');
 const raw=input.value;input.value='';
 const button=$('#vk-legacy-test'),status=$('#vk-legacy-status');
 if(!window.MusicBridgeLegacyVK){status.textContent='Модуль VK Music не загрузился. Обнови страницу.';return}
 button.disabled=true;
 s.vkMusicToken='';
 $('#vk-legacy-clear').hidden=true;
 try{
  const parsed=window.MusicBridgeLegacyVK.parseRedirect(raw);
  // The bearer token goes directly to the official VK API, never to our Worker.
  status.textContent='Проверяю доступ к списку музыки…';
  const data=await window.MusicBridgeVK.request('audio.get',{count:1,offset:0},parsed.token);
  const count=Number(data?.response?.count);
  if(!Number.isFinite(count)||!Array.isArray(data?.response?.items))throw Error('ВК вернул неожиданный формат списка');
  s.vkMusicToken=parsed.token;
  status.textContent='Доступ подтверждён: VK API вернул '+count+' песен. Токен будет забыт при закрытии или обновлении страницы.'+(parsed.expiresIn===0?' ВК выдал токен без фиксированного срока действия: после использования можно отозвать его.':'');
  $('#vk-legacy-clear').hidden=false;
  $('#vk-blocked').hidden=true;
  toast('Музыка доступна — нажми «Загрузить песни из ВК»');
 }catch(e){
  status.textContent='Проверка VK Music не прошла: '+error(e)+'. Токен не сохранён.';
  toast('VK Music: '+error(e));
 }finally{button.disabled=false}
};
$('#vk-legacy-clear').onclick=()=>{
 s.vkMusicToken='';
 $('#vk-legacy-url').value='';
 $('#vk-legacy-clear').hidden=true;
 $('#vk-legacy-status').textContent='Токен забыт в этой вкладке. Это не отзыв доступа в ВК — при необходимости отзови его в настройках подключённых приложений.';
 toast('Токен VK Music очищен из памяти вкладки');
};
function clearVKAuth(){s.vkToken='';s.vkName='';sessionStorage.removeItem(PREFIX+'-vk-token');sessionStorage.removeItem(PREFIX+'-vk-name');updateAuth()}
$('#vk-disconnect').onclick=clearVKAuth;
$('#vk-reconnect').onclick=()=>{clearVKAuth();$('#vk-blocked').hidden=true;connectVK()};
$('#vk-import-alt').onclick=()=>{$('#paste-details').open=true;$('#paste-details').scrollIntoView({behavior:'smooth',block:'center'});$('#paste-music').focus()};
$('#ya-disconnect').onclick=()=>{s.yaToken='';s.yaUid='';s.yaName='';for(const p of ['token','uid','name'])sessionStorage.removeItem(PREFIX+'-ya-'+p);updateAuth()};
$('#auth-cancel').onclick=()=>{s.authCancel=true;$('#authbox').hidden=true};
$$('[data-source]').forEach(el=>el.onclick=()=>{s.source=el.dataset.source;$$('[data-source]').forEach(x=>x.classList.toggle('selected',x===el))});
$$('input[name=dest]').forEach(el=>el.onchange=()=>{s.dest=el.value;$('#title-wrap').hidden=s.dest!=='one'});
$('#file-input').onchange=async e=>{await importFiles(Array.from(e.target.files));e.target.value=''};
$('#paste-submit').onclick=()=>{
 const raw=$('#paste-music').value.trim();if(!raw){toast('Сначала вставь список песен');return}
 const all=parseInput(raw,'Скопированные песни.txt').filter(g=>g.tracks.length);
 if(!all.length){toast('Не удалось разобрать список. Формат: Исполнитель — Название, по одному треку на строку');return}
 s.lists.push(...all);persist();updateLists();$('#paste-music').value='';toast('Добавлено '+all.reduce((n,g)=>n+g.tracks.length,0)+' песен из текста');
};
$('#clear-library').onclick=()=>{if(confirm('Очистить список импортированной музыки?')){s.lists=[];persist();updateLists()}};
$('#preview').onclick=()=>transfer(true);$('#transfer-start').onclick=()=>transfer(false);$('#transfer-stop').onclick=()=>s.stop=true;$('#report-download').onclick=exportReport;
$('#app-id').value=s.config.vkAppId;$('#backend-url').value=s.config.apiUrl;
$('#copy-vk-redirect').onclick=async()=>{const url=location.origin+location.pathname;try{await navigator.clipboard.writeText(url);toast('Redirect URL скопирован')}catch{window.prompt('Скопируй Redirect URL:',url)}};
$('#settings-save').onclick=()=>{s.config={vkAppId:$('#app-id').value.trim(),apiUrl:$('#backend-url').value.trim().replace(/\/+$/,'')};localStorage.setItem(PREFIX+'-config',JSON.stringify(s.config));updateAuth();toast('Настройки сохранены')};
$('#api-check').onclick=async()=>{try{const x=await api('/health');toast('API доступен. Яндекс: '+(x.yandexConfigured?'настроен':'не настроен'))}catch(e){toast('API: '+error(e))}};
updateAuth();updateLists();vkCallback().catch(e=>toast('VK ID: '+error(e)));
})();
