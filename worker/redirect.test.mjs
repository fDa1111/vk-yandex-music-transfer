// Regression test for Cloudflare Worker fetch redirects; no real tokens are used.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const source = await readFile(new URL('./index.js', import.meta.url), 'utf8');
const {default: worker} = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const previousFetch = globalThis.fetch;
const env = {SITE_ORIGIN:'https://fda1111.github.io'};
const request = () => new Request('https://example.workers.dev/vk/method', {
  method:'POST',
  headers:{
    Origin:'https://fda1111.github.io',
    Authorization:'Bearer example-dummy-token-12345',
    'Content-Type':'application/json'
  },
  body:JSON.stringify({method:'audio.get',params:{count:1}})
});
try {
  let calls=0;
  globalThis.fetch=async (url, init)=>{
    calls++;
    assert.equal(url,'https://api.vk.com/method/audio.get');
    assert.equal(init.redirect,'manual');
    return new Response(JSON.stringify({error:{error_code:5,error_msg:'User authorization failed'}}),{
      status:200,headers:{'Content-Type':'application/json'}
    });
  };
  const denied = await worker.fetch(request(),env);
  assert.equal(denied.status,400);
  assert.match((await denied.json()).error,/VK API: User authorization failed/);
  assert.equal(calls,1);

  globalThis.fetch=async (_url,init)=>{
    assert.equal(init.redirect,'manual');
    return new Response(null,{status:302,headers:{Location:'https://example.invalid/'}});
  };
  const redirected = await worker.fetch(request(),env);
  assert.equal(redirected.status,400);
  assert.match((await redirected.json()).error,/перенаправление/);
  console.log('PASS: VK errors are forwarded safely, redirects are rejected, no unsupported redirect mode');
} finally {
  globalThis.fetch=previousFetch;
}
