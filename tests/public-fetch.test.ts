import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import https from 'node:https';
import {syncBuiltinESMExports} from 'node:module';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import type {IncomingMessage,ClientRequest,RequestOptions} from 'node:http';
import {publicGet} from '../src/lib/public-fetch';
import {assertSourcePhotoUrl,loadSourcePhoto} from '../src/lib/source-photo';
import sharp from 'sharp';

function sources(t:TestContext,responses:{location?:string;body?:string|Buffer;type?:string}[]){
 const requested:string[]=[];
 t.mock.method(dns,'lookup',async()=>[{address:'8.8.8.8',family:4}]);
 syncBuiltinESMExports();
 t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports();});
 t.mock.method(https,'request',(url:URL,_options:RequestOptions,respond:(res:IncomingMessage)=>void)=>{
  requested.push(url.href);
  const source=responses.shift();assert.ok(source,'Unexpected request');
  const request=new EventEmitter() as ClientRequest;
  request.end=(()=>{setImmediate(()=>{
   const response=new PassThrough() as unknown as IncomingMessage;
   response.statusCode=source.location?302:200;
   response.headers=source.location?{location:source.location}:{'content-type':source.type||'text/html'};
   respond(response);
   (response as unknown as PassThrough).end(source.body||'');
   request.emit('close');
  });return request;}) as ClientRequest['end'];
  return request;
 });
 return requested;
}

test('a malformed redirect rejects the lookup instead of crashing the response callback',async t=>{
 sources(t,[{location:'http://['}]);
 await assert.rejects(publicGet('https://example.com/'),/invalid redirect/);
});

test('relative redirects still resolve and return the final page',async t=>{
 const requested=sources(t,[{location:'/museum'},{body:'Museum details'}]);
 const page=await publicGet('https://example.com/start');
 assert.deepEqual(requested,['https://example.com/start','https://example.com/museum']);
 assert.equal(page.url,'https://example.com/museum');
 assert.equal(page.bytes.toString(),'Museum details');
});

test('redirects cannot bypass private-address checks or the redirect limit',async t=>{
 const requested=sources(t,[{location:'http://127.0.0.1/'}]);
 await assert.rejects(publicGet('https://example.com/'),/Private/);
 assert.equal(requested.length,1);
 await assert.rejects(publicGet('https://example.com/',100,5),/Too many redirects/);
 assert.equal(requested.length,1);
});


test('photo-source redirects cannot reach Google photo services',async t=>{
 const requested=sources(t,[{location:'https://places.googleapis.com/v1/places/a/photos/b/media?key=unused'}]);
 await assert.rejects(publicGet('https://example.com/',100,0,assertSourcePhotoUrl),/Google photos/);
 assert.deepEqual(requested,['https://example.com/']);
});

test('source photos follow publisher previews and store the resolved source URL',async t=>{
 const bytes=await sharp({create:{width:640,height:480,channels:3,background:'#3655ff'}}).jpeg().toBuffer();
 const requested=sources(t,[{location:'https://example.com/tour'},{body:'<meta property="og:image" content="/logo.png"><meta name="twitter:image" content="/canyon.jpg">'},{body:bytes,type:'image/jpeg'}]);
 const photo=await loadSourcePhoto('https://vertexaisearch.cloud.google/grounding-api-redirect/example');
 assert.ok(photo);assert.equal(photo.source,'https://example.com/tour');assert.deepEqual(photo.bytes,bytes);
 assert.deepEqual(requested,['https://vertexaisearch.cloud.google/grounding-api-redirect/example','https://example.com/tour','https://example.com/canyon.jpg']);
});
