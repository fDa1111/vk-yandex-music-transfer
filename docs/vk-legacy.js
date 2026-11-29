/* Parse legacy VK Music token only on the user's own device.
   The token never goes to our Worker, logs, GitHub or localStorage.
   The redirect URL is a credential: never paste it into chat or share it. */
(function(root){
 'use strict';
 const LEGACY_URL='https://oauth.vk.com/authorize?client_id=6767438&scope=audio%2Coffline&redirect_uri=https%3A%2F%2Foauth.vk.com%2Fblank.html&display=page&response_type=token&revoke=1';
 function parseRedirect(raw){
  const source=String(raw||'').trim();
  if(!source||source.length>6000)throw Error('Вставь ссылку из адресной строки ВК после входа');
  let url;
  try{url=new URL(source)}catch{throw Error('Не удалось прочитать ссылку. Нужен URL вида oauth.vk.com/blank.html#access_token=…')}
  if(url.protocol!=='https:'||!['oauth.vk.com','oauth.vk.ru'].includes(url.hostname)||url.pathname!=='/blank.html')
   throw Error('Только официальный URL oauth.vk.com/blank.html после входа');
  const fragment=new URLSearchParams(url.hash.slice(1));
  const values=fragment.getAll('access_token');
  const token=values.length===1?values[0]:'';
  if(!/^vk1\.a\.[A-Za-z0-9_-]{40,1200}$/.test(token))
    throw Error('В ссылке нет подходящего VK Music токена vk1.a…');
  const lifetime=fragment.get('expires_in');
  if(lifetime!==null&&!/^\d{1,10}$/.test(lifetime))throw Error('Неправильный срок действия токена');
  // Legacy VK OAuth includes user_id in the fragment, alongside the token.
  // Keep it only in memory; it is required by audio.getPlaylists(owner_id).
  const userIds=fragment.getAll('user_id');
  const userId=userIds.length===1?userIds[0]:null;
  if(userIds.length>1||(userId!==null&&!/^[1-9]\d{0,14}$/.test(userId)))
    throw Error('Некорректный user_id в ответе ВК');
  return {token,expiresIn:lifetime===null?null:Number(lifetime),userId};
 }
 root.MusicBridgeLegacyVK=Object.freeze({authorizeUrl:LEGACY_URL,parseRedirect});
})(typeof window==='undefined'?globalThis:window);
