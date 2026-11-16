import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {db,closeDb,now} from '../src/lib/db';
import {asUser} from '../src/lib/access';
import {appState,mutate,getTrip} from '../src/lib/store';
import {previewCandidate,previewIdea,saveImage} from '../src/lib/media';
import {assertSourcePhotoUrl,loadSourcePhoto} from '../src/lib/source-photo';
import {publicGet} from '../src/lib/public-fetch';
import {publicGet as workerGet} from '../src/lib/cloudflare/public-fetch';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-scout-photos-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-scout-photos-test-secret';
process.env.BETTER_AUTH_URL='http://localhost:3426';
await import('../scripts/migrate');
const user={id:'photo-owner',name:'Owner'},outsider={id:'photo-outsider',name:'Outsider'};
for(const p of [user,outsider])db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(p.id,p.name,p.id+'@test.invalid',Date.now(),Date.now());
const bytes=await sharp({create:{width:640,height:480,channels:3,background:'#785fe3'}}).jpeg().toBuffer();
const photo={bytes,source:'https://example.com/place'};
function fixture(category='activity') {
 const trip=String(mutate(user,{action:'createTrip',data:{title:'Isolated photo test'}}).tripId),job=randomUUID(),id=randomUUID();
 db().prepare("INSERT INTO ai_jobs(id,trip_id,user_id,kind,brief,selected_ids,trip_revision,context,status,created_at,updated_at) VALUES(?,?,?,'research','Photo test','[]',1,'{}','ready',?,?)").run(job,trip,user.id,now(),now());
 db().prepare("INSERT INTO ai_candidates(id,job_id,trip_id,title,category,url,reason,details,evidence_date,position) VALUES(?,?,?,'A specific place',?,'https://example.com/place','Keep this note.','{}',?,0)").run(id,job,trip,category,now());
 return {trip,id};
}
const accept=(id:string,extra={})=>mutate(user,{action:'acceptCandidate',data:{id,...extra}});

test('source photos are cached once, stay private, and do not create ideas or replace the trip cover',async()=>{
 const {trip,id}=fixture(),revision=getTrip(trip).revision;
 const cover=await saveImage(bytes,trip,null,'Trip cover');let calls=0;
 const load=async()=>{calls++;return photo;};
 const [a,b]=await Promise.all([asUser(user,()=>previewCandidate(id,load)),asUser(user,()=>previewCandidate(id,load))]);
 assert.ok(a);assert.equal(b?.id,a.id);assert.equal(calls,1);
 assert.equal((await previewCandidate(id,load))?.id,a.id);assert.equal(calls,1);
 assert.equal(getTrip(trip).cover_id,cover);assert.equal(getTrip(trip).revision,revision+1);
 const state=appState(user,trip);assert.equal(state.ideas.length,0);assert.equal(state.candidates[0].photo?.id,a.id);assert.equal(state.candidates[0].photo_checked,true);
 await assert.rejects(asUser(outsider,()=>previewCandidate(id,load)),/not found/);assert.equal(calls,1);
 closeDb();assert.equal((await previewCandidate(id,load))?.id,a.id);assert.equal(calls,1);
});

test('Save and Add to the plan retain the same photo for every discovery category',async()=>{
 for(const category of ['stay','activity','tour','hike','food','other']){
  const {trip,id}=fixture(category),image=await previewCandidate(id,async()=>photo);assert.ok(image);
  const result=accept(id,category==='food'?{new_day:{title:'Dinner day',date:'2027-01-05'},timing:'Dinner'}:{});
  const state=appState(user,trip),idea=state.ideas[0];assert.equal(idea.id,result.ideaId);assert.equal(idea.media[0].id,image.id);assert.equal(idea.media[0].source_url,photo.source);assert.equal(idea.note,'Keep this note.');
  accept(id);await previewIdea(idea.id);
  assert.equal(appState(user,trip).ideas[0].media.length,1);
  if(category==='food')assert.equal(state.dayItems[0].idea_id,idea.id);
 }
});

test('saving during a photo download attaches the eventual photo to the new idea',async()=>{
 const {trip,id}=fixture();let finish!:(value:typeof photo)=>void;
 let entered!:()=>void;const started=new Promise<void>(resolve=>{entered=resolve;});
 const pending=previewCandidate(id,()=>new Promise(resolve=>{finish=resolve;entered();}));await started;
 const result=accept(id);const savedPreview=previewIdea(String(result.ideaId));
 assert.equal(appState(user,trip).ideas[0].media.length,0);
 finish(photo);const image=await pending;await savedPreview;
 assert.ok(image);assert.equal(appState(user,trip).ideas[0].media[0].id,image.id);
});

test('a manually selected photo wins over a late Scout download and later refreshes',async()=>{
 const {trip,id}=fixture();let finish!:(value:typeof photo)=>void;
 let entered!:()=>void;const started=new Promise<void>(resolve=>{entered=resolve;});
 const pending=previewCandidate(id,()=>new Promise(resolve=>{finish=resolve;entered();}));await started;
 const idea=String(accept(id).ideaId),manual=await saveImage(bytes,trip,idea,'My choice','',user.id,true);
 finish(photo);assert.equal((await pending)?.id,manual);
 assert.equal(appState(user,trip).ideas[0].media[0].id,manual);
 assert.equal((await previewCandidate(id,async()=>{throw new Error('Must not fetch');}))?.id,manual);
});

test('missing, blocked, or failed source previews are remembered across refresh and saving',async()=>{
 for(const fails of [false,true]){
  const {id}=fixture();let calls=0;
  const load=async()=>{calls++;if(fails)throw new Error('Unavailable');return null;};
  assert.equal(await previewCandidate(id,load),null);assert.equal(await previewCandidate(id,load),null);
  const idea=String(accept(id).ideaId);await previewIdea(idea);assert.equal(calls,1);
 }
});

test('restaurant previews prefer the named venue page over a generic primary source and keep its credit',async()=>{
 const {id,trip}=fixture('food'),venue='https://example.com/carnation-cafe/';
 db().prepare('UPDATE ai_candidates SET title=?,sources=? WHERE id=?').run('Carnation Café',JSON.stringify([
  {title:'Main Street, U.S.A.',url:'https://example.com/place'},
  {title:'Carnation Cafe | Dining',url:venue}
 ]),id);
 const calls:string[]=[];
 const image=await previewCandidate(id,async url=>{calls.push(url);return {...photo,source:url};});
 assert.deepEqual(calls,[venue]);assert.equal(image?.source_url,venue);
 const idea=String(accept(id).ideaId);
 assert.equal(appState(user,trip).ideas.find(i=>i.id===idea)?.media[0].id,image?.id);
});

test('restaurant previews try only one additional matching source after empty or failed downloads',async()=>{
 for(const failed of [false,true]){
  const {id}=fixture('food');const calls:string[]=[];
  const sources=[{title:'Main Street',url:'https://example.com/area'},...['first','second','third'].map(name=>({title:'A specific place | '+name,url:'https://example.com/'+name})),{title:'Unrelated venue',url:'https://example.com/unrelated'}];
  db().prepare('UPDATE ai_candidates SET url=?,sources=? WHERE id=?').run(sources[1].url,JSON.stringify(sources),id);
  const image=await previewCandidate(id,async url=>{calls.push(url);if(url===sources[1].url){if(failed)throw new Error('Temporary failure');return null;}return {...photo,source:url};});
  assert.deepEqual(calls,[sources[1].url,sources[2].url]);assert.equal(image?.source_url,sources[2].url);
  await previewCandidate(id,async()=>{throw new Error('Cached photos must not refetch');});
  assert.equal(calls.length,2);
  const other=fixture('food');db().prepare('UPDATE ai_candidates SET url=?,sources=? WHERE id=?').run(sources[1].url,JSON.stringify(sources),other.id);
  const misses:string[]=[];assert.equal(await previewCandidate(other.id,async url=>{misses.push(url);if(failed)throw new Error('Failed');return null;}),null);
  assert.deepEqual(misses,[sources[1].url,sources[2].url]);
  assert.equal((db().prepare('SELECT status FROM candidate_photos WHERE candidate_id=?').get(other.id) as {status:string}).status,failed?'error':'empty');
 }
});

test('the actual source loader follows grounding redirects to publisher images and validates their bytes',async t=>{
 const redirect='https://vertexaisearch.cloud.google.com/grounding-api-redirect/synthetic',page='https://example.com/restaurant',image='https://example.com/patio.jpg',calls:string[]=[];
 t.mock.method(globalThis,'fetch',async(url:string)=>{
  calls.push(url);
  if(url===redirect)return new Response(null,{status:302,headers:{location:page}});
  if(url===page)return new Response('<meta property="og:image" content="/patio.jpg">',{headers:{'Content-Type':'text/html'}});
  assert.equal(url,image);return new Response(new Uint8Array(bytes),{headers:{'Content-Type':'image/jpeg'}});
 });
 const result=await loadSourcePhoto(redirect,workerGet);
 assert.equal(result?.source,page);assert.deepEqual(result?.bytes,bytes);assert.deepEqual(calls,[redirect,page,image]);
});

test('an allowed grounding redirect cannot reach a private address or Google photo service',async t=>{
 const redirect='https://vertexaisearch.cloud.google.com/grounding-api-redirect/synthetic';let target='',calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(null,{status:302,headers:{location:target}});});
 for(const url of ['http://127.0.0.1/secret','https://places.googleapis.com/v1/photos','https://lh3.googleusercontent.com/photo']){
  target=url;const before=calls;await assert.rejects(loadSourcePhoto(redirect,workerGet),/Private|Google photos/);assert.equal(calls,before+1);
 }
});

test('passing while loading does not create an idea or retain a late image',async()=>{
 const {trip,id}=fixture();let finish!:(value:typeof photo)=>void;
 let entered!:()=>void;const started=new Promise<void>(resolve=>{entered=resolve;});
 const pending=previewCandidate(id,()=>new Promise(resolve=>{finish=resolve;entered();}));await started;
 mutate(user,{action:'candidateStatus',data:{id,status:'dismissed'}});finish(photo);
 assert.equal(await pending,null);assert.equal(appState(user,trip).ideas.length,0);
 assert.equal((db().prepare('SELECT count(*) n FROM media WHERE trip_id=?').get(trip) as {n:number}).n,0);
});

test('a cached photo and its attachment roll back when scheduling fails',async()=>{
 const {trip,id}=fixture(),image=await previewCandidate(id,async()=>photo);assert.ok(image);
 assert.throws(()=>accept(id,{day_id:randomUUID()}));
 assert.equal(appState(user,trip).ideas.length,0);
 assert.equal((db().prepare('SELECT idea_id FROM media WHERE id=?').get(image.id) as {idea_id:string|null}).idea_id,null);
 const idea=String(accept(id).ideaId);assert.equal(appState(user,trip).ideas.find(i=>i.id===idea)?.media[0].id,image.id);
});

test('Google photo services are rejected before any outgoing request, with no paid fallback',async()=>{
 for(const url of ['https://maps.googleapis.com/maps/api/place/photo?key=unused','https://places.googleapis.com/v1/places/example/photos/example/media','https://lh3.googleusercontent.com/example','https://maps.google.com/example']){
  assert.throws(()=>assertSourcePhotoUrl(new URL(url)),/Google photos/);
  await assert.rejects(publicGet(url,100,0,assertSourcePhotoUrl),/Google photos/);
  assert.equal(await loadSourcePhoto(url),null);
 }
 assert.doesNotThrow(()=>assertSourcePhotoUrl(new URL('https://vertexaisearch.cloud.google/grounding-api-redirect/example')));
 assert.doesNotThrow(()=>assertSourcePhotoUrl(new URL('https://vertexaisearch.cloud.google.com/grounding-api-redirect/example')));
 for(const host of ['vertexaisearch.cloud.google','vertexaisearch.cloud.google.com']){
  for(const url of [`https://${host}/photos/example`,`https://${host}/grounding-api-redirect/`,`http://${host}/grounding-api-redirect/example`])assert.throws(()=>assertSourcePhotoUrl(new URL(url)),/Google photos/);
 }
 await assert.rejects(publicGet('http://127.0.0.1/photo',100,0,assertSourcePhotoUrl),/Private/);
});

after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
