import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {db,closeDb,now} from '../src/lib/db';
import {appState,mutate,getTrip} from '../src/lib/store';
import {activityLink} from '../src/lib/companion-types';
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-planning-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-planning-test-secret-not-used-by-live';
process.env.GEMINI_API_KEY='test-only-never-sent';
await import('../scripts/migrate');
const lance={id:'planning-lance',name:'Lance'},tina={id:'planning-tina',name:'Tina'};
for(const p of [lance,tina])db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(p.id,p.name,`${p.id}@test.invalid`,Date.now(),Date.now());
const act=(action:string,data:unknown)=>mutate(lance,{action,data});
function fixture(){
 const t=String(act('createTrip',{title:'Isolated Portugal'}).tripId);
 const a=String(act('addDay',{trip_id:t,title:'Porto',date:'2027-04-02'}).dayId),b=String(act('addDay',{trip_id:t,title:'Douro',date:'2027-04-03'}).dayId);
 const idea=(title:string)=>String(act('createIdea',{trip_id:t,title,category:'activity'}).ideaId);
 return {t,a,b,idea};
}
function job(t:string,day:string|null){const id=String(act('createJob',{trip_id:t,kind:'day',brief:'An easy day',planning:{day_id:day,title:'A lovely day',date:'2027-04-02'}}).jobId);db().prepare("UPDATE ai_jobs SET status='ready' WHERE id=?").run(id);return id;}
function candidate(t:string,j:string,existing:string|null=null){const id=randomUUID();db().prepare('INSERT INTO ai_candidates(id,job_id,trip_id,title,category,reason,details,sources,evidence_date,position,existing_idea_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,j,t,'River walk','activity','A riverside afternoon',JSON.stringify({planTime:'Afternoon'}),JSON.stringify([{title:'Source',url:'https://example.com/walk'}]),now(),1,existing);return id;}
const draft=(stops:unknown[]=[])=>({title:'A lovely day',date:'2027-04-02',stops});
const stop=(id:string,timing='Morning')=>({idea_id:id,title:'Saved idea',timing});
const suggestion=(id:string)=>({candidate_id:id,title:'A stroll by the river',timing:'Afternoon'});

test('day names, dates and order are editable; stale edits cannot overwrite them',()=>{
 const {t,a,b}=fixture();const revision=getTrip(t).revision;
 act('editDay',{id:b,revision,title:'Up the river',date:'2027-04-04',position:1});
 let state=appState(lance,t);assert.equal(state.days[0].id,b);assert.equal(state.days[0].date,'2027-04-04');
 assert.throws(()=>act('editDay',{id:a,revision,title:'Stale',date:null,position:1}),/trip changed/);
 assert.equal(appState(lance,t).days[1].title,'Porto');
 assert.throws(()=>act('editDay',{id:a,revision:getTrip(t).revision,title:'Bad date',date:'2027-02-30',position:1}),/valid date/);
});
test('moving a stop preserves its timing and refuses a stale move',()=>{
 const {t,a,b,idea}=fixture(),i=idea('Walk');act('schedule',{idea_id:i,day_id:a,timing:'10:30'});
 act('schedule',{idea_id:i,day_id:b,expected:{day_id:a,timing:'10:30'}});
 assert.equal(appState(lance,t).dayItems[0].timing,'10:30');
 assert.throws(()=>act('schedule',{idea_id:i,day_id:a,expected:{day_id:a,timing:'10:30'}}),/stop moved/);
 act('schedule',{idea_id:i,day_id:b,timing:''});act('schedule',{idea_id:i,day_id:a,expected:{day_id:b,timing:''}});
 assert.equal(appState(lance,t).dayItems[0].day_id,a);
});
test('planning metadata is exposed without leaking the stored AI context',()=>{
 const {t,a}=fixture(),j=job(t,a),state=appState(lance,t),value=state.jobs.find(x=>x.id===j)!;
 assert.equal(value.planning?.day_id,a);assert.equal('context' in value,false);
 assert.throws(()=>act('createJob',{trip_id:t,kind:'research',brief:'x',planning:{day_id:a,title:'x',date:null}}),/day request/);
 const foreign=fixture();assert.throws(()=>act('createJob',{trip_id:t,kind:'day',brief:'x',planning:{day_id:foreign.a,title:'x',date:null}}),/this trip/);
});
test('new AI days save atomically, keep provenance, and cannot be applied twice',()=>{
 const {t,idea}=fixture(),i=idea('A human find'),j=job(t,null),c=candidate(t,j);
 const d=draft([suggestion(c),stop(i,'Evening')]);const before=getTrip(t).revision;
 act('saveDayDraft',{job_id:j,version:1,draft:d});assert.equal(getTrip(t).revision,before);assert.deepEqual(appState(lance,t).jobs.find(x=>x.id===j)?.planning?.draft,d);
 assert.throws(()=>act('saveDayDraft',{job_id:j,version:1,draft:d}),/draft changed/);
 const result=act('applyDayDraft',{job_id:j,version:2,draft:d});assert.equal(act('applyDayDraft',{job_id:j,version:2,draft:d}).dayId,result.dayId);
 const state=appState(lance,t),items=state.dayItems.filter(x=>x.day_id===result.dayId);
 assert.equal(items.length,2);assert.equal(items[0].timing,'Afternoon');assert.equal(items[1].idea_id,i);
 const ai=state.ideas.find(x=>x.id===items[0].idea_id)!;assert.equal(ai.title,'A stroll by the river');assert.equal(ai.origin,'ai');assert.equal(ai.booked,0);assert.equal(ai.reactions.length,0);assert.equal(ai.sources[0].url,'https://example.com/walk');assert.equal(state.ideas.find(x=>x.id===i)?.origin,'human');
});
test('revising a day keeps fixed bookings and leaves removed stops in Ideas',()=>{
 const {t,a,idea}=fixture(),fixed=idea('Booked tour'),old=idea('Old stop');
 act('schedule',{idea_id:fixed,day_id:a,timing:'14:00'});act('schedule',{idea_id:old,day_id:a,timing:'16:00'});db().prepare('UPDATE ideas SET booked=1 WHERE id=?').run(fixed);
 const j=job(t,a),c=candidate(t,j);act('applyDayDraft',{job_id:j,version:1,draft:draft([suggestion(c),stop(fixed,'14:00')])});
 const state=appState(lance,t);assert.equal(state.dayItems.find(x=>x.idea_id===fixed)?.timing,'14:00');assert.equal(state.ideas.find(x=>x.id===fixed)?.booked,1);assert.ok(state.ideas.some(x=>x.id===old));assert.ok(!state.dayItems.some(x=>x.idea_id===old));
});
test('AI cannot remove, retime, or change the date of a booked stop, or pull from another day',()=>{
 const {t,a,b,idea}=fixture(),fixed=idea('Booked'),other=idea('Elsewhere');act('schedule',{idea_id:fixed,day_id:a,timing:'12:00'});act('schedule',{idea_id:other,day_id:b});db().prepare('UPDATE ideas SET booked=1 WHERE id=?').run(fixed);
 const j=job(t,a),c=candidate(t,j);const apply=(d:unknown)=>act('applyDayDraft',{job_id:j,version:1,draft:d});
 assert.throws(()=>apply(draft([suggestion(c)])),/booked/);
 assert.throws(()=>apply(draft([stop(fixed,'13:00')])),/booked/);
 assert.throws(()=>apply({...draft([stop(fixed,'12:00')]),date:'2027-04-05'}),/booked/);
 assert.throws(()=>apply(draft([stop(fixed,'12:00'),stop(other)])),/another day/);
 assert.equal(appState(lance,t).candidates.find(x=>x.id===c)?.status,'pending');assert.equal(appState(lance,t).ideas.length,2);
});
test('stale AI proposals, duplicate references, and cross-trip candidates do not partially save',()=>{
 const {t,a,idea}=fixture(),i=idea('Saved'),j=job(t,a),c=candidate(t,j,i);
 assert.throws(()=>act('applyDayDraft',{job_id:j,version:1,draft:draft([stop(i),suggestion(c)])}),/only once/);
 const foreign=fixture(),fj=job(foreign.t,null),fc=candidate(foreign.t,fj);
 assert.throws(()=>act('applyDayDraft',{job_id:j,version:1,draft:draft([suggestion(c),suggestion(fc)])}),/this draft/);
 assert.equal(appState(lance,t).dayItems.length,0);
 mutate(tina,{action:'comment',data:{idea_id:i,body:'Something changed'}});
 assert.throws(()=>act('applyDayDraft',{job_id:j,version:1,draft:draft([suggestion(c)])}),/trip changed/);
 assert.equal(appState(lance,t).candidates[0].status,'pending');
});
test('refinement carries edited draft and source candidates, and retry keeps its Plan destination',()=>{
 const {t,a}=fixture(),j=job(t,a),c=candidate(t,j),d=draft([suggestion(c)]);
 const next=String(act('createJob',{trip_id:t,kind:'day',brief:'Less walking',parent_id:j,planning:{day_id:a,title:d.title,date:d.date,draft:d}}).jobId);
 let row=db().prepare('SELECT context FROM ai_jobs WHERE id=?').get(next) as {context:string};let context=JSON.parse(row.context);assert.deepEqual(context.refiningDraft,d);assert.equal(context.parent.candidates[0].id,c);assert.equal(context.planning.draft,undefined);
 act('cancelJob',{id:next});act('retryJob',{id:next});row=db().prepare('SELECT context FROM ai_jobs WHERE id=?').get(next) as {context:string};context=JSON.parse(row.context);assert.equal(context.planning.day_id,a);assert.deepEqual(context.refiningDraft,d);
 assert.match(activityLink({id:1,trip_id:t,kind:'scout_ready',entity_id:next,detail:'plan'}),/view=plan/);
});
test('creating a day from an idea is atomic and a stale move cannot leave an empty day',()=>{
 const {t,a,idea}=fixture(),i=idea('A first stop');
 const result=act('schedule',{idea_id:i,day_id:null,expected:null,timing:'Lunch',new_day:{title:'A new day',date:'2027-04-05'}});
 let state=appState(lance,t);assert.equal(state.days.find(d=>d.id===result.dayId)?.title,'A new day');assert.equal(state.dayItems.find(s=>s.idea_id===i)?.timing,'Lunch');
 const count=state.days.length;
 assert.throws(()=>act('schedule',{idea_id:i,day_id:null,expected:null,new_day:{title:'An accidental duplicate'}}),/stop moved/);
 assert.equal(appState(lance,t).days.length,count);
 assert.throws(()=>act('schedule',{idea_id:i,day_id:a,new_day:{title:'Another duplicate'}}),/existing day/);
 assert.equal(appState(lance,t).days.length,count);
});
test('accepting a suggestion into a day is atomic, repeatable, and never moves another day’s stop',()=>{
 const {t,a,b}=fixture(),j=job(t,null),c=candidate(t,j),foreign=fixture();
 assert.throws(()=>act('acceptCandidate',{id:c,day_id:foreign.a}),/this trip/);
 assert.equal(appState(lance,t).candidates.find(x=>x.id===c)?.status,'pending');assert.equal(appState(lance,t).ideas.length,0);
 const saved=act('acceptCandidate',{id:c,day_id:a});assert.equal(saved.dayId,a);
 assert.equal(act('acceptCandidate',{id:c,day_id:a}).ideaId,saved.ideaId);
 assert.equal(appState(lance,t).dayItems.length,1);
 assert.throws(()=>act('acceptCandidate',{id:c,day_id:b}),/already has a day/);
 assert.equal(appState(lance,t).dayItems[0].day_id,a);
 const later=candidate(t,j);act('acceptCandidate',{id:later});assert.equal(appState(lance,t).dayItems.length,1);
});
test('sequential draft autosaves return their version and a stale editor cannot overwrite edits',()=>{
 const {t}=fixture(),j=job(t,null),before=getTrip(t).revision;
 const first=act('saveDayDraft',{job_id:j,version:1,draft:{...draft(),title:'A relaxed morning'}});assert.equal(first.version,2);
 const second=act('saveDayDraft',{job_id:j,version:first.version,draft:{...draft(),title:'A whole day off'}});assert.equal(second.version,3);
 assert.throws(()=>act('saveDayDraft',{job_id:j,version:first.version,draft:{...draft(),title:'Stale edits'}}),/draft changed/);
 assert.equal(appState(lance,t).jobs.find(x=>x.id===j)?.planning?.draft?.title,'A whole day off');assert.equal(getTrip(t).revision,before);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
