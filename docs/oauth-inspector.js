/* Browser-only inspection of a VK authorize URL.
 * Never sends the input anywhere, never stores it, and rejects credentials.
 */
(function(root){
  'use strict';
  const hosts=new Set(['oauth.vk.ru','oauth.vk.com','id.vk.ru','id.vk.com']);
  const danger=new Set(['access_token','refresh_token','id_token','code','device_id','client_secret','token','session','auth_key','secret','password']);
  function inspect(raw){
    const value=String(raw||'').trim();
    if(value.length>4096)throw Error('Ссылка слишком длинная. Не вставляй сюда ссылку с токеном.');
    let url;
    try{url=new URL(value)}catch{throw Error('Вставь ссылку авторизации с адресом https://oauth.vk.ru/authorize')}
    if(url.protocol!=='https:'||!hosts.has(url.hostname))throw Error('Нужен адрес официальной авторизации ВК, а не стороннего сайта.');
    if(url.hash)throw Error('В ссылке присутствует фрагмент #. Такие ссылки могут содержать токен. Удали ссылку и не делись ею.');
    for(const key of url.searchParams.keys())if(danger.has(key.toLowerCase()))throw Error('Ссылка содержит конфиденциальные параметры. Не вставляй её и никому не передавай.');
    if(!(/\/authorize\/?$/i.test(url.pathname)||/\/oauth2\/auth\/?$/i.test(url.pathname)))throw Error('Это не исходная страница авторизации. Нужна ссылка до входа, а не blank.html.');
    const clientId=url.searchParams.get('client_id')||url.searchParams.get('app_id')||'';
    const scope=url.searchParams.get('scope')||'(не указан)';
    const responseType=url.searchParams.get('response_type')||'(не указан)';
    const revoke=url.searchParams.get('revoke')||'(не указан)';
    const clientNote=clientId==='6767438'?'Этот ID указан в открытом проекте vkmauth как клиент VK Music (com.uma.musicvk). Это не подтверждает, что стороннему сайту разрешено использовать его для авторизации.':clientId==='54930018'?'Наше VK ID-приложение Music Transfer. Прямой audio.get у него ранее вернул ошибку 3.':'Принадлежность этого OAuth-клиента не установлена.';
    const redirect=url.searchParams.get('redirect_uri');
    let redirectHost='(не указан)';
    if(redirect){
      try{redirectHost=new URL(redirect).hostname}catch{redirectHost='(некорректный адрес)'}
    }
    if(clientId&&!/^\d{2,14}$/.test(clientId))throw Error('client_id имеет неожиданный формат. Не используем эту ссылку.');
    if(scope.length>250||responseType.length>60)throw Error('Параметры слишком длинные — возможно, это не исходная ссылка входа.');
    return {domain:url.hostname,appId:clientId||'(не указан)',scope,responseType,revoke,clientNote,redirectHost,flow:url.hostname.startsWith('oauth.')?'Legacy OAuth':'VK ID'};
  }
  root.MusicBridgeOAuthInspector=Object.freeze({inspect});
})(typeof window==='undefined'?globalThis:window);
