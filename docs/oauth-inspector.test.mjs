import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const script=await readFile(new URL('./oauth-inspector.js',import.meta.url),'utf8');
const sandbox={window:{},URL,Set,String,Error};
vm.runInNewContext(script,sandbox);
const inspect=sandbox.window.MusicBridgeOAuthInspector.inspect;
const result=inspect('https://oauth.vk.ru/authorize?client_id=54930018&scope=audio%2Coffline&response_type=token&redirect_uri=https%3A%2F%2Foauth.vk.ru%2Fblank.html');
assert.equal(result.appId,'54930018');
assert.equal(result.scope,'audio,offline');
assert.equal(result.flow,'Legacy OAuth');
assert.equal(result.redirectHost,'oauth.vk.ru');
assert.throws(()=>inspect('https://oauth.vk.ru/blank.html#access_token=REDACTED&expires_in=0'),/фрагмент/);
assert.throws(()=>inspect('https://oauth.vk.ru/authorize?client_id=54930018&code=test'),/конфиденциальные/);
assert.equal(inspect('https://oauth.vk.ru/authorize?client_id=54930018&state=secret-csrf')?.appId,'54930018');
assert.throws(()=>inspect('https://oauth.vk.ru.evil.example/authorize?client_id=54930018'),/официальной/);
assert.throws(()=>inspect('https://oauth.vk.ru/blank.html'),/не исходная/);
console.log('PASS: local OAuth inspector extracts public fields and refuses tokens, post-auth callbacks, fake domains.');
