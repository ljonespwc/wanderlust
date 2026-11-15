import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {db,closeDb} from '../src/lib/db';
import {asUser} from '../src/lib/access';
import {appState,mutate} from '../src/lib/store';
import {locateIdea} from '../src/lib/map-pins';
import {mapAddress,matchMapPlace,mapSearchQuery,type Place} from '../src/lib/place-types';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-map-pins-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-pin-tests-not-live';
process.env.GOOGLE_MAPS_SERVER_KEY='test-only-never-sent';
await import('../scripts/migrate');
const person={id:'pin-test-user',name:'Test'};
db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(person.id,person.name,'pin-test@example.invalid',Date.now(),Date.now());
const act=(action:string,data:unknown)=>mutate(person,{action,data});
const trip=String(act('createTrip',{title:'Pin test'}).tripId);
const whaler={title:"The Whaler on Ka'anapali Beach",category:'stay',location:'2481 Ka’anapali Parkway Lahaina, HI 96761'};
const found:Place={id:'ChIJwhaler12345',name:'The Whaler on Kaanapali Beach',address:'2481 Kaanapali Pkwy, Lahaina, HI 96761, USA',location:{lat:20.923,lng:-156.694},mapsUrl:'https://maps.google.com/example'};
const create=(overrides:Record<string,unknown>={})=>String(act('createIdea',{trip_id:trip,...whaler,...overrides}).ideaId);
const saved=(id:string)=>appState(person,trip).ideas.find(i=>i.id===id)!;
const locate=(id:string)=>asUser(person,()=>locateIdea(trip,id));
function provider(places:Place[]){return Response.json({places:places.map(p=>({id:p.id,displayName:{text:p.name},formattedAddress:p.address,location:p.location?{latitude:p.location.lat,longitude:p.location.lng}:undefined,types:p.isArea?['locality']:['lodging']}))});}

test('specific places require a unique matching name, street address, and valid coordinates',()=>{
 assert.equal(matchMapPlace(whaler,[found]),found);
 const branded={...found,name:'Aston at The Whaler on Kaanapali Beach'};
 assert.equal(matchMapPlace(whaler,[{...found,id:'ChIJunit12345',name:'The Whaler Resort',address:'2481 Kaanapali Pkwy #1064, Lahaina, HI 96761, USA'},branded]),branded);
 assert.equal(matchMapPlace({...whaler,title:branded.name},[found]),found);
 assert.equal(matchMapPlace(whaler,[{...branded,address:'999 Other Road, Lahaina, HI 96761'}]),undefined);
 const resort={title:'OUTRIGGER Honua Kai Resort & Spa',category:'stay',location:'130 Kai Malina Parkway, Lahaina, HI 96761'};
 const p={...found,name:'Outrigger Honua Kai Resort and Spa',address:'130 Kai Malina Pkwy, Lahaina, HI 96761, USA'};
 assert.equal(matchMapPlace(resort,[p]),p);
 for(const mismatch of [{...found,name:'Whaler Village'},{...found,address:'2482 Kaanapali Pkwy, Lahaina, HI 96761, USA'},{...found,address:'2481 Kaanapali Pkwy, Another Town, HI 96761, USA'},{...found,isArea:true},{...found,location:undefined},{...found,location:{lat:95,lng:10}}])assert.equal(matchMapPlace(whaler,[mismatch]),undefined);
 assert.equal(matchMapPlace(whaler,[found,{...found,id:'ChIJotherwhaler12345'}]),undefined);
 assert.equal(matchMapPlace({title:'Farm Palm Springs',category:'food',location:'6 La Plaza, Palm Springs, CA 92262'},[{...found,name:'Farm',address:'6 La Plaza, Palm Springs, CA 92262, USA'}])?.name,'Farm');
});
test('broad, multi-stop, and transport ideas do not qualify; a practical address does',()=>{
 for(const idea of [{...whaler,location:'Kaanapali, Maui'},{...whaler,category:'flight'},{...whaler,category:'train'},{...whaler,location:'101 N Museum Dr & 300 S Palm Canyon Dr, Palm Springs'},{...whaler,location:'101 Museum Dr; 300 Palm Canyon Dr, Palm Springs'}])assert.equal(mapAddress(idea),'');
 assert.equal(mapAddress({...whaler,location:'Maui',details:{address:whaler.location}}),whaler.location);
 assert.equal(mapAddress({...whaler,details:{address:'130 Kai Malina Parkway, Lahaina, HI 96761'}}),'');
 assert.equal(mapSearchQuery({...whaler,category:'activity'}),`${whaler.title} ${whaler.location}`);
 assert.equal(mapSearchQuery({title:'Explore west Maui',category:'activity',location:'West Maui'}),'West Maui');
});
test('concurrent requests share one search, save the pin, reuse coordinates, and preserve idea data',async t=>{
 const original=global.fetch;t.after(()=>{global.fetch=original;});let calls=0;
 global.fetch=async(_,init)=>{calls++;assert.equal((init?.headers as Record<string,string>)['X-Goog-FieldMask'].includes('photos'),false);return provider([found]);};
 const id=create({note:'Keep my note',details:{access:'My own detail'},booked:true});
 act('reaction',{idea_id:id,response:'love'});
 const before=saved(id),[a,b]=await Promise.all([locate(id),locate(id)]);
 assert.equal(calls,1);assert.equal(a.id,found.id);assert.deepEqual(b,a);assert.deepEqual(a.location,found.location);
 const after=saved(id);assert.equal(after.details._placeId,found.id);assert.equal(after.details.access,'My own detail');assert.equal(after.note,before.note);assert.equal(after.booked,before.booked);assert.deepEqual(after.reactions,before.reactions);assert.equal(after.revision,before.revision+1);assert.equal(a.revision,after.revision);
 assert.equal(Object.keys(after.details).some(k=>/latitude|longitude|rating|photo/.test(k)),false);
 closeDb();assert.equal((await locate(id)).id,found.id);assert.equal(calls,1);
});
test('unmatched and ambiguous attempts survive reload without repeated provider searches',async t=>{
 const original=global.fetch;t.after(()=>{global.fetch=original;});let calls=0;
 global.fetch=async()=>{calls++;return provider([found,{...found,id:'ChIJsecondwhaler12345'}]);};
 const id=create();assert.equal((await locate(id)).status,'choose');closeDb();assert.equal((await locate(id)).status,'choose');assert.equal(calls,1);assert.equal(saved(id).details._placeId,undefined);
 // A real address edit makes the old attempt irrelevant.
 act('editIdea',{...saved(id),booked:false,location:'2481 Kaanapali Pkwy, Lahaina, HI 96761'});
 global.fetch=async()=>{calls++;return provider([found]);};
 assert.equal((await locate(id)).id,found.id);assert.equal(calls,2);
});
test('failed lookups back off across reloads and recover without saving a false pin',async t=>{
 const original=global.fetch;t.after(()=>{global.fetch=original;});let calls=0;
 global.fetch=async()=>{calls++;return Response.json({error:{message:'private provider message'}},{status:429});};
 const id=create();assert.deepEqual(await locate(id),{status:'unavailable'});closeDb();assert.deepEqual(await locate(id),{status:'unavailable'});assert.equal(calls,1);assert.equal(saved(id).details._placeId,undefined);
 db().prepare("UPDATE ideas SET details=json_set(details,'$._pinLookupAt',?) WHERE id=?").run(Date.now()-6*60*1000,id);
 global.fetch=async()=>{calls++;return provider([found]);};assert.equal((await locate(id)).id,found.id);assert.equal(calls,2);
});
test('broad, passed, and transport ideas never launch automatic searches',async t=>{
 const original=global.fetch;t.after(()=>{global.fetch=original;});let calls=0;
 global.fetch=async()=>{calls++;throw new Error('No request expected');};
 for(const props of [{location:'Maui'},{category:'flight'},{category:'train'},{location:'101 Museum Dr & 300 Canyon Dr, Palm Springs'}])assert.equal((await locate(create(props))).status,'choose');
 const id=create();act('reaction',{idea_id:id,response:'pass'});assert.equal((await locate(id)).status,'choose');assert.equal(calls,0);
});
test('manual pin correction wins over an in-flight automatic match',async t=>{
 const original=global.fetch;t.after(()=>{global.fetch=original;});let release!:(r:Response)=>void;
 let entered!:()=>void;const started=new Promise<void>(resolve=>{entered=resolve;});
 global.fetch=()=>new Promise(resolve=>{release=resolve;entered();});
 const id=create(),lookup=locate(id);await started;
 act('linkPlace',{id,revision:saved(id).revision,place_id:'ChIJmanualChoice12345',pin_kind:'area'});
 release(provider([found]));await lookup;
 assert.equal(saved(id).details._placeId,'ChIJmanualChoice12345');assert.equal(saved(id).details._pinKind,'area');
});
test('edits and vetoes during a search prevent an obsolete pin from being saved',async t=>{
 const original=global.fetch;t.after(()=>{global.fetch=original;});let release!:(r:Response)=>void;
 for(const change of ['address','pass']){
  let entered!:()=>void;const started=new Promise<void>(resolve=>{entered=resolve;});
  global.fetch=()=>new Promise(resolve=>{release=resolve;entered();});
  const id=create(),lookup=locate(id);await started;
  if(change==='address')act('editIdea',{...saved(id),booked:false,location:'130 Kai Malina Parkway, Lahaina, HI 96761'});
  else act('reaction',{idea_id:id,response:'pass'});
  release(provider([found]));await lookup;assert.equal(saved(id).details._placeId,undefined);
 }
});
test('non-location edits made during lookup are retained',async t=>{
 const original=global.fetch;t.after(()=>{global.fetch=original;});let release!:(r:Response)=>void;
 let entered!:()=>void;const started=new Promise<void>(resolve=>{entered=resolve;});
 global.fetch=()=>new Promise(resolve=>{release=resolve;entered();});
 const id=create(),lookup=locate(id);await started;act('editIdea',{...saved(id),booked:false,note:'Changed during lookup'});
 release(provider([found]));await lookup;assert.equal(saved(id).note,'Changed during lookup');assert.equal(saved(id).details._placeId,found.id);
});
test('editing the place identity invalidates its pin; editing notes keeps it',()=>{
 const id=create();act('linkPlace',{id,revision:1,place_id:found.id});
 act('editIdea',{...saved(id),booked:false,note:'A note'});assert.equal(saved(id).details._placeId,found.id);
 act('editIdea',{...saved(id),booked:false,title:'A different hotel'});assert.equal(saved(id).details._placeId,undefined);
});
test('automatic matching is trip-scoped and cannot be used by another account',async t=>{
 const original=global.fetch;t.after(()=>{global.fetch=original;});let calls=0;
 global.fetch=async()=>{calls++;return provider([found]);};const id=create();
 await assert.rejects(()=>asUser({id:'outsider',name:'Other'},()=>locateIdea(trip,id)),/not found/);
 await assert.rejects(()=>asUser(person,()=>locateIdea(trip,'foreign-idea')),/this trip/);
 const other=String(act('createTrip',{title:'Other trip'}).tripId);
 await assert.rejects(()=>asUser(person,()=>locateIdea(other,id)),/this trip/);assert.equal(calls,0);
});
test('Scout address updates and editing a suggestion invalidate the old pin',()=>{
 const id=create({details:{address:whaler.location}});act('linkPlace',{id,revision:1,place_id:found.id});
 function candidate(target:string|null){
  const job=randomUUID(),cid=randomUUID(),stamp=new Date().toISOString();
  db().prepare("INSERT INTO ai_jobs(id,trip_id,user_id,kind,brief,selected_ids,trip_revision,context,status,created_at,updated_at) VALUES(?,?,?,'research','Test','[]',1,'{}','ready',?,?)").run(job,trip,person.id,stamp,stamp);
  db().prepare('INSERT INTO ai_candidates(id,job_id,trip_id,title,category,url,location,reason,details,target_idea_id,target_revision,evidence_date,position) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0)').run(cid,job,trip,whaler.title,'stay','https://example.com/',whaler.location,'Test',JSON.stringify(target?{address:'130 Kai Malina Parkway, Lahaina, HI 96761'}:{_placeId:found.id}),target,target?saved(target).revision:null,stamp);
  return cid;
 }
 act('acceptCandidate',{id:candidate(id),target_revision:saved(id).revision});
 assert.equal(saved(id).details._placeId,undefined);assert.equal(saved(id).details.address,'130 Kai Malina Parkway, Lahaina, HI 96761');
 const result=act('acceptCandidate',{id:candidate(null),same_subject:false,location:'130 Kai Malina Parkway, Lahaina, HI 96761'});
 assert.equal(saved(String(result.ideaId)).details._placeId,undefined);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
