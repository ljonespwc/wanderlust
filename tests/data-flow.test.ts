import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {db,closeDb,now} from '../src/lib/db';
import {mutate,appState,getTrip} from '../src/lib/store';
import {previewCandidate,saveImage} from '../src/lib/media';
import {captureContent} from '../src/lib/companion';
import {asUser} from '../src/lib/access';
import {runResearch} from '../src/lib/ai';
import {researchContext,type ResearchContext} from '../src/lib/research-context';
import {HttpError} from '../src/lib/errors';
import {failure} from '../src/lib/http';
import type {Candidate} from '../src/lib/types';
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-data-flow-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-data-flow-test-secret-not-for-live';
process.env.GEMINI_API_KEY='mock-only-never-sent';
await import('../scripts/migrate');
const owner={id:'flow-owner',name:'Owner'},friend={id:'flow-friend',name:'Friend'},other={id:'flow-other',name:'Other'};
for(const p of [owner,friend,other])db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(p.id,p.name,p.id+'@test.invalid',Date.now(),Date.now());
const act=(action:string,data:unknown)=>mutate(owner,{action,data});
const bytes=await sharp({create:{width:640,height:480,channels:3,background:'#785fe3'}}).jpeg().toBuffer();
const photo={bytes,source:'https://example.invalid/original'};
function fixture(){
 const trip=String(act('createTrip',{title:'Temporary test'}).tripId);
 db().prepare("INSERT INTO trip_members VALUES (?,?,'editor')").run(trip,friend.id);
 const idea=String(act('createIdea',{trip_id:trip,title:'Original museum',category:'activity',location:'123 Original St',details:{duration:'Two hours',address:'123 Original St'}}).ideaId);
 return {trip,idea,get:()=>appState(owner,trip).ideas.find(i=>i.id===idea)!};
}
function candidate(trip:string,target?:string){
 const job=String(act('createJob',{trip_id:trip,kind:target?'extract':'research',brief:'Test research',selected_ids:target?[target]:[]}).jobId),id=randomUUID();
 db().prepare("UPDATE ai_jobs SET status='ready' WHERE id=?").run(job);
 const i=appState(owner,trip).ideas.find(i=>i.id===target);
 db().prepare('INSERT INTO ai_candidates(id,job_id,trip_id,title,category,url,location,reason,details,sources,target_idea_id,target_revision,evidence_date,position) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0)').run(id,job,trip,i?.title||'Original Hotel',i?.category||'stay','https://example.invalid/original',i?.location||'100 Original Street','Original description',JSON.stringify({duration:'Three hours',address:i?.location||'100 Original Street'}),JSON.stringify([{title:'Original source',url:'https://example.invalid/original'}]),target||null,i?.revision||null,now());
 return id;
}
const accept=(id:string,extra={})=>act('acceptCandidate',{id,...extra});
const age=(id:string,ms:number)=>db().prepare('UPDATE candidate_photos SET attempted_at=? WHERE candidate_id=?').run(new Date(Date.now()-ms).toISOString(),id);

test('temporary photo failures recover after cooldown, coalesce, then reuse the saved local image',async()=>{
 const {trip}=fixture(),id=candidate(trip);let calls=0;
 await previewCandidate(id,async()=>{calls++;throw new Error('Timeout');});
 assert.equal(appState(owner,trip).candidates.find(c=>c.id===id)?.photo_checked,true);
 assert.equal(await previewCandidate(id,async()=>{calls++;return photo;}),null);assert.equal(calls,1);
 age(id,301_000);assert.equal(appState(owner,trip).candidates.find(c=>c.id===id)?.photo_checked,false);
 const load=async()=>{calls++;return photo;};
 const [a,b]=await Promise.all([previewCandidate(id,load),previewCandidate(id,load)]);assert.ok(a);assert.equal(a.id,b?.id);
 closeDb();assert.equal((await previewCandidate(id,load))?.id,a.id);assert.equal(calls,2);
});
test('empty photos, interrupted downloads, source changes, and repeated errors have bounded recovery',async()=>{
 const {trip}=fixture(),id=candidate(trip);let calls=0;
 const fail=async()=>{calls++;throw new Error('Temporary');};
 for(let n=0;n<3;n++){if(n)age(id,301_000);await previewCandidate(id,fail);}
 age(id,301_000);await previewCandidate(id,fail);assert.equal(calls,3);
 age(id,86_400_001);await previewCandidate(id,async()=>{calls++;return null;});assert.equal(calls,4);
 age(id,301_000);await previewCandidate(id,fail);assert.equal(calls,4);
 db().prepare("UPDATE ai_candidates SET url='https://example.invalid/new' WHERE id=?").run(id);
 await previewCandidate(id,async()=>{calls++;return null;});assert.equal(calls,5);
 db().prepare("UPDATE candidate_photos SET status='pending',attempts=1 WHERE candidate_id=?").run(id);age(id,301_000);
 assert.ok(await previewCandidate(id,async()=>photo));
});
test('changing a suggestion subject requires a choice and drops old evidence, cached photos, and unchanged notes',async()=>{
 const {trip}=fixture(),id=candidate(trip);await previewCandidate(id,async()=>photo);
 assert.throws(()=>accept(id,{title:'Different Hotel'}),/still the same place/);
 const saved=String(accept(id,{title:'Different Hotel',location:'200 Other Street',same_subject:false,details:{duration:'Three hours',address:'100 Original Street',access:'My manually added note'}}).ideaId);
 const idea=appState(owner,trip).ideas.find(i=>i.id===saved)!;
 assert.deepEqual(idea.sources,[]);assert.equal(idea.note,'');assert.equal(idea.url,'');assert.equal(idea.details.duration,undefined);assert.equal(idea.details.address,undefined);assert.equal(idea.details.evidenceDate,undefined);assert.equal(idea.details.access,'My manually added note');assert.equal(idea.media.length,0);
});
test('a late photo cannot attach to a different subject; manual photos still win',async()=>{
 const {trip}=fixture(),id=candidate(trip);let finish!:(photo:typeof photoValue)=>void;const photoValue=photo;
 let entered!:()=>void;const started=new Promise<void>(resolve=>{entered=resolve;});
 const pending=previewCandidate(id,()=>new Promise(resolve=>{finish=resolve;entered();}));await started;
 const saved=String(accept(id,{title:'Different Hotel',same_subject:false,note:'My own note.'}).ideaId);
 const manual=await saveImage(bytes,trip,saved,'My photo','',owner.id,true);finish(photo);await pending;
 const idea=appState(owner,trip).ideas.find(i=>i.id===saved)!;assert.equal(idea.media.length,1);assert.equal(idea.media[0].id,manual);assert.equal(idea.note,'My own note.');
 const second=candidate(trip);let finishSecond!:(value:typeof photo)=>void;let enteredSecond!:()=>void;const secondStarted=new Promise<void>(resolve=>{enteredSecond=resolve;});const download=previewCandidate(second,()=>new Promise(resolve=>{finishSecond=resolve;enteredSecond();}));await secondStarted;
 const other=String(accept(second,{title:'Another Place',same_subject:false}).ideaId);finishSecond(photo);await download;
 assert.equal(appState(owner,trip).ideas.find(i=>i.id===other)!.media.length,0);
});
test('a wording-only edit deliberately keeps its source facts and photo',async()=>{
 const {trip}=fixture(),id=candidate(trip),image=await previewCandidate(id,async()=>photo);
 const saved=String(accept(id,{title:'Original Hotel — by the water',same_subject:true}).ideaId),idea=appState(owner,trip).ideas.find(i=>i.id===saved)!;
 assert.equal(idea.details.duration,'Three hours');assert.equal(idea.media[0].id,image?.id);assert.equal(idea.sources.length,1);
});
test('Scout details survive map/photo/reaction changes and retain the latest internal metadata',async()=>{
 const {trip,idea,get}=fixture(),id=candidate(trip,idea);
 act('linkPlace',{id:idea,revision:get().revision,place_id:'ChIJtestpin12345'});
 const photoId=await saveImage(bytes,trip,idea,'Manual photo','',owner.id,true);
 act('reaction',{idea_id:idea,response:'love'});
 accept(id,{target_revision:get().revision,title:get().title});
 assert.equal(get().details.duration,'Three hours');assert.equal(get().details._placeId,'ChIJtestpin12345');assert.equal(get().details._photoId,photoId);assert.equal(get().reactions[0].response,'love');
});
test('review conflicts expose a stable code without changing ordinary API error responses',async()=>{
 const response=failure(new HttpError('Review your edits.',409,'DETAILS_CHANGED'));
 assert.equal(response.status,409);assert.deepEqual(await response.json(),{error:'Review your edits.',code:'DETAILS_CHANGED'});
 assert.deepEqual(await failure(new HttpError('Check this field.')).json(),{error:'Check this field.'});
});
test('changed facts require explicit review, stale confirmations and changed subjects stay protected',()=>{
 const {trip,idea,get}=fixture(),id=candidate(trip,idea);
 act('editIdea',{...get(),booked:false,details:{duration:'My new timing'}});
 assert.throws(()=>accept(id,{target_revision:get().revision}),error=>error instanceof HttpError&&error.status===409&&error.code==='DETAILS_CHANGED');
 const revision=get().revision;act('editIdea',{...get(),booked:false,details:{duration:'Another edit'}});
 assert.throws(()=>accept(id,{target_revision:revision,confirm_changes:true}),/changed/);
 accept(id,{target_revision:get().revision,confirm_changes:true});assert.equal(get().details.duration,'Three hours');
 const next=candidate(trip,idea);act('editIdea',{...get(),booked:false,title:'Different museum'});
 assert.throws(()=>accept(next,{target_revision:get().revision,confirm_changes:true}),/place or its booking changed/);
});
function dayJob(trip:string,day:string){const job=String(act('createJob',{trip_id:trip,kind:'day',brief:'Draft',planning:{day_id:day,title:'A day',date:'2027-01-07'}}).jobId);db().prepare("UPDATE ai_jobs SET status='ready' WHERE id=?").run(job);return job;}
test('older day proposals can still add stops after unrelated reactions',()=>{
 const {trip,idea}=fixture(),day=String(act('addDay',{trip_id:trip,title:'Museum day',date:'2027-01-07'}).dayId);
 const id=candidate(trip),job=(db().prepare('SELECT job_id FROM ai_candidates WHERE id=?').get(id) as {job_id:string}).job_id;
 db().prepare("UPDATE ai_jobs SET kind='day' WHERE id=?").run(job);
 act('reaction',{idea_id:idea,response:'interested'});
 act('applyDay',{job_id:job,day_id:day,revision:getTrip(trip).revision,candidate_ids:[id]});
 assert.equal(appState(owner,trip).dayItems.length,1);
});
test('reaction, photo, and pin changes no longer block a day draft',async()=>{
 const {trip,idea,get}=fixture(),day=String(act('addDay',{trip_id:trip,title:'A day',date:'2027-01-07'}).dayId),job=dayJob(trip,day);
 act('reaction',{idea_id:idea,response:'interested'});act('linkPlace',{id:idea,revision:get().revision,place_id:'ChIJtestpin12345'});await saveImage(bytes,trip,idea,'Photo','',owner.id,true);
 assert.equal(appState(owner,trip).jobs.find(j=>j.id===job)!.plan_conflict,false);
 act('applyDayDraft',{job_id:job,version:1,draft:{title:'A day',date:'2027-01-07',stops:[{idea_id:idea,title:'Museum',timing:'Morning'}]}});
 assert.equal(appState(owner,trip).dayItems[0].idea_id,idea);
});
test('day changes require review and fixed bookings remain protected even after review',()=>{
 const {trip,idea}=fixture(),day=String(act('addDay',{trip_id:trip,title:'A day',date:'2027-01-07'}).dayId),job=dayJob(trip,day);
 const draft={title:'A day',date:'2027-01-07',stops:[{idea_id:idea,title:'Museum',timing:'Morning'}]};
 act('editDay',{id:day,revision:getTrip(trip).revision,title:'A changed day',date:'2027-01-07'});
 assert.equal(appState(owner,trip).jobs.find(j=>j.id===job)!.plan_conflict,true);
 assert.throws(()=>act('applyDayDraft',{job_id:job,version:1,draft}),/plan changed/);
 const revision=getTrip(trip).revision;act('comment',{idea_id:idea,body:'An intervening action'});
 assert.throws(()=>act('applyDayDraft',{job_id:job,version:1,draft,confirm_revision:revision}),/plan changed/);
 act('applyDayDraft',{job_id:job,version:1,draft,confirm_revision:getTrip(trip).revision});
 const next=dayJob(trip,day);db().prepare('UPDATE ideas SET booked=1 WHERE id=?').run(idea);
 assert.throws(()=>act('applyDayDraft',{job_id:next,version:1,draft:{...draft,stops:[]},confirm_revision:getTrip(trip).revision}),/booked stops/);
 assert.equal(appState(owner,trip).dayItems[0].idea_id,idea);
});
test('creation retries survive reconnect and do not duplicate activity; different submissions stay distinct',()=>{
 const {trip}=fixture();
 for(const action of ['createIdea','addDay']){
  const data={trip_id:trip,entry_id:randomUUID(),title:'Same name',category:'activity',date:'2027-01-07'};
  const first=act(action,data),activity=db().prepare('SELECT * FROM activity').all();closeDb();
  assert.deepEqual(act(action,data),first);assert.deepEqual(db().prepare('SELECT * FROM activity').all(),activity);
  assert.notDeepEqual(act(action,{...data,entry_id:randomUUID()}),first);
  assert.throws(()=>mutate(other,{action,data}),/not found/);
  assert.notDeepEqual(mutate(friend,{action,data}),first);
 }
});
test('activity snapshots are trip-scoped, retain shared notifications, and reject outsiders',()=>{
 const {trip,idea}=fixture(),foreign=String(mutate(other,{action:'createTrip',data:{title:'Unrelated'}}).tripId);
 assert.deepEqual(captureContent().trips,[]);
 const content=asUser(owner,()=>captureContent(trip));assert.deepEqual(content.trips.map(t=>t.id),[trip]);assert.ok(content.ideas.every(i=>i.trip_id===trip));
 assert.throws(()=>asUser(owner,()=>captureContent(foreign)),/not found/);
 const foreignBefore=asUser(other,()=>captureContent(foreign));act('reaction',{idea_id:idea,response:'love'});
 assert.deepEqual(asUser(other,()=>captureContent(foreign)),foreignBefore);
 assert.ok(appState(friend,trip).companion.activity.some(a=>a.entity_id===idea&&a.kind==='reaction'));
});
test('all research paths and nested refinement context exclude structured private references',async()=>{
 const {trip,idea}=fixture(),marker='PRIVATE-BOOKING-REFERENCE-TEST';
 act('createIdea',{trip_id:trip,title:'Booked flight',category:'flight',booked:true,note:marker,details:{confirmation:marker,bookingReference:marker,_internalToken:marker,origin:'YVR',destination:'OGG',departure:'2027-01-04T10:00'}});
 const state=appState(owner,trip),base={...state,dismissed:[],parent:{id:'parent',kind:'research',brief:'A prior query',summary:'Keep this context',candidates:[{id:'parent-idea',title:'Parent place',category:'activity',details:{confirmation:marker,duration:'One hour'},context:{private:marker}} as unknown as Candidate],context:{private:marker}}} as unknown as ResearchContext;
 base.travelStyle={...base.travelStyle,updatedAt:now(),dietary:'Vegetarian options'};
 const safe=researchContext(base,'day',[idea],state.ideas);assert.ok(!JSON.stringify(safe).includes(marker));assert.match(JSON.stringify(safe),/YVR/);assert.match(JSON.stringify(safe),/Keep this context/);assert.match(JSON.stringify(safe.travelStyle),/Vegetarian/);
 const original=global.fetch;let requests=0;
 try{
  global.fetch=async(input,init)=>{
   assert.match(String(input),/generativelanguage.googleapis.com/);assert.ok(!String(init?.body).includes(marker));assert.ok(!String(init?.body).includes('for Lance and Tina'));
   requests++;return Response.json({candidates:[{content:{parts:[{text:requests%2?'A short proposal.':JSON.stringify({summary:'A short proposal.',candidates:[]})}]},finishReason:'STOP'}]});
  };
  for(const kind of ['research','similar','compare','day','extract'])await runResearch({id:'test',trip_id:trip,user_id:owner.id,kind,brief:'Test',selected_ids:JSON.stringify(kind==='day'?[]:[idea]),context:JSON.stringify(base),attempt:1},new AbortController().signal);
 }finally{global.fetch=original;}
 assert.equal(requests,10);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
