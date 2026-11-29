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
 source:'liked',dest:'likes',running:false,stop:false,authCancel:false,report:[],auditComparison:null,
 vkToken:sessionStorage.getItem(PREFIX+'-vk-token')||'',
 vkMusicToken:'', // only in memory; never persist
 vkMusicUserId:'', // user's VK ID from OAuth redirect; memory only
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
 $('#vk-status').textContent=s.vkMusicToken?'VK Music: доступ к аудиозаписям подтверждён':s.vkToken?'VK ID: вход выполнен'+(s.vkName?' · '+s.vkName:'')+' · доступ к музыке не подтверждён':'Не подключён';
 $('#ya-status').textContent=s.yaToken?'Подключена'+(s.yaName?' · '+s.yaName:''):'Не подключена';
 for(const p of ['vk','ya']){$('#'+p+'-connect').hidden=!!s[p+'Token'];$('#'+p+'-disconnect').hidden=!s[p+'Token']}
 const vkSetupHint=$('#vk-setup-hint');if(vkSetupHint)vkSetupHint.hidden=Number.isSafeInteger(Number(s.config.vkAppId))&&Number(s.config.vkAppId)>0;
}
function updateLists(){
 const root=$('#playlist-list');root.replaceChildren();
 const partialNote=$('#vk-partial-note');
 if(partialNote){
  const warnings=[];
  const collectionWarning=s.lists.find(g=>g.vkCollectionWarning)?.vkCollectionWarning;
  if(collectionWarning)warnings.push(collectionWarning);
  const affected=s.lists.filter(g=>Number(g.unavailableCount)>0);
  for(const g of affected.slice(0,12)){
   const positions=(g.missingTracks||[]).slice(0,8).map(t=>'№'+t.position).join(', ');
   warnings.push('«'+g.name+'»: '+g.unavailableCount+' записей без исполнителя или названия в ответе ВК'+(positions?' (позиции '+positions+')':'')+'. Они не будут переноситься, остальные песни сохранены.');
  }
  if(affected.length>12)warnings.push('Других списков с недоступными записями: '+(affected.length-12)+'.');
  partialNote.textContent=warnings.join(' ');
  partialNote.hidden=!warnings.length;
 }
 const audit=s.lists.find(g=>g.source==='vk'&&g.vkCollectionAudit)?.vkCollectionAudit;
 const summary=$('#vk-audit-summary');
 if(summary)summary.textContent=audit
  ?'ВК сообщил: '+audit.apiReported+' подборок. Получено: '+audit.received+
   '. Фильтры: '+Object.entries(audit.filters||{}).map(([k,v])=>k+' '+v.received+'/'+v.reported).join(', ')+
   '. Отдельно проверено позиций: '+(audit.probe?.requested||0)+
   ', добавлено: '+(audit.probe?.added||0)+'.'
  :'Загрузи альбомы и плейлисты из ВК, чтобы увидеть результаты запросов к API.';
 $('#playlist-count').textContent=String(s.lists.length);
 $('#track-count').textContent=s.lists.filter(x=>x.selected!==false).reduce((n,x)=>n+x.tracks.length,0).toLocaleString('ru');
 $('#unique-count').textContent=window.MusicBridgeLibrary.plan(s.lists,'likes').uniqueCount.toLocaleString('ru');
 const actions=$('#list-actions');
 if(actions)actions.hidden=!s.lists.length;
 if(!s.lists.length){const e=document.createElement('p');e.className='empty';e.textContent='Список пуст. Загрузить можно аудиозаписи ВК, альбомы и плейлисты.';root.append(e);updateTransferSummary();return}
 const sections=[
  {title:'Мои аудиозаписи',kind:'liked'},
  {title:'Плейлисты ВК',kind:'playlist'},
  {title:'Альбомы ВК',kind:'album'},
  {title:'Подборки без подтверждённого типа',kind:'collection'},
  {title:'Импортированные списки',kind:'file'}
 ];
 for(const section of sections){
  const entries=s.lists.filter(item=>section.kind==='file'?item.source!=='vk':item.source==='vk'&&(section.kind==='liked'?(item.kind==='liked'||item.id==='vk-liked'):section.kind==='collection'?!['liked','playlist','album'].includes(item.kind):item.kind===section.kind));
  if(!entries.length)continue;
  const head=document.createElement('div');head.className='listkind';
  head.textContent=section.title+' · '+entries.length;
  root.append(head);
 for(const item of entries){
   const div=document.createElement('div');div.className='listitem';const label=document.createElement('label');
   const check=document.createElement('input');check.type='checkbox';check.checked=item.selected!==false;
   check.addEventListener('change',()=>{item.selected=check.checked;persist();updateLists()});
   const desc=document.createElement('span');const strong=document.createElement('strong');strong.textContent=item.name;
   const count=document.createElement('small');
   const missing=Number(item.unavailableCount)||0;
   const type=item.source==='vk'?(item.kind==='liked'||item.id==='vk-liked'?'Мои аудиозаписи':item.kind==='album'?'Альбом ВК':item.kind==='playlist'?'Плейлист ВК':'Подборка ВК · тип не определён'):'Файл';
   count.textContent=missing
    ?item.tracks.length+' доступных из '+(item.totalCount||item.tracks.length+missing)+' · '+missing+' без метаданных · '+type
    :item.tracks.length+' композиций · '+type;
   desc.append(strong,count);label.append(check,desc);div.append(label);
   if(item.source==='vk'&&item.kind!=='liked'&&item.id!=='vk-liked'){
    const typeDetails=document.createElement('details');typeDetails.className='vk-kind-edit';
    const summary=document.createElement('summary');
    summary.textContent=item.categoryConfidence==='manual'?'Категория уточнена':'Изменить тип';
    const typeSelect=document.createElement('select');
    typeSelect.setAttribute('aria-label','Категория подборки «'+item.name+'»');
    for(const [value,name] of [['playlist','Плейлист'],['album','Альбом'],['collection','Не определён']]){
     const option=document.createElement('option');option.value=value;option.textContent=name;typeSelect.append(option);
    }
    typeSelect.value=item.kind;
    typeSelect.addEventListener('change',()=>{
     item.kind=typeSelect.value;item.manualKind=typeSelect.value;
     item.categoryConfidence='manual';persist();updateLists();
    });
    typeDetails.append(summary,typeSelect);div.append(typeDetails);
   }
   root.append(div);
 }
 }
 updateTransferSummary();
}
function updateTransferSummary(){
 const el=$('#transfer-summary');
 if(!el||!window.MusicBridgeLibrary)return;
 const p=window.MusicBridgeLibrary.plan(s.lists,s.dest);
 if(!p.sourceCount){el.textContent='Сначала загрузи музыку из ВК и отметь нужные списки.';return}
 const action=s.dest==='likes'?'в «Мне нравится»':s.dest==='one'?'в один плейлист':'в отдельные плейлисты';
 const volume=s.dest==='separate'?p.entries.length:p.uniqueCount;
 el.textContent='Выбрано '+p.groups+' списков · '+p.sourceCount+' треков · '+volume+' к переносу '+action+
 (p.duplicates?' · исключено повторов: '+p.duplicates:'')+
 (p.unavailableCount?' · не перенесутся без метаданных: '+p.unavailableCount:'')+
 (s.dest==='separate'?' · названия плейлистов сохраняются':'');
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
async function loadVK(){
 if(!s.vkMusicToken&&!s.vkToken){toast('Сначала подключи VK Music или войди через VK ID');return}
 if(!window.MusicBridgeLibrary||!window.MusicBridgeVK){toast('Модуль загрузки ВК не найден. Обнови страницу.');return}
 s.stop=false;$('#vk-load').disabled=true;
 $('#library-hint').textContent='Получаю '+window.MusicBridgeLibrary.collectionLabel(s.source)+'…';
 try{
  const request=(method,params)=>window.MusicBridgeVK.request(method,params,s.vkMusicToken||s.vkToken);
  const update=({method,loaded,total,index,playlists,name})=>{
    $('#library-hint').textContent=method==='playlist-complete'
      ?'Плейлисты: '+index+'/'+playlists+' · '+name+' ('+loaded+' треков)'
      :'VK '+method+': '+loaded+' из '+total;
  };
  // VK Audio getPlaylists requires owner_id (unlike audio.get).
  // Legacy OAuth supplies user_id; if missing, resolve it read-only via users.get.
  let ownerId=s.vkMusicUserId;
  if(s.source!=='liked'&&!ownerId){
   const identity=await window.MusicBridgeVK.request('users.get',{},s.vkMusicToken||s.vkToken);
   ownerId=String(identity?.response?.[0]?.id||'');
   if(!/^[1-9]\d{0,14}$/.test(ownerId))throw Error('ВК не вернул user_id для загрузки плейлистов');
   if(s.vkMusicToken)s.vkMusicUserId=ownerId;
  }
  // Stage everything first; do not overwrite the user's previous lists after a partial download.
  const found=await window.MusicBridgeLibrary.load(s.source,request,update,()=>s.stop,ownerId);
  const replaceGroup=g=>{
    if(g.source!=='vk')return false;
    return s.source==='all'||(s.source==='liked'?(g.kind==='liked'||g.id==='vk-liked'):(g.kind!=='liked'||(String(g.id).startsWith('vk-')&&g.id!=='vk-liked')));
  };
  const previous=new Map(s.lists.map(g=>[String(g.id),g]));
  for(const g of found){
   const old=previous.get(String(g.id));
   if(old){
    g.selected=old.selected!==false;
    if(['playlist','album','collection'].includes(old.manualKind)&&g.kind!=='liked'){
     g.kind=old.manualKind;g.manualKind=old.manualKind;g.categoryConfidence='manual';
    }
   }
  }
  const fetchedIds=new Set(found.map(g=>String(g.id)));
  // A partial VK playlist response must not erase playlists previously
  // downloaded successfully but absent from the current API response.
  const partial=!!found.vkWarnings?.length;
  const retained=s.lists.filter(g=>
   (g.importedFromLink&&!fetchedIds.has(String(g.id)))||
   !replaceGroup(g)||
   (partial&&g.source==='vk'&&g.kind!=='liked'&&!fetchedIds.has(String(g.id))));
  // Loading one VK category makes it the active transfer selection.
  // The other previously downloaded VK category stays available but unselected.
  if(s.source!=='all')for(const g of retained)g.selected=false;
  s.lists=[...retained,...found];
  s.auditComparison=null;
  $('#vk-audit-result').textContent='';
  persist();updateLists();
  $('#vk-blocked').hidden=true;
  const count=found.reduce((n,g)=>n+g.tracks.length,0);
  const playlists=found.filter(g=>g.kind==='playlist').length;
  const albums=found.filter(g=>g.kind==='album').length;
  const uncertain=found.filter(g=>g.kind==='collection').length;
  const missing=found.reduce((n,g)=>n+(Number(g.unavailableCount)||0),0);
  const restored=Number(found.vkRestoredFromOtherLists)||0;
  const isIncomplete=partial||missing>0;
  $('#library-hint').textContent='Загружено: '+count+' доступных записей в '+found.length+' списках. Альбомов: '+albums+', плейлистов: '+playlists+', без подтверждённого типа: '+uncertain+'. '+
   (restored?'Восстановлено по совпадению с другими списками: '+restored+'. ':'')+
   (missing?'Без метаданных: '+missing+'. ':'')+
   (isIncomplete?'Подробности в предупреждении ниже.':'Выбери нужные списки ниже.');
  toast(isIncomplete?'Полученные песни сохранены; смотри предупреждения о неполных данных.':'Из ВК загружено '+count+' треков. Подборок: '+(found.length-(s.source==='all'?1:0)));
 }catch(e){
  const message=error(e),unknown=/VK API 3:|Unknown method passed/i.test(message),ip=/another ip address/i.test(message),
    permission=/VK API (?:7|15|27|28|1051)|permission|access denied/i.test(message);
  $('#library-hint').textContent='Загрузка ВК не завершена: '+message+'. Старые списки не изменены.';
  $('#vk-blocked').hidden=false;$('#vk-reconnect').hidden=unknown||!!s.vkMusicToken;$('#vk-export-guide').hidden=!unknown;
  $('#vk-blocked-title').textContent=unknown?'Метод VK Audio недоступен':ip?'ВК отклонил токен по IP':permission?'Нет доступа к музыкальному API ВК':'Не удалось полностью загрузить выбранные списки';
  $('#vk-blocked-message').textContent=unknown?'Этот токен не предоставил доступ к выбранному методу. Подключение VK Music проверяется отдельно.':message;
  toast('ВК: '+message);
 }finally{$('#vk-load').disabled=false}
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
const selected=()=>window.MusicBridgeLibrary.plan(s.lists,s.dest);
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
async function playlist(name,sourceId='one'){
 const key=s.yaUid+'|'+sourceId+'|'+norm(name);
 if(s.map[key])return s.map[key];
 const created=await api('/yandex/playlist/create',{title:name},s.yaToken);
 s.map[key]=created.kind;persist();return created.kind;
}
function showReport(){
 const div=$('#report');div.replaceChildren();
 for(const item of s.report.slice(-100)){
  const p=document.createElement('p');p.className=(item.status==='error'||item.status==='unavailable')?'failed':item.status==='added'?'success':'';
  p.textContent=item.artist+' — '+item.title+' · '+item.status+' · '+item.details;div.append(p);
 }
 $('#report-download').hidden=!s.report.length;
}
async function transfer(preview){
 if(s.running)return;if(!s.yaToken){toast('Сначала подключи Яндекс Музыку');return}
 const selection=selected(),tracks=selection.entries;
 if(!tracks.length){toast('Сначала выбери музыку');return}
 const total=tracks.length;
 const partialWarning=s.lists.find(g=>g.selected!==false&&g.vkCollectionWarning)?.vkCollectionWarning;
 const missingWarning=selection.unavailableCount?'У '+selection.unavailableCount+' треков ВК отсутствуют данные исполнителя/названия. Они не будут перенесены.':'';
 const confirmation='Перенести '+total+' треков в Яндекс Музыку'+
  (s.dest==='likes'?' («Мне нравится»)':s.dest==='separate'?' (отдельные плейлисты)':' (один плейлист)')+
  '?'+(selection.duplicates?' Повторов исключено: '+selection.duplicates+'.':'')+
  (partialWarning?'\n\nВНИМАНИЕ: '+partialWarning:'')+
  (missingWarning?'\n\nВНИМАНИЕ: '+missingWarning:'')+
  (partialWarning||missingWarning?'\nПродолжить перенос только доступных треков?':'');
 if(!preview&&!confirm(confirmation))return;
 const list=preview?tracks.slice(0,20):tracks;
 s.report=s.lists.filter(g=>g.selected!==false&&g.unavailableCount).flatMap(g=>
  (g.missingTracks||[]).map(t=>({
   artist:'',title:'Трек №'+t.position+' (недоступен в ВК)',
   listName:g.name,status:'unavailable',
   details:'ВК не предоставил исполнителя или название. В Яндекс не отправлялся.'
  }))
 );
 s.stop=false;setRunning(true);showReport();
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
     const name=s.dest==='likes'?'likes':s.dest==='one'?(clean($('#playlist-title').value)||'Музыка из ВК'):t.targetTitle;
     const sourceKey=s.dest==='likes'?'likes':s.dest==='one'?'one':t.sourceId;
     const key='done:'+s.yaUid+'|'+sourceKey+'|'+norm(name)+'|'+m.id;
     if(s.cache[key]){status='skipped';details='Уже обработано'}
     else{
      if(s.dest==='likes')await api('/yandex/likes/add',{ids:[m.id]},s.yaToken);
      else{if(!m.albumId)throw Error('Нет album ID для плейлиста');await api('/yandex/playlist/add',{kind:await playlist(name,sourceKey),id:m.id,albumId:m.albumId},s.yaToken)}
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
// Recover a single saved playlist or artist album when bulk listing skips it.
$('#vk-shared-add').onclick=async()=>{
 if(!s.vkMusicToken&&!s.vkToken){toast('Сначала подключи VK Music');return}
 if(!window.MusicBridgeLibrary?.loadShared){toast('Модуль чтения ссылок ВК не найден. Обнови страницу.');return}
 const url=$('#vk-shared-url').value.trim(),title=$('#vk-shared-title').value.trim();
 const status=$('#vk-shared-status'),button=$('#vk-shared-add');
 let ref;
 try{ref=window.MusicBridgeLibrary.parseSharedUrl(url)}catch(e){status.textContent=error(e);return}
 const id='vk-'+ref.ownerId+'-'+ref.playlistId;
 if(s.lists.some(g=>String(g.id)===id)){
  status.textContent='Эта подборка уже загружена. Её можно отметить в списке выше.';
  return;
 }
 button.disabled=true;status.textContent='Получаю данные из ВК по ссылке…';
 try{
  const request=(method,params)=>window.MusicBridgeVK.request(method,params,s.vkMusicToken||s.vkToken);
  const found=await window.MusicBridgeLibrary.loadShared(url,title,request,
   ({loaded,total})=>{status.textContent='Загружено '+loaded+' из '+total+' композиций';});
  // The share URL and access_key never enter localStorage, only the
  // normalized safe group of title and track metadata.
  s.lists.push(found);persist();updateLists();
  const missing=Number(found.unavailableCount)||0;
  status.textContent='Добавлена подборка «'+found.name+'»: '+found.tracks.length+
   ' доступных композиций'+(missing?', без метаданных: '+missing:'')+'.';
  $('#vk-shared-url').value='';$('#vk-shared-title').value='';
  toast('Подборка добавлена из ссылки ВК');
 }catch(e){
  status.textContent='Импорт не выполнен: '+error(e)+'. Существующие списки сохранены.';
 }finally{button.disabled=false}
};
// Manual cross-check uses names from the VK app; no network calls.
$('#vk-audit-run').onclick=()=>{
 if(!window.MusicBridgeAudit){toast('Модуль сверки не найден. Обнови страницу.');return}
 const comparison=window.MusicBridgeAudit.compare(s.lists,{
  playlistsText:$('#vk-expected-playlists').value,
  albumsText:$('#vk-expected-albums').value
 });
 s.auditComparison=comparison;
 const c=comparison.counts;
 const missing=comparison.entries.filter(e=>e.status==='not-found');
 const uncertain=comparison.entries.filter(e=>e.status==='unknown-type');
 const mismatch=comparison.entries.filter(e=>e.status==='different-type');
 const result=$('#vk-audit-result');
 if(!comparison.requested){
  result.textContent='Введи названия хотя бы одного плейлиста или альбома для сравнения.';
  return;
 }
 const enteredAlbumCount=comparison.entries.filter(x=>x.kind==='album').length;
 const enteredPlaylistCount=comparison.entries.filter(x=>x.kind==='playlist').length;
 const apiGroups=s.lists.filter(x=>x.source==='vk'&&x.kind!=='liked');
 const apiAlbumCount=apiGroups.filter(x=>x.kind==='album').length;
 const apiPlaylistCount=apiGroups.filter(x=>x.kind==='playlist').length;
 result.textContent='Введено: '+enteredPlaylistCount+' плейлистов и '+enteredAlbumCount+
  ' альбомов. Загружено из API: '+apiPlaylistCount+' плейлистов и '+apiAlbumCount+
  ' альбомов.\nСравнено: '+comparison.requested+' названий. Совпали: '+c.matched+
  '. Найдены, но тип неизвестен: '+c.unknownType+
  '. Тип отличается: '+c.differentType+'. Не найдены: '+c.notFound+'.'+
  (missing.length?'\nНе найдены: '+missing.map(x=>'«'+x.name+'»').join(', ')+'.':'')+
  (uncertain.length?'\nТип не определён: '+uncertain.map(x=>'«'+x.name+'»').join(', ')+'.':'')+
  (mismatch.length?'\nВ другой категории: '+mismatch.map(x=>'«'+x.name+'»').join(', ')+'.':'')+
  (comparison.unlisted.length?'\nВ API есть подборки, которых нет среди введённых названий: '+
   comparison.unlisted.map(x=>'«'+x.name+'» ('+(x.kind==='album'?'альбом':x.kind==='playlist'?'плейлист':'тип не определён')+')').join(', ')+'.':'');
};
$('#vk-audit-save').onclick=()=>{
 if(!window.MusicBridgeAudit){toast('Модуль сверки не найден. Обнови страницу.');return}
 const data=window.MusicBridgeAudit.snapshot(s.lists,s.auditComparison);
 const href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'}));
 const a=document.createElement('a');a.href=href;a.download='vk-collection-audit.json';
 a.click();setTimeout(()=>URL.revokeObjectURL(href),2000);
};
$('#select-all-vk').onclick=()=>{
 for(const item of s.lists)item.selected=true;
 persist();updateLists();
};
$('#select-only-playlists').onclick=()=>{
 for(const item of s.lists)item.selected=item.source==='vk'&&item.kind==='playlist';
 persist();updateLists();
};
$('#select-only-albums').onclick=()=>{
 for(const item of s.lists)item.selected=item.source==='vk'&&item.kind==='album';
 persist();updateLists();
};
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
 s.vkMusicUserId='';
 $('#vk-legacy-clear').hidden=true;
 try{
  const parsed=window.MusicBridgeLegacyVK.parseRedirect(raw);
  // The bearer token goes directly to the official VK API, never to our Worker.
  status.textContent='Проверяю доступ к списку музыки…';
  const data=await window.MusicBridgeVK.request('audio.get',{count:1,offset:0},parsed.token);
  const count=Number(data?.response?.count);
  if(!Number.isFinite(count)||!Array.isArray(data?.response?.items))throw Error('ВК вернул неожиданный формат списка');
  s.vkMusicToken=parsed.token;
  s.vkMusicUserId=parsed.userId||'';
  status.textContent='Доступ подтверждён: VK API вернул '+count+' песен. Токен будет забыт при закрытии или обновлении страницы.'+(parsed.expiresIn===0?' ВК выдал токен без фиксированного срока действия: после использования можно отозвать его.':'');
  $('#vk-legacy-clear').hidden=false;
  updateAuth();$('#vk-blocked').hidden=true;
  toast('Музыка доступна — нажми «Загрузить песни из ВК»');
 }catch(e){
  status.textContent='Проверка VK Music не прошла: '+error(e)+'. Токен не сохранён.';
  toast('VK Music: '+error(e));
 }finally{button.disabled=false}
};
$('#vk-legacy-clear').onclick=()=>{
 s.vkMusicToken='';
 s.vkMusicUserId='';
 $('#vk-legacy-url').value='';
 $('#vk-legacy-clear').hidden=true;
 $('#vk-legacy-status').textContent='Токен забыт в этой вкладке. Это не отзыв доступа в ВК — при необходимости отзови его в настройках подключённых приложений.';
 updateAuth();
 toast('Токен VK Music очищен из памяти вкладки');
};
function clearVKAuth(){s.vkToken='';s.vkName='';sessionStorage.removeItem(PREFIX+'-vk-token');sessionStorage.removeItem(PREFIX+'-vk-name');updateAuth()}
$('#vk-disconnect').onclick=clearVKAuth;
$('#vk-reconnect').onclick=()=>{clearVKAuth();$('#vk-blocked').hidden=true;connectVK()};
$('#vk-import-alt').onclick=()=>{$('#paste-details').open=true;$('#paste-details').scrollIntoView({behavior:'smooth',block:'center'});$('#paste-music').focus()};
$('#ya-disconnect').onclick=()=>{s.yaToken='';s.yaUid='';s.yaName='';for(const p of ['token','uid','name'])sessionStorage.removeItem(PREFIX+'-ya-'+p);updateAuth()};
$('#auth-cancel').onclick=()=>{s.authCancel=true;$('#authbox').hidden=true};
$$('[data-source]').forEach(el=>el.onclick=()=>{s.source=el.dataset.source;$$('[data-source]').forEach(x=>x.classList.toggle('selected',x===el))});
$('input[name=dest]').forEach(el=>el.onchange=()=>{s.dest=el.value;$('#title-wrap').hidden=s.dest!=='one';updateTransferSummary()});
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
