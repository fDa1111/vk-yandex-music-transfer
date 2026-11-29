/* Browser-only VK API transport.
 * VK ID browser access tokens can be restricted to the IP that authorized them.
 * JSONP is supported by VK API and sends read-only requests from the same browser.
 * Every script points only to https://api.vk.com, no third-party proxy is involved.
 */
(function (root) {
  'use strict';
  const API = 'https://api.vk.com/method/';
  const METHODS = new Set(['audio.get', 'audio.getPlaylists', 'audio.getById', 'audio.getPlaylistById', 'users.get']);
  const VERSION = '5.199';
  let serial = 0;

  function request(method, params, accessToken, options = {}) {
    if (!METHODS.has(method)) return Promise.reject(new Error('Недоступный метод VK API'));
    if (typeof accessToken !== 'string' || accessToken.length < 12) {
      return Promise.reject(new Error('Сначала войди через VK ID'));
    }
    const count = Math.min(Math.max(Number(params?.count) || 100, 1), 200);
    const offset = Math.min(Math.max(Number(params?.offset) || 0, 0), 200000);
    const audioIds = typeof params?.audios === 'string' ? params.audios : '';
    if (method === 'audio.getById' && (!/^-?\d+_\d+(?:,-?\d+_\d+){0,19}$/.test(audioIds) || audioIds.length>750)) {
      return Promise.reject(new Error('Неправильный список ID для audio.getById'));
    }
    if (method === 'audio.getPlaylists' && !/^[1-9]\d{0,14}$/.test(String(params?.owner_id ?? ''))) {
      return Promise.reject(new Error('Для загрузки плейлистов ВК требуется user_id владельца'));
    }
    if (method === 'audio.getPlaylistById' && (
      !/^-?\d{1,15}$/.test(String(params?.owner_id ?? '')) ||
      !/^\d{1,15}$/.test(String(params?.playlist_id ?? '')))) {
      return Promise.reject(new Error('Для плейлиста ВК требуются owner_id и playlist_id'));
    }
    if (params?.access_key && !/^[A-Za-z0-9_-]{1,128}$/.test(String(params.access_key))) {
      return Promise.reject(new Error('Неправильный access_key плейлиста ВК'));
    }
    const callback = '__musicBridgeVK_' + Date.now().toString(36)
      + '_' + (++serial).toString(36) + '_' + Math.random().toString(36).slice(2, 10);
    const url = new URL(API + method);
    url.searchParams.set('access_token', accessToken);
    url.searchParams.set('v', VERSION);
    if (!['users.get','audio.getById','audio.getPlaylistById'].includes(method)) {
      url.searchParams.set('count', String(count));
      url.searchParams.set('offset', String(offset));
    }
    if (method === 'audio.getById') url.searchParams.set('audios', audioIds);
    if (method === 'audio.getPlaylists' && ['owned','followed','albums'].includes(String(params?.filters))) {
      url.searchParams.set('filters', String(params.filters));
    }
    for (const field of ['owner_id', 'album_id', 'playlist_id']) {
      const value = params?.[field];
      if (value !== undefined && (field === 'owner_id' ? /^-?\d+$/ : /^\d+$/).test(String(value))) {
        url.searchParams.set(field, String(value));
      }
    }
    if (params?.access_key) url.searchParams.set('access_key', String(params.access_key));
    url.searchParams.set('callback', callback);
    const timeoutMs = Math.min(Math.max(Number(options.timeoutMs) || 25000, 5000), 60000);

    return new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.async = true;
      tag.referrerPolicy = 'no-referrer';
      let settled = false;
      let timer;
      function finish(err, value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        tag.onerror = null;
        tag.remove();
        delete root[callback];
        if (err) reject(err);
        else resolve(value);
      }
      root[callback] = (data) => {
        if (!data || typeof data !== 'object') {
          finish(new Error('ВК вернул неожиданный ответ'));
        } else if (data.error) {
          const number = Number(data.error.error_code) || 0;
          const description = String(data.error.error_msg || 'Доступ запрещён').slice(0, 240);
          finish(new Error('VK API ' + number + ': ' + description));
        } else if (!data.response) {
          finish(new Error('ВК не вернул данные'));
        } else {
          finish(null, data);
        }
      };
      tag.onerror = () => finish(new Error('Браузер не смог выполнить запрос к api.vk.com. Проверь блокировщики и подключение.'));
      timer = setTimeout(() => finish(new Error('ВК не ответил за ' + Math.round(timeoutMs / 1000) + ' секунд')), timeoutMs);
      tag.src = url.toString();
      document.head.appendChild(tag);
    });
  }
  root.MusicBridgeVK = Object.freeze({ request });
})(window);
