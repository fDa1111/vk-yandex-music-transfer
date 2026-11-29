/* Cloudflare Worker: restricted API bridge for VK ID and Yandex Music. No token storage. */
const API='https://api.music.yandex.net',OAUTH='https://oauth.yandex.ru',VK='https://api.vk.com/method/';
const errorText=e=>String(e?.message||e||'Ошибка').slice(0,320);
const make=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
function allowed(req,env){
 const origin=req.headers.get('Origin'),allowedOrigin=String(env.SITE_ORIGIN||'').replace(/\/$/,'');
 if(!origin||origin!==allowedOrigin)return null;
 return {'Access-Control-Allow-Origin':allowedOrigin,'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'};
}
const form=obj=>{const p=new URLSearchParams();for(const [key,val] of Object.entries(obj)){for(const v of(Array.isArray(val)?val:[val]))p.append(key,String(v??''))}return p.toString()};
async function unpack(response){
 // Cloudflare Workers has no redirect:'error'. Reject redirects explicitly, without forwarding tokens.
 if(response.status>=300&&response.status<400)throw Error('Внешний API вернул перенаправление (HTTP '+response.status+'); запрос остановлен');
 const txt=await response.text();let payload;
 try{payload=JSON.parse(txt)}catch{throw Error('Неожиданный ответ API, HTTP '+response.status)}
 if(!response.ok){
  const e=payload.error_description||payload.error?.message||payload.error||'HTTP '+response.status;
  if(e==='authorization_pending'||e==='slow_down')return {pending:true};
  throw Error(typeof e==='string'?e:JSON.stringify(e));
 }
 return payload;
}
function token(req){
 const raw=req.headers.get('Authorization')||'';
 if(!/^Bearer [a-zA-Z0-9._~-]{12,}$/.test(raw))throw Error('Необходим OAuth-токен для выбранной операции');
 return raw.slice(7);
}
async function ym(req,endpoint,method='GET',data=null){
 const headers={'Authorization':'OAuth '+token(req),'Accept':'application/json','User-Agent':'MusicBridge/1.0'};
 if(data!==null)headers['Content-Type']='application/x-www-form-urlencoded';
 return unpack(await fetch(API+endpoint,{method,headers,body:data!==null?form(data):undefined,redirect:'manual'}));
}
async function accountUid(req){
 const account=await ym(req,'/account/status'),id=account?.account?.uid;
 if(!/^\d+$/.test(String(id||'')))throw Error('Не получен UID Яндекса');
 return String(id);
}
function bound(value,low,high,def){
 const number=Number(value);
 return Number.isSafeInteger(number)&&number>=low&&number<=high?number:def;
}
async function dispatch(req,env,path,body){
 if(path==='/health')return {ok:true,yandexConfigured:!!(env.YA_CLIENT_ID&&env.YA_CLIENT_SECRET),vkAudioPermissionsGuaranteed:false};
 if(path==='/yandex/device/start'){
  if(!env.YA_CLIENT_ID||!env.YA_CLIENT_SECRET)throw Error('Worker: OAuth Яндекса не настроен');
  const d=await unpack(await fetch(OAUTH+'/device/code',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form({client_id:env.YA_CLIENT_ID,device_id:crypto.randomUUID().replace(/-/g,'').slice(0,16),device_name:'MusicBridge'}),redirect:'manual'}));
  return {device_code:d.device_code,user_code:d.user_code,verification_url:d.verification_url,interval:d.interval,expires_in:d.expires_in};
 }
 if(path==='/yandex/device/poll'){
  if(!env.YA_CLIENT_ID||!env.YA_CLIENT_SECRET)throw Error('Worker: OAuth Яндекса не настроен');
  if(typeof body.device_code!=='string'||!body.device_code||body.device_code.length>400)throw Error('Некорректный device_code');
  const d=await unpack(await fetch(OAUTH+'/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form({grant_type:'device_code',code:body.device_code,client_id:env.YA_CLIENT_ID,client_secret:env.YA_CLIENT_SECRET}),redirect:'manual'}));
  return d.pending?d:{access_token:d.access_token,token_type:d.token_type,expires_in:d.expires_in};
 }
 if(path==='/vk/method'){
  if(!['audio.get','audio.getPlaylists'].includes(body.method))throw Error('Метод VK API запрещён');
  const p=body.params||{};
  const query={access_token:token(req),v:'5.199',offset:bound(p.offset,0,200000,0),count:bound(p.count,1,200,100)};
  if(p.owner_id!==undefined&&/^-?\d+$/.test(String(p.owner_id)))query.owner_id=p.owner_id;
  if(p.album_id!==undefined&&/^\d+$/.test(String(p.album_id)))query.album_id=p.album_id;
  const d=await unpack(await fetch(VK+body.method,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form(query),redirect:'manual'}));
  if(d.error)throw Error('VK API: '+(d.error.error_msg||d.error.error_code||'Доступ запрещён'));
  return {response:d.response};
 }
 if(path==='/yandex/status')return ym(req,'/account/status');
 if(path==='/yandex/search'){
  const text=String(body.query||'').trim().slice(0,240);if(!text)throw Error('Пустой запрос');
  return ym(req,'/search?'+new URLSearchParams({text,type:'track',page:'0'}));
 }
 if(path==='/yandex/likes/add'){
  const ids=body.ids;
  if(!Array.isArray(ids)||!ids.length||ids.length>50||!ids.every(x=>/^\d+$/.test(String(x))))throw Error('Неверные track ID');
  const uid=await accountUid(req);
  const res=await ym(req,'/users/'+uid+'/likes/tracks/add-multiple','POST',{'track-ids':ids});
  if(!res||res.revision===undefined)throw Error('Яндекс не подтвердил добавление лайка');
  return {ok:true};
 }
 if(path==='/yandex/playlist/create'){
  const title=String(body.title||'').trim().slice(0,100);
  if(!title)throw Error('Название плейлиста не указано');
  const uid=await accountUid(req);
  const res=await ym(req,'/users/'+uid+'/playlists/create','POST',{title,visibility:'private'});
  if(!res||!res.kind)throw Error('Не удалось создать плейлист');
  return {kind:res.kind};
 }
 if(path==='/yandex/playlist/add'){
  const kind=String(body.kind||''),id=String(body.id||''),albumId=String(body.albumId||'');
  if(![kind,id,albumId].every(x=>/^\d+$/.test(x)))throw Error('Неправильные ID плейлиста или трека');
  const uid=await accountUid(req);
  const playlist=await ym(req,'/users/'+uid+'/playlists/'+kind);
  if(!playlist)throw Error('Плейлист не найден');
  const entries=playlist.tracks||[];
  if(entries.some(x=>String(x.id||x.track?.id)===id))return {ok:true,skipped:true};
  const diff=JSON.stringify([{op:'insert',at:entries.length,tracks:[{id,albumId}]}]);
  const result=await ym(req,'/users/'+uid+'/playlists/'+kind+'/change','POST',{kind,revision:playlist.revision,diff});
  if(!result?.kind)throw Error('Яндекс не подтвердил добавление трека');
  return {ok:true};
 }
 throw Error('Неизвестный маршрут');
}
export default {async fetch(req,env){
 const cors=allowed(req,env);
 if(!cors)return make({error:'Недопустимый Origin'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(req.method!=='POST')return make({error:'Нужен POST'},405,cors);
 const path=new URL(req.url).pathname;
 try{
  if((Number(req.headers.get('Content-Length'))||0)>20000)return make({error:'Запрос слишком большой'},413,cors);
  const body=await req.json().catch(()=>({}));
  return make(await dispatch(req,env,path,body),200,cors);
 }catch(e){return make({error:errorText(e)},400,cors)}
}};
