/* VK local-only collector; execute as a user-installed bookmarklet on vk.com/vk.ru.
   Reads visible track metadata and scrolls the selected list.
   No cookies, credentials, network calls, or storage. */
(function(){
'use strict';
if(!/(^|\.)vk\.(com|ru)$/i.test(location.hostname)){
  alert('Открой свою музыку на vk.com или vk.ru, затем запусти закладку.');
  return;
}
if(window.__musicBridgeCollector){
  window.__musicBridgeCollector.show();
  return;
}
const ROW='.audio_row,[data-audio-id][data-testentitytag="audio"]';
const tracks=new Map();
const invalid=new Set();
let root=null,scroller=null,expected=0,active=false,stop=false,exportResult=null;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function text(node,sel){return String(node.querySelector(sel)?.textContent||'').trim().replace(/\s+/g,' ');}
function duration(s){
  const match=String(s||'').match(/^(\d{1,3}):(\d\d)$/);
  return match?((Number(match[1])*60+Number(match[2]))*1000):null;
}
function parseRow(row){
  const modern=row.hasAttribute('data-audio-id');
  const id=row.getAttribute(modern?'data-audio-id':'data-full-id');
  if(!id||!/^[-]?\d+_\d+$/.test(id))return null;
  const artist=modern?Array.from(row.querySelectorAll('[data-testid="MusicTrackRow_Authors"]')).map(e=>e.textContent.trim()).filter(Boolean).join(', '):text(row,'.audio_row__performers, .audio_row__performer');
  let title=modern?text(row,'[data-testid="MusicTrackRow_Title"]'):text(row,'.audio_row__title_inner, .audio_row__title');
  const suffix=modern?'':text(row,'.audio_row__title_secondary');
  if(suffix&&!title.includes(suffix))title+=' '+suffix;
  if(!artist||!title){invalid.add(id);return null;}
  invalid.delete(id);
  return {source_id:id,artist,title,duration_ms:duration(text(row,modern?'[data-testid="MusicTrackRow_Duration"]':'.audio_row__duration'))};
}
function scan(){
  if(!root||!root.isConnected)throw Error('Контейнер исчез. Открой список снова.');
  const rows=root.querySelectorAll(ROW);
  for(const row of rows){const t=parseRow(row);if(t&&!tracks.has(t.source_id))tracks.set(t.source_id,t);}
  return rows.length;
}
function findRoot(row){
  for(let p=row.parentElement;p&&!/^(HTML|BODY)$/.test(p.tagName);p=p.parentElement){
    if(!p.matches(ROW)&&p.querySelectorAll(ROW).length>=Math.min(2,expected))return p;
  }
  throw Error('Не найден отдельный список треков. Выбери название песни внутри «Моей музыки».');
}
function findScroller(el){
  for(let p=el;p&&p!==document.documentElement;p=p.parentElement){
    const style=getComputedStyle(p);
    if(/auto|scroll/.test(style.overflowY)&&p.scrollHeight>p.clientHeight+12)return p;
  }
  return document.scrollingElement||document.documentElement;
}
const shade=document.createElement('div');
shade.id='musicBridgeCollectorOverlay';
shade.style.cssText='position:fixed;z-index:2147483647;bottom:12px;left:12px;right:12px;max-width:530px;margin:0 auto;padding:18px;background:#121b2e;color:#f4f7ff;font:15px/1.5 system-ui,-apple-system,sans-serif;box-shadow:0 12px 36px #0009;border:1px solid #48639a;border-radius:16px;max-height:82vh;overflow:auto';
shade.innerHTML='<div style="display:flex;justify-content:space-between;gap:12px"><strong style="font-size:18px">Сборщик музыки VK</strong><button data-k="close" type="button">×</button></div><p style="font-size:13px;color:#cad4e8">Только названия и исполнители. Не читает пароли и токены. Данные останутся на устройстве.</p><label>Точное число песен в этом списке <input data-k="count" type="number" min="1" max="20000" inputmode="numeric" placeholder="Например, 2200" style="width:100%;padding:10px;border-radius:8px;font:inherit"></label><p data-k="status" aria-live="polite" style="min-height:30px;color:#dce9ff">Выбери количество и нажми «Выбрать трек».</p><div data-k="actions" style="display:flex;flex-wrap:wrap;gap:8px"><button data-k="choose" type="button">Выбрать трек</button><button data-k="start" type="button" disabled>Собрать все</button><button data-k="stop" type="button" disabled>Остановить</button><button data-k="save" type="button" disabled>Сохранить JSON</button></div>';
document.body.appendChild(shade);
for(const b of shade.querySelectorAll('button')){
  b.style.cssText='background:#4b84f2;color:white;border:0;border-radius:9px;padding:9px 12px;min-height:40px;font:600 13px system-ui;cursor:pointer';
}
const $=k=>shade.querySelector('[data-k="'+k+'"]');
function status(s){$('status').textContent=s;}
function buttons(){
  $('choose').disabled=active;
  $('start').disabled=active||!root;
  $('stop').disabled=!active;
  $('save').disabled=active||!exportResult;
}
function chooser(e){
  if(shade.contains(e.target))return;
  const row=e.target.closest&&e.target.closest(ROW);
  if(!row)return;
  e.preventDefault();e.stopImmediatePropagation();
  document.removeEventListener('click',chooser,true);
  try{
    root=findRoot(row);scroller=findScroller(root);
    root.style.outline='2px solid #4b84f2';
    setTimeout(()=>{if(root?.isConnected)root.style.outline='';},1500);
    status('Список выбран. Проверь количество и запусти сбор.');
    buttons();
  }catch(err){status(err.message);}
}
$('choose').onclick=()=>{
  const n=Number($('count').value);
  if(!Number.isSafeInteger(n)||n<1||n>20000){status('Укажи точное количество от 1 до 20000.');return;}
  expected=n;
  status('Нажми на название любой песни именно в нужном списке ВК.');
  document.addEventListener('click',chooser,true);
};
$('stop').onclick=()=>{stop=true;status('Останавливаю. Неполный список можно сохранить только для диагностики.');};
$('close').onclick=()=>{if(active){stop=true;status('Сначала завершаю сбор.');return;}document.removeEventListener('click',chooser,true);shade.remove();delete window.__musicBridgeCollector;};
$('start').onclick=async()=>{
  if(!root||active)return;
  active=true;stop=false;exportResult=null;tracks.clear();invalid.clear();buttons();
  let reason='timeout',lastSize=-1,lastProgress=Date.now(),start=Date.now();
  const oldPosition=scroller.scrollTop;
  try{
    scroller.scrollTop=0;
    await sleep(500);
    while(!stop&&Date.now()-start<20*60*1000){
      scan();
      if(tracks.size>expected){reason='count_exceeded';break;}
      if(tracks.size===expected&&invalid.size===0){reason='expected_count';break;}
      if(tracks.size!==lastSize||Date.now()-lastProgress<1000&&lastSize===-1){lastProgress=Date.now();lastSize=tracks.size;}
      status('Собрано '+tracks.size+' из '+expected+'. Проблемные строки: '+invalid.size+'. Не закрывай вкладку.');
      if(Date.now()-lastProgress>65000){reason='no_progress';break;}
      const before=scroller.scrollTop;
      const step=Math.max(260,Math.floor((scroller.clientHeight||window.innerHeight)*0.75));
      scroller.scrollTop=before+step;
      if(Math.abs(scroller.scrollTop-before)<2){
        scroller.scrollTop=Math.max(0,before-Math.min(step,240));
        await sleep(200);
        scroller.scrollTop=before;
      }
      await sleep(500);
    }
    if(stop)reason='user_stopped';
  }catch(err){reason='error';status('Ошибка: '+String(err.message||err));}
  finally{
    active=false;
    scroller.scrollTop=oldPosition;
    const complete=tracks.size===expected&&invalid.size===0&&reason==='expected_count';
    exportResult={schema_version:1,source:'vk-local-bookmarklet',expected_count:expected,complete,invalid_rows:invalid.size,tracks:Array.from(tracks.values()),diagnostics:{stop_reason:reason,collected:tracks.size}};
    status(complete?'Готово: '+tracks.size+'/'+expected+'. Можно сохранить JSON и импортировать в Music Transfer.':'Выгрузка неполная: '+tracks.size+'/'+expected+'. Причина: '+reason+'. Файл можно сохранить для диагностики, но сайт его не импортирует.');
    buttons();
  }
};
$('save').onclick=async()=>{
  if(!exportResult)return;
  const name=exportResult.complete?'vk-export.json':'vk-export.partial.json';
  const data=JSON.stringify(exportResult,null,2);
  const file=new File([data],name,{type:'application/json'});
  if(navigator.canShare&&navigator.canShare({files:[file]})&&navigator.share){
    try{await navigator.share({files:[file],title:'VK metadata export'});return;}
    catch(err){if(err.name==='AbortError')return;}
  }
  const blob=URL.createObjectURL(file);
  const a=document.createElement('a');a.href=blob;a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(blob),30000);
};
window.__musicBridgeCollector={show:()=>{document.body.appendChild(shade);},readRow:parseRow};
buttons();
})();