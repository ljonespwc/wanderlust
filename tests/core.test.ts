import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { db,closeDb,now } from '../src/lib/db';
import { appState,mutate,getIdea,getTrip } from '../src/lib/store';
import { publicIp,publicUrl,publicGet } from '../src/lib/public-fetch';
import { saveImage } from '../src/lib/media';
import { resultSchema } from '../src/lib/ai';
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-tests-'));
process.env.WANDERLUST_DATA_DIR=path.join(directory,'data');
process.env.BETTER_AUTH_SECRET='isolated-test-secret-at-least-thirty-two-characters';
process.env.BETTER_AUTH_URL='http://localhost:3326';
process.env.GEMINI_API_KEY='test-only-never-sent';
await import('../scripts/migrate');
const lance={id:'test-lance',name:'Lance'},tina={id:'test-tina',name:'Tina'};
for(const user of [lance,tina])db().prepare('INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt) VALUES (?,?,?,0,?,?)').run(user.id,user.name,`${user.id}@test.invalid`,Date.now(),Date.now());
db().prepare("UPDATE user SET profile_group='original-household'").run();
function trip(){return String(mutate(lance,{action:'createTrip',data:{title:'Temporary trip'}}).tripId);}
function idea(tripId:string,title='Temporary idea'){return String(mutate(lance,{action:'createIdea',data:{trip_id:tripId,title,category:'stay'}}).ideaId);}
function candidate(tripId:string,kind='research',target:string|null=null,existing:string|null=null){
 const jobId=randomUUID(),candidateId=randomUUID();
 db().prepare("INSERT INTO ai_jobs (id,trip_id,user_id,kind,brief,selected_ids,trip_revision,context,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?, 'ready',?,?)").run(jobId,tripId,lance.id,kind,'Test only',JSON.stringify(target?[target]:[]),getTrip(tripId).revision,'{}',now(),now());
 db().prepare('INSERT INTO ai_candidates (id,job_id,trip_id,title,category,reason,details,target_idea_id,target_revision,existing_idea_id,evidence_date,position) VALUES (?,?,?,?,?,?,?,?,?,?,?,0)').run(candidateId,jobId,tripId,'Sourced suggestion','stay','Test rationale','{}',target,target?getIdea(target).revision:null,existing,now());
 return {jobId,candidateId};
}
test('two people keep independent reactions and Pass never deletes the idea',()=>{
 const t=trip(),i=idea(t);
 for(const person of [lance,tina])mutate(person,{action:'reaction',data:{idea_id:i,response:'love',must_do:person===lance}});
 mutate(lance,{action:'priority',data:{idea_id:i,enabled:true}});
 let state=appState(lance,t);assert.equal(state.ideas[0].reactions.filter(r=>r.response==='love').length,2);
 mutate(tina,{action:'reaction',data:{idea_id:i,response:'pass',must_do:false}});
 state=appState(lance,t);assert.equal(state.ideas.length,1);assert.equal(state.ideas[0].reactions.find(r=>r.user_id===lance.id)?.response,'love');assert.equal(state.ideas[0].reactions.find(r=>r.user_id===lance.id)?.must_do,1);
});
test('Scout can research an unsaved idea without creating or changing trip content',()=>{
 const t=trip(),revision=getTrip(t).revision,capture={title:'Serralves Museum',category:'activity',location:'Porto',url:'https://www.serralves.pt/',note:'We want time in the garden.',details:{}};
 const input={trip_id:t,kind:'research',brief:'Fill in this idea',capture};
 const first=mutate(lance,{action:'createJob',data:input});
 assert.equal(mutate(lance,{action:'createJob',data:input}).jobId,first.jobId);
 assert.notEqual(mutate(lance,{action:'createJob',data:{...input,capture:{...capture,note:'Museum only.'}}}).jobId,first.jobId);
 assert.notEqual(mutate(tina,{action:'createJob',data:input}).jobId,first.jobId);
 const state=appState(lance,t);assert.equal(state.ideas.length,0);assert.equal(getTrip(t).revision,revision);
 assert.deepEqual(state.jobs.find(j=>j.id===first.jobId)?.capture,capture);
 mutate(lance,{action:'cancelJob',data:{id:first.jobId}});assert.equal(appState(lance,t).ideas.length,0);
 assert.throws(()=>mutate(lance,{action:'createJob',data:{...input,kind:'day'}}),/one new idea/);
});
test('reviewed capture saves one human find with sources and the final edited fields',()=>{
 const t=trip(),c=candidate(t),capture={title:'My museum idea',category:'activity',url:'',location:'Porto',note:'My own note.',details:{}};
 db().prepare('UPDATE ai_jobs SET context=? WHERE id=?').run(JSON.stringify({capture}),c.jobId);
 const sources=[{title:'Museum website',url:'https://www.serralves.pt/'}];db().prepare('UPDATE ai_candidates SET sources=? WHERE id=?').run(JSON.stringify(sources),c.candidateId);
 const values={id:c.candidateId,same_subject:true,title:'Serralves and its gardens',category:'activity',url:'https://www.serralves.pt/',location:'Porto, Portugal',note:'My own note.',details:{duration:'An afternoon'}};
 const saved=mutate(lance,{action:'acceptCandidate',data:values});assert.equal(mutate(lance,{action:'acceptCandidate',data:values}).ideaId,saved.ideaId);
 const state=appState(lance,t),i=state.ideas[0];assert.equal(state.ideas.length,1);assert.equal(i.origin,'human');assert.equal(i.enriched,1);assert.equal(i.note,values.note);assert.equal(i.category,'activity');assert.equal(i.url,values.url);assert.deepEqual(i.sources,sources);assert.equal(i.details.duration,'An afternoon');assert.equal(i.booked,0);assert.equal(i.reactions.length,0);
});
test('stale idea edits preserve the newer content',()=>{
 const t=trip(),i=idea(t);const data={id:i,revision:1,title:'First edit',category:'stay',url:'',location:'',note:'Saved newer note',details:{},booked:false};
 mutate(lance,{action:'editIdea',data});assert.throws(()=>mutate(tina,{action:'editIdea',data:{...data,title:'Stale edit',note:'Older note'}}),/updated while/);assert.equal(getIdea(i).note,'Saved newer note');
});
test('suggestion acceptance is idempotent and creates no reactions or booking',()=>{
 const t=trip(),c=candidate(t);db().prepare('UPDATE ai_candidates SET gaps=? WHERE id=?').run('Historical price; current availability unknown.',c.candidateId);const a=mutate(tina,{action:'acceptCandidate',data:{id:c.candidateId}}),b=mutate(lance,{action:'acceptCandidate',data:{id:c.candidateId}});
 assert.equal(a.ideaId,b.ideaId);const saved=appState(tina,t).ideas;assert.equal(saved.length,1);assert.equal(saved[0].origin,'ai');assert.equal(saved[0].contributor_id,tina.id);assert.equal(saved[0].booked,0);assert.equal(saved[0].reactions.length,0);
 assert.equal(saved[0].note,'Test rationale');assert.equal(saved[0].details.evidenceNotes,'Historical price; current availability unknown.');assert.ok(saved[0].details.evidenceDate);
});
test('dismiss and undo leave saved ideas alone',()=>{
 const t=trip(),c=candidate(t);mutate(tina,{action:'candidateStatus',data:{id:c.candidateId,status:'dismissed'}});assert.throws(()=>mutate(lance,{action:'acceptCandidate',data:{id:c.candidateId}}),/Undo/);mutate(lance,{action:'candidateStatus',data:{id:c.candidateId,status:'pending'}});assert.equal(appState(lance,t).ideas.length,0);assert.equal(appState(lance,t).candidates[0].status,'pending');
});
test('loving a Scout shop preserves its practical facts and supporting sources',()=>{
 const t=trip(),c=candidate(t);
 const details={address:'Rua do Carmo 17–18, Porto',openingHours:'Published regular hours: Monday–Friday 10:00–13:00 and 14:00–19:00'};
 const sources=[{title:'Shop contact page',url:'https://www.garrafeiracarmo.com/formularios/contactos/1'}];
 db().prepare('UPDATE ai_candidates SET category=?,details=?,sources=? WHERE id=?').run('food',JSON.stringify(details),JSON.stringify(sources),c.candidateId);
 const saved=mutate(lance,{action:'acceptCandidate',data:{id:c.candidateId,reaction:{response:'love'}}});
 const idea=appState(lance,t).ideas.find(i=>i.id===saved.ideaId)!;
 assert.equal(idea.details.address,details.address);assert.equal(idea.details.openingHours,details.openingHours);assert.deepEqual(idea.sources,sources);
 assert.equal(idea.reactions.find(r=>r.user_id===lance.id)?.response,'love');
});
test('loving and prioritizing a suggestion saves one idea with independent personal responses',()=>{
 const t=trip(),c=candidate(t),other=candidate(t);
 const saved=mutate(lance,{action:'acceptCandidate',data:{id:c.candidateId,reaction:{response:'love'}}});
 mutate(tina,{action:'acceptCandidate',data:{id:c.candidateId,priority:true}});
 mutate(lance,{action:'acceptCandidate',data:{id:c.candidateId,priority:true}});
 mutate(lance,{action:'acceptCandidate',data:{id:c.candidateId,reaction:{response:null}}});
 const state=appState(lance,t);assert.equal(state.ideas.length,1);assert.equal(state.dayItems.length,0);
 assert.equal(state.ideas[0].id,saved.ideaId);assert.equal(state.ideas[0].reactions.length,2);
 const mine=state.ideas[0].reactions.find(r=>r.user_id===lance.id)!;assert.equal(mine.response,null);assert.equal(mine.must_do,0);
 const theirs=state.ideas[0].reactions.find(r=>r.user_id===tina.id)!;assert.equal(theirs.response,null);assert.equal(theirs.must_do,1);
 assert.equal(state.candidates.find(v=>v.id===other.candidateId)?.status,'pending');
 mutate(lance,{action:'acceptCandidate',data:{id:c.candidateId,priority:false}});
 assert.equal(appState(lance,t).ideas.length,1);
});
test('adding one Scout suggestion to an existing day saves its time without inventing favourites',()=>{
 const t=trip(),c=candidate(t),other=candidate(t),day=String(mutate(lance,{action:'addDay',data:{trip_id:t,title:'Tuesday'}}).dayId);
 const result=mutate(tina,{action:'acceptCandidate',data:{id:c.candidateId,day_id:day,timing:'Lunch'}});
 mutate(lance,{action:'acceptCandidate',data:{id:c.candidateId,day_id:day}});
 const state=appState(lance,t);assert.equal(result.dayId,day);assert.equal(state.ideas.length,1);assert.equal(state.dayItems.length,1);assert.equal(state.dayItems[0].timing,'Lunch');assert.equal(state.ideas[0].reactions.length,0);
 assert.equal(state.candidates.find(v=>v.id===other.candidateId)?.status,'pending');
});
test('a suggestion can create a day atomically and cannot duplicate it on retry',()=>{
 const t=trip(),c=candidate(t);const data={id:c.candidateId,new_day:{title:'A gentle Tuesday',date:'2027-01-05'},timing:'Morning'};
 const saved=mutate(lance,{action:'acceptCandidate',data});
 assert.throws(()=>mutate(lance,{action:'acceptCandidate',data}),/already has a day/);
 const state=appState(lance,t);assert.equal(state.ideas.length,1);assert.equal(state.days.length,1);assert.equal(state.days[0].id,saved.dayId);assert.equal(state.days[0].date,'2027-01-05');assert.equal(state.dayItems.length,1);assert.equal(state.dayItems[0].idea_id,saved.ideaId);assert.equal(state.dayItems[0].timing,'Morning');
});
test('a failed plan write rolls back the new idea, day, acceptance and activity',()=>{
 const t=trip(),c=candidate(t),activity=db().prepare('SELECT count(*) n FROM activity').get();
 db().exec("CREATE TEMP TRIGGER fail_scout_schedule BEFORE INSERT ON day_items BEGIN SELECT RAISE(ABORT,'test schedule failure'); END");
 try{assert.throws(()=>mutate(lance,{action:'acceptCandidate',data:{id:c.candidateId,new_day:{title:'Must not remain'}}}),/test schedule failure/);}finally{db().exec('DROP TRIGGER fail_scout_schedule');}
 const state=appState(lance,t);assert.equal(state.ideas.length,0);assert.equal(state.days.length,0);assert.equal(state.candidates[0].status,'pending');assert.deepEqual(db().prepare('SELECT count(*) n FROM activity').get(),activity);
});
test('a failed favourite write does not save a partial idea',()=>{
 const t=trip(),c=candidate(t);
 db().exec("CREATE TEMP TRIGGER fail_scout_reaction BEFORE INSERT ON reactions BEGIN SELECT RAISE(ABORT,'test reaction failure'); END");
 try{assert.throws(()=>mutate(tina,{action:'acceptCandidate',data:{id:c.candidateId,reaction:{response:'love'}}}),/test reaction failure/);}finally{db().exec('DROP TRIGGER fail_scout_reaction');}
 const state=appState(lance,t);assert.equal(state.ideas.length,0);assert.equal(state.candidates[0].status,'pending');
});
test('direct Scout planning rejects foreign days and preserves existing booked ideas',()=>{
 const t=trip(),c=candidate(t),foreign=String(mutate(lance,{action:'addDay',data:{trip_id:trip(),title:'Other trip'}}).dayId);
 assert.throws(()=>mutate(lance,{action:'acceptCandidate',data:{id:c.candidateId,day_id:foreign}}),/this trip/);assert.equal(appState(lance,t).ideas.length,0);
 const i=idea(t,'Already booked'),reference=candidate(t,'research',null,i);db().prepare('UPDATE ideas SET booked=1 WHERE id=?').run(i);
 assert.throws(()=>mutate(lance,{action:'acceptCandidate',data:{id:reference.candidateId,new_day:{title:'Do not create'}}}),/booked idea/);
 let state=appState(lance,t);assert.equal(state.ideas.length,1);assert.equal(state.days.length,0);assert.equal(state.candidates.find(v=>v.id===reference.candidateId)?.status,'pending');
 mutate(tina,{action:'acceptCandidate',data:{id:reference.candidateId,reaction:{response:'love'}}});
 state=appState(lance,t);assert.equal(state.ideas.length,1);assert.equal(state.ideas[0].id,i);assert.equal(state.ideas[0].booked,1);assert.equal(state.ideas[0].origin,'human');assert.equal(state.ideas[0].reactions[0].user_id,tina.id);
});
test('extraction preserves authorship and rejects a changed original',()=>{
 const t=trip(),i=idea(t),c=candidate(t,'extract',i);
 mutate(tina,{action:'acceptCandidate',data:{id:c.candidateId,target_revision:1,details:{nights:'3'}}});
 const saved=getIdea(i);assert.equal(saved.contributor_id,lance.id);assert.equal(saved.origin,'human');assert.equal(saved.enriched,1);
 const next=candidate(t,'extract',i);db().prepare('UPDATE ideas SET revision=revision+1 WHERE id=?').run(i);
 assert.throws(()=>mutate(tina,{action:'acceptCandidate',data:{id:next.candidateId,target_revision:3}}),/changed since/);
});
test('day proposals reuse an existing idea and preserve fixed bookings',()=>{
 const t=trip(),i=idea(t),fixed=idea(t,'Booked tour');
 const dayId=String(mutate(lance,{action:'addDay',data:{trip_id:t,title:'Day one'}}).dayId);
 mutate(lance,{action:'schedule',data:{idea_id:fixed,day_id:dayId,timing:'14:00'}});db().prepare('UPDATE ideas SET booked=1 WHERE id=?').run(fixed);
 const c=candidate(t,'day',null,i),revision=getTrip(t).revision;
 mutate(tina,{action:'applyDay',data:{job_id:c.jobId,day_id:dayId,revision,candidate_ids:[c.candidateId]}});
 const state=appState(tina,t);assert.equal(state.ideas.length,2);assert.equal(state.dayItems.find(d=>d.idea_id===fixed)?.timing,'14:00');assert.equal(state.dayItems.find(d=>d.idea_id===i)?.day_id,dayId);assert.equal(getIdea(fixed).booked,1);
 const stale=candidate(t,'day');mutate(lance,{action:'comment',data:{idea_id:i,body:'A new preference'}});
 assert.throws(()=>mutate(tina,{action:'applyDay',data:{job_id:stale.jobId,day_id:dayId,revision:getTrip(t).revision,candidate_ids:[stale.candidateId]}}),/trip changed/);
});
test('cross-trip scheduling is refused',()=>{
 const a=trip(),b=trip(),i=idea(a);const dayId=String(mutate(lance,{action:'addDay',data:{trip_id:b,title:'Other trip'}}).dayId);
 assert.throws(()=>mutate(lance,{action:'schedule',data:{idea_id:i,day_id:dayId}}),/this trip/);
});
test('prices are exact, missing stays unknown, timezone errors are surfaced',()=>{
 const t=trip(),i=String(mutate(lance,{action:'createIdea',data:{trip_id:t,title:'Hotel',category:'stay',details:{price:'123.45',currency:'EUR',priceBasis:'total'}}}).ideaId);
 assert.equal(appState(lance,t).ideas.find(x=>x.id===i)?.details.amount_minor,12345);
 const unknown=idea(t);assert.equal(appState(lance,t).ideas.find(x=>x.id===unknown)?.details.amount_minor,undefined);
 assert.throws(()=>mutate(lance,{action:'createIdea',data:{trip_id:t,title:'Flight',category:'flight',details:{departureZone:'Not/AZone'}}}),/valid time zone/);
 assert.throws(()=>mutate(lance,{action:'createIdea',data:{trip_id:t,title:'Flight',category:'flight',details:{price:'',departureZone:'Not/AZone'}}}),/valid time zone/);
 assert.throws(()=>mutate(lance,{action:'createTrip',data:{title:'Bad dates',start_date:'2027-02-30'}}),/valid date/);
});
test('private networks, local files, encoded addresses and credentials cannot be fetched',async()=>{
 for(const input of ['http://127.0.0.1','http://2130706433','http://[::1]','http://[::ffff:127.0.0.1]','http://100.126.56.31','http://192.168.1.1','file:///etc/passwd','https://hooli.local','https://hooli.tailafc156.ts.net','https://example.com:7100','https://user:password@example.com'])assert.throws(()=>publicUrl(input),/public|Private|Local|Invalid/,input);
 assert.equal(publicIp('8.8.8.8'),true);assert.equal(publicIp('169.254.169.254'),false);await assert.rejects(()=>publicGet('http://localhost'),/Local|Private/);
});
test('invalid AI output is rejected before persistence',()=>{assert.equal(resultSchema.safeParse({summary:'x',candidates:[{title:'x',category:'unknown'}]}).success,false);});
test('a database and photo backup restores independently',async()=>{
 const t=trip(),i=idea(t);
 const pixel=await sharp({create:{width:2,height:2,channels:3,background:'#aabbcc'}}).png().toBuffer();
 const mediaId=await saveImage(pixel,t,i,'Test pixel');
 const destination=path.join(directory,'snapshot');
 execFileSync(process.execPath,['--import','tsx','scripts/backup.ts',destination],{cwd:process.cwd(),env:process.env,stdio:'pipe'});
 const restored=new Database(path.join(destination,'wanderlust.sqlite'),{readonly:true});
 assert.equal(restored.pragma('integrity_check',{simple:true}),'ok');assert.equal((restored.prepare("SELECT value FROM app_settings WHERE key='maintenance'").get() as {value:string}).value,'0');
 const media=restored.prepare('SELECT filename,thumbnail FROM media WHERE id=?').get(mediaId) as {filename:string;thumbnail:string};
 assert.ok((await fs.stat(path.join(destination,'uploads',media.filename))).size>0);assert.ok((await fs.stat(path.join(destination,'uploads',media.thumbnail))).size>0);assert.equal((restored.prepare('SELECT count(*) n FROM reactions').get() as {n:number}).n>0,true);restored.close();
});
test('a second backup cannot clear the first backup’s maintenance lock',async()=>{
 const destination=path.join(directory,'blocked-backup');
 db().prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();
 try{
  assert.throws(()=>execFileSync(process.execPath,['--import','tsx','scripts/backup.ts',destination],{cwd:process.cwd(),env:process.env,stdio:'pipe'}),/backup is already in progress/);
  assert.equal((db().prepare("SELECT value FROM app_settings WHERE key='maintenance'").get() as {value:string}).value,'1');
  await assert.rejects(()=>fs.access(destination));
 }finally{db().prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();}
});
test('a backup releases its own lock if the destination cannot be created',()=>{
 assert.throws(()=>execFileSync(process.execPath,['--import','tsx','scripts/backup.ts',directory],{cwd:process.cwd(),env:process.env,stdio:'pipe'}));
 assert.equal((db().prepare("SELECT value FROM app_settings WHERE key='maintenance'").get() as {value:string}).value,'0');
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
