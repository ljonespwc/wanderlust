import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {publicGet} from '../src/lib/cloudflare/public-fetch';
import {assertSourcePhotoUrl} from '../src/lib/source-photo';

test('Worker fetch validates every redirect, follows relative URLs and sends no caller credentials',async t=>{
 const urls:string[]=[];
 t.mock.method(globalThis,'fetch',async(url:string,options:RequestInit)=>{
  urls.push(url);assert.equal(options.redirect,'manual');assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');
  const headers=new Headers(options.headers);assert.equal(headers.has('Cookie'),false);assert.equal(headers.has('Authorization'),false);
  return urls.length===1?new Response(null,{status:302,headers:{location:'/final'}}):new Response('Museum',{headers:{'Content-Type':'text/html'}});
 });
 const checked:string[]=[];
 const page=await publicGet('https://example.com/start',100,0,url=>{checked.push(url.href);});
 assert.deepEqual(urls,['https://example.com/start','https://example.com/final']);assert.deepEqual(checked,urls);
 assert.equal(page.url,urls[1]);assert.equal(page.bytes.toString(),'Museum');assert.equal(page.type,'text/html');
});

test('Worker fetch rejects local/reserved addresses and credentials before sending a request',async t=>{
 const send=t.mock.method(globalThis,'fetch',async()=>{throw new Error('must not fetch');});
 for(const url of ['http://localhost','http://127.0.0.1','http://0x7f000001','http://169.254.169.254','http://192.168.0.1','http://[::1]','http://[::ffff:127.0.0.1]','https://hooli.tailafc156.ts.net','https://service.internal','https://user:pass@example.com','file:///etc/passwd','https://example.com:8443'])await assert.rejects(publicGet(url));
 assert.equal(send.mock.callCount(),0);
});

test('Worker redirects cannot bypass source restrictions, private addresses or the hop limit',async t=>{
 let target='http://127.0.0.1/private',count=0;
 t.mock.method(globalThis,'fetch',async()=>{count++;return new Response(null,{status:302,headers:{location:target}});});
 await assert.rejects(publicGet('https://example.com'),/Private/);assert.equal(count,1);
 target='https://places.googleapis.com/v1/photos';
 await assert.rejects(publicGet('https://example.com',100,0,assertSourcePhotoUrl),/Google photos/);assert.equal(count,2);
 target='http://[';await assert.rejects(publicGet('https://example.com'),/invalid redirect/);assert.equal(count,3);
 target='/loop';await assert.rejects(publicGet('https://example.com'),/Too many redirects/);assert.equal(count,8);
});

test('Worker fetch enforces size on streamed bytes even when content-length is missing or false',async t=>{
 let cancelled=false;
 t.mock.method(globalThis,'fetch',async()=>new Response(new ReadableStream({start(controller){controller.enqueue(new Uint8Array(101));},cancel(){cancelled=true;}}),{headers:{'content-length':'1'}}));
 await assert.rejects(publicGet('https://example.com',100),/too large/);assert.equal(cancelled,true);
 t.mock.method(globalThis,'fetch',async()=>new Response('abc',{headers:{'content-length':'101'}}));
 await assert.rejects(publicGet('https://example.com',100),/too large/);
 t.mock.method(globalThis,'fetch',async()=>new Response('a'.repeat(101)));
 await assert.rejects(publicGet('https://example.com',100),/too large/);
});

test('Worker fetch aborts a stalled request and rejects upstream errors',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 t.mock.method(globalThis,'fetch',(_url:string,options:RequestInit)=>new Promise((_resolve,reject)=>{
  options.signal!.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')),{once:true});
 }));
 const pending=publicGet('https://example.com');t.mock.timers.tick(8000);
 await assert.rejects(pending,/too long/);
 t.mock.method(globalThis,'fetch',async()=>new Response('missing',{status:404}));
 await assert.rejects(publicGet('https://example.com'),/HTTP 404/);
});

test('Worker configuration retains the public-network fetch boundary',async()=>{
 const config=JSON.parse(await fs.readFile('wrangler.jsonc','utf8'));
 assert.ok(config.compatibility_flags.includes('global_fetch_strictly_public'));
 assert.ok(!config.compatibility_flags.includes('global_fetch_private_origin'));
});
