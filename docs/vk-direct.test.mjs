import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('./vk-direct.js', import.meta.url), 'utf8');
const requested = [];
const window = {};
let nextResponse = {response:{count:1,items:[{artist:'Test',title:'Song'}]}};
const document = {
  createElement(name) {
    assert.equal(name,'script');
    return {src:'',onerror:null,removed:false,remove(){this.removed=true}};
  },
  head:{
    appendChild(tag) {
      const url = new URL(tag.src);
      requested.push({url,tag});
      queueMicrotask(()=>{
        const fn = window[url.searchParams.get('callback')];
        if (fn) fn(nextResponse);
      });
    }
  }
};
vm.runInNewContext(source, {window,document,URL,Set,Math,Date,Number,Promise,String,setTimeout,clearTimeout});
assert.equal(typeof window.MusicBridgeVK.request,'function');
const token='unit-test-vk-user-token-123';
const result=await window.MusicBridgeVK.request('audio.get',{offset:0,count:1},token);
assert.equal(result.response.items[0].title,'Song');
const one=requested.at(-1);
assert.equal(one.url.origin,'https://api.vk.com');
assert.equal(one.url.pathname,'/method/audio.get');
assert.equal(one.url.searchParams.get('access_token'),token);
assert.equal(one.url.searchParams.get('callback')?.startsWith('__musicBridgeVK_'),true);
assert.equal(one.tag.referrerPolicy,'no-referrer');
assert.equal(one.tag.removed,true);
assert.equal(window[one.url.searchParams.get('callback')],undefined);

nextResponse={error:{error_code:15,error_msg:'Access denied: no permissions'}};
await assert.rejects(window.MusicBridgeVK.request('audio.getPlaylists',{owner_id:12345,count:100},token),/VK API 15: Access denied/);
await assert.rejects(window.MusicBridgeVK.request('audio.getPlaylists',{},token),/требуется user_id/);
nextResponse={response:[{id:12345,first_name:'Example'}]};
const users=await window.MusicBridgeVK.request('users.get',{},token);
assert.equal(users.response[0].id,12345);
const lookup=requested.at(-1).url;
assert.equal(lookup.pathname,'/method/users.get');
assert.equal(lookup.searchParams.has('owner_id'),false);
assert.equal(lookup.searchParams.has('count'),false);
nextResponse={response:{count:0,items:[]}};
await window.MusicBridgeVK.request('audio.getPlaylists',{owner_id:'12345',count:100},token);
assert.equal(requested.at(-1).url.searchParams.get('owner_id'),'12345');
nextResponse={response:{count:2,items:[{owner_id:100,id:3,title:'One'},{owner_id:100,id:4,title:'Two'}]}};
await window.MusicBridgeVK.request('audio.getPlaylists',{owner_id:'100',filters:'followed',count:100},token);
assert.equal(requested.at(-1).url.searchParams.get('filters'),'followed');
await window.MusicBridgeVK.request('audio.getPlaylists',{owner_id:'100',filters:'unsupported'},token);
assert.equal(requested.at(-1).url.searchParams.has('filters'),false);
nextResponse={response:[{owner_id:100,id:208,artist:'Muse',title:'Recovered'}]};
const recovered=await window.MusicBridgeVK.request('audio.getById',{audios:'100_208'},token);
assert.equal(recovered.response[0].title,'Recovered');
assert.equal(requested.at(-1).url.pathname,'/method/audio.getById');
assert.equal(requested.at(-1).url.searchParams.get('audios'),'100_208');
assert.equal(requested.at(-1).url.searchParams.has('count'),false);
await assert.rejects(window.MusicBridgeVK.request('audio.getById',{audios:'invalid'},token),/Неправильный список ID/);
nextResponse={response:{id:33,owner_id:-22,title:'VK album'}};
const metadata=await window.MusicBridgeVK.request('audio.getPlaylistById',
 {owner_id:-22,playlist_id:33,access_key:'abc123'},token);
assert.equal(metadata.response.title,'VK album');
assert.equal(requested.at(-1).url.searchParams.get('playlist_id'),'33');
assert.equal(requested.at(-1).url.searchParams.get('access_key'),'abc123');
assert.equal(requested.at(-1).url.searchParams.has('count'),false);
nextResponse={response:{count:1,items:[{artist:'Muse',title:'Test song'}]}};
await window.MusicBridgeVK.request('audio.get',
 {owner_id:-22,album_id:33,access_key:'abc123',count:100,offset:0},token);
assert.equal(requested.at(-1).url.searchParams.get('album_id'),'33');
assert.equal(requested.at(-1).url.searchParams.get('access_key'),'abc123');
await assert.rejects(window.MusicBridgeVK.request('audio.getPlaylistById',
 {owner_id:-22},token),/owner_id и playlist_id/);
await assert.rejects(window.MusicBridgeVK.request('audio.get',
 {access_key:'<invalid>'},token),/Неправильный access_key/);
await assert.rejects(window.MusicBridgeVK.request('audio.get',{},''),/Сначала войди/);
console.log('PASS: VK browser transport routes to VK origin, isolates IP, reports access errors and cleans up');
