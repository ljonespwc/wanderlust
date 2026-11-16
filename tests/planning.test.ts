import {previewPlanMove,applyPlanUpdate,planSnapshot,samePlan,type PlanUpdate} from '../src/lib/plan-update';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {db,closeDb,now} from '../src/lib/db';
import {appState,mutate,getTrip} from '../src/lib/store';
import {activityLink} from '../src/lib/companion-types';
import {calendarDayTitle,dayName,dayLabel,duplicateDayDates,missingDaysLabel,conflictingDayDates,moveDayBefore,positionDatedDay,sortDatedDays,tripDayDates,fixedBookingDays} from '../src/lib/day-order';
import {projectTripPage,emptyTripPageOptions} from '../src/lib/trip-page-view';
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-planning-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-planning-test-secret-not-used-by-live';
process.env.GEMINI_API_KEY='test-only-never-sent';
await import('../scripts/migrate');
const lance={id:'planning-lance',name:'Lance'},tina={id:'planning-tina',name:'Tina'};
for(const p of [lance,tina])db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(p.id,p.name,`${p.id}@test.invalid`,Date.now(),Date.now());
db().prepare("UPDATE user SET profile_group='original-household'").run();
const act=(action:string,data:unknown)=>mutate(lance,{action,data});
function fixture(){
 const t=String(act('createTrip',{title:'Isolated Portugal'}).tripId);
 const a=String(act('addDay',{trip_id:t,title:'Porto',date:'2027-04-02'}).dayId),b=String(act('addDay',{trip_id:t,title:'Douro',date:'2027-04-03'}).dayId);
 const idea=(title:string)=>String(act('createIdea',{trip_id:t,title,category:'activity'}).ideaId);
 return {t,a,b,idea};
}
test('Pass hides a scheduled idea for both people without deleting its saved place; each person controls their own Pass',()=>{
 const {t,a,idea}=fixture(),i=idea('Keep my details');act('schedule',{idea_id:i,day_id:a,timing:'Lunch'});
 const original=db().prepare('SELECT * FROM day_items WHERE idea_id=?').get(i);
 act('reaction',{idea_id:i,response:'pass',must_do:false});
 assert.equal(appState(lance,t).dayItems.length,0);assert.equal(appState(tina,t).dayItems.length,0);
 assert.equal(appState(lance,t).trips.find(x=>x.id===t)?.idea_count,0);
 assert.deepEqual(db().prepare('SELECT * FROM day_items WHERE idea_id=?').get(i),original);
 assert.equal(appState(lance,t).ideas[0].title,'Keep my details');
 mutate(tina,{action:'reaction',data:{idea_id:i,response:'pass',must_do:false}});
 act('reaction',{idea_id:i,response:null,must_do:false});assert.equal(appState(lance,t).dayItems.length,0);
 mutate(tina,{action:'reaction',data:{idea_id:i,response:null,must_do:false}});
 assert.deepEqual(appState(lance,t).dayItems[0],original);
});
test('stale Scout and scheduling actions cannot re-add a passed idea',()=>{
 const {t,a,idea}=fixture(),i=idea('Passed stop'),j=job(t,a),c=candidate(t,j,i);
 act('acceptCandidate',{id:c});act('reaction',{idea_id:i,response:'pass',must_do:false});
 assert.throws(()=>act('schedule',{idea_id:i,day_id:a}),/was passed/);
 const count=appState(lance,t).days.length;
 assert.throws(()=>act('schedule',{idea_id:i,day_id:null,new_day:{title:'No accidental day'}}),/was passed/);
 assert.equal(appState(lance,t).days.length,count);
 assert.throws(()=>act('acceptCandidate',{id:c,reaction:{response:'love'},day_id:a}),/was passed/);
 assert.throws(()=>act('saveDayDraft',{job_id:j,version:1,draft:draft([stop(i)])}),/was passed/);
 assert.throws(()=>act('createJob',{trip_id:t,kind:'research',brief:'Use this',selected_ids:[i]}),/was passed/);
 assert.equal(appState(lance,t).ideas[0].reactions[0].response,'pass');
});
test('new and retried Scout requests exclude passed ideas and retain them only as suggestions to avoid',()=>{
 const {t,a,idea}=fixture(),i=idea('Passed walk'),keep=idea('Keep this');act('schedule',{idea_id:i,day_id:a});
 act('reaction',{idea_id:i,response:'pass',must_do:false});
 const j=String(act('createJob',{trip_id:t,kind:'research',brief:'Some other ideas'}).jobId);
 const context=()=>JSON.parse((db().prepare('SELECT context FROM ai_jobs WHERE id=?').get(j) as {context:string}).context);
 assert.deepEqual(context().ideas.map((x:{id:string})=>x.id),[keep]);assert.deepEqual(context().dayItems,[]);
 assert.equal(context().dismissed[0].title,'Passed walk');
 act('reaction',{idea_id:keep,response:'pass',must_do:false});act('cancelJob',{id:j});act('retryJob',{id:j});
 assert.deepEqual(context().ideas,[]);assert.equal(context().dismissed.length,2);
});
test('reordering active stops skips archived stops and a later day revision preserves the archive',()=>{
 const {t,a,idea}=fixture(),first=idea('First'),hidden=idea('Hidden'),last=idea('Last');
 for(const i of [first,hidden,last])act('schedule',{idea_id:i,day_id:a,timing:i===hidden?'14:00':''});
 db().prepare('UPDATE ideas SET booked=1 WHERE id=?').run(hidden);
 act('reaction',{idea_id:hidden,response:'pass',must_do:false});
 act('schedule',{idea_id:last,day_id:a,direction:'up'});
 assert.deepEqual(appState(lance,t).dayItems.map(s=>s.idea_id),[last,first]);
 const archived=db().prepare('SELECT * FROM day_items WHERE idea_id=?').get(hidden);
 const j=job(t,a);act('applyDayDraft',{job_id:j,version:1,draft:draft([stop(last),stop(first)])});
 assert.deepEqual(db().prepare('SELECT * FROM day_items WHERE idea_id=?').get(hidden),archived);
 act('reaction',{idea_id:hidden,response:null,must_do:false});
 assert.equal(appState(lance,t).dayItems.find(s=>s.idea_id===hidden)?.timing,'14:00');
 assert.equal(appState(lance,t).ideas.find(s=>s.id===hidden)?.booked,1);
});
function job(t:string,day:string|null){const id=String(act('createJob',{trip_id:t,kind:'day',brief:'An easy day',planning:{day_id:day,title:'A lovely day',date:'2027-04-02'}}).jobId);db().prepare("UPDATE ai_jobs SET status='ready' WHERE id=?").run(id);return id;}
function candidate(t:string,j:string,existing:string|null=null){const id=randomUUID();db().prepare('INSERT INTO ai_candidates(id,job_id,trip_id,title,category,reason,details,sources,evidence_date,position,existing_idea_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,j,t,'River walk','activity','A riverside afternoon',JSON.stringify({planTime:'Afternoon'}),JSON.stringify([{title:'Source',url:'https://example.com/walk'}]),now(),1,existing);return id;}
const draft=(stops:unknown[]=[])=>({title:'A lovely day',date:'2027-04-02',stops});
const stop=(id:string,timing='Morning')=>({idea_id:id,title:'Saved idea',timing});
const suggestion=(id:string)=>({candidate_id:id,same_subject:true,title:'A stroll by the river',timing:'Afternoon'});

test('editing a date repositions that day; stale edits cannot overwrite it',()=>{
 const {t,a,b}=fixture();const revision=getTrip(t).revision;
 act('editDay',{id:a,revision,title:'Up the river',date:'2027-04-04'});
 const state=appState(lance,t);assert.deepEqual(state.days.map(d=>d.id),[b,a]);assert.equal(state.days[1].date,'2027-04-04');
 assert.throws(()=>act('editDay',{id:a,revision,title:'Stale',date:null}),/trip changed/);
 assert.equal(appState(lance,t).days[1].title,'Up the river');
 assert.throws(()=>act('editDay',{id:a,revision:getTrip(t).revision,title:'Bad date',date:'2027-02-30'}),/valid date/);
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
test('removing a stop preserves the saved idea and refuses to unschedule a concurrent move',()=>{
 const {t,a,b,idea}=fixture(),i=idea('Keep this walk');
 act('reaction',{idea_id:i,response:'love',must_do:true});act('comment',{idea_id:i,body:'Keep this for another afternoon.'});
 act('schedule',{idea_id:i,day_id:a,timing:'Lunch'});
 const saved=appState(lance,t);
 act('schedule',{idea_id:i,day_id:null,expected:{day_id:a,timing:'Lunch'}});
 assert.equal(appState(lance,t).dayItems.length,0);
 assert.deepEqual(appState(lance,t).ideas,saved.ideas.map(idea=>({...idea,unscheduled_timing:'Lunch'})));assert.deepEqual(appState(lance,t).comments,saved.comments);
 act('schedule',{idea_id:i,day_id:b,timing:'Dinner',expected:null});
 assert.throws(()=>act('schedule',{idea_id:i,day_id:null,expected:{day_id:a,timing:'Lunch'}}),/stop moved/);
 assert.equal(appState(lance,t).dayItems[0].day_id,b);
});
test('deleting a day keeps every idea, booking, reaction and comment, and only removes its placements',()=>{
 const {t,a,b,idea}=fixture(),keep=idea('Booked tour'),passed=idea('Passed idea'),elsewhere=idea('Another day');
 for(const i of [keep,passed])act('schedule',{idea_id:i,day_id:a,timing:'Morning'});
 act('schedule',{idea_id:elsewhere,day_id:b,timing:'Afternoon'});
 db().prepare('UPDATE ideas SET booked=1,details=? WHERE id=?').run(JSON.stringify({bookingReference:'QA-only',address:'A saved address'}),keep);
 act('reaction',{idea_id:keep,response:'love',must_do:true});act('reaction',{idea_id:passed,response:'pass',must_do:false});
 act('comment',{idea_id:keep,body:'Keep the booking.'});
 db().prepare('INSERT INTO media (id,trip_id,idea_id,filename,thumbnail,mime,alt,source_url,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(randomUUID(),t,keep,'qa.jpg','qa-thumb.jpg','image/jpeg','Saved photo','https://example.com/photo',now());
 const before=appState(lance,t),revision=getTrip(t).revision;
 act('deleteDay',{id:a,revision});const after=appState(lance,t);
 assert.deepEqual(after.ideas,before.ideas.map(idea=>({...idea,unscheduled_timing:idea.id===elsewhere?'':'Morning'})));assert.deepEqual(after.comments,before.comments);
 assert.deepEqual(after.dayItems,before.dayItems.filter(item=>item.day_id===b));
 assert.equal((db().prepare('SELECT count(*) n FROM day_items WHERE day_id=?').get(a) as {n:number}).n,0);
 assert.deepEqual(after.days.map(d=>[d.id,d.position]),[[b,1]]);assert.equal(getTrip(t).revision,revision+1);
 assert.equal(appState(tina,t).days.length,1);assert.equal(appState(tina,t).ideas.length,3);
 act('reaction',{idea_id:passed,response:null,must_do:false});assert.ok(!appState(lance,t).dayItems.some(item=>item.idea_id===passed));
 act('schedule',{idea_id:passed,day_id:b});assert.equal(appState(lance,t).dayItems.find(item=>item.idea_id===passed)?.timing,'Morning');
 assert.deepEqual(db().pragma('foreign_key_check'),[]);
});
test('stale or repeated day deletion cannot remove current plans',()=>{
 const {t,a,b,idea}=fixture(),i=idea('Someone added this'),revision=getTrip(t).revision;
 mutate(tina,{action:'schedule',data:{idea_id:i,day_id:a,timing:'10:00'}});
 const before=appState(lance,t);
 assert.throws(()=>act('deleteDay',{id:a,revision}),/trip changed/);
 assert.deepEqual(appState(lance,t).days,before.days);assert.deepEqual(appState(lance,t).dayItems,before.dayItems);
 act('deleteDay',{id:a,revision:getTrip(t).revision});
 const current=getTrip(t).revision;
 assert.throws(()=>act('deleteDay',{id:a,revision:current}),/not found/);
 assert.equal(getTrip(t).revision,current);assert.equal(appState(lance,t).days[0].id,b);
});
test('deleting the last empty day leaves the trip and its unscheduled ideas intact',()=>{
 const {t,a,b,idea}=fixture(),i=idea('Still an idea'),foreign=fixture();
 act('deleteDay',{id:a,revision:getTrip(t).revision});act('deleteDay',{id:b,revision:getTrip(t).revision});
 const state=appState(lance,t);assert.equal(state.days.length,0);assert.equal(state.ideas[0].id,i);assert.equal(state.trip?.id,t);
 assert.equal(appState(lance,foreign.t).days.length,2);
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
test('a stop omitted from a Scout day keeps its note when added back',()=>{
 const {t,a,idea}=fixture(),old=idea('Old stop'),kept=idea('Kept stop');
 act('schedule',{idea_id:old,day_id:a,timing:'16:00'});act('schedule',{idea_id:kept,day_id:a,timing:'12:00'});
 const j=job(t,a);act('applyDayDraft',{job_id:j,version:1,draft:draft([stop(kept,'12:00')])});
 act('schedule',{idea_id:old,day_id:a});assert.equal(appState(lance,t).dayItems.find(item=>item.idea_id===old)?.timing,'16:00');
});
test('stop notes survive removal, reload, another planner re-adding, and explicit clearing',()=>{
 const {t,a,b,idea}=fixture(),i=idea('Naples'),other=idea('Black Tap');
 act('schedule',{idea_id:i,day_id:a,timing:'a dinner idea'});act('schedule',{idea_id:other,day_id:a,timing:'a second dinner idea'});
 const otherBefore=appState(lance,t).dayItems.find(item=>item.idea_id===other);
 act('schedule',{idea_id:i,day_id:null});closeDb();
 assert.equal(appState(tina,t).ideas.find(idea=>idea.id===i)?.unscheduled_timing,'a dinner idea');
 mutate(tina,{action:'schedule',data:{idea_id:i,day_id:b}});
 assert.equal(appState(lance,t).dayItems.find(item=>item.idea_id===i)?.timing,'a dinner idea');
 assert.equal(appState(lance,t).ideas.find(idea=>idea.id===i)?.unscheduled_timing,'');
 act('schedule',{idea_id:i,day_id:b,timing:'a revised dinner idea'});act('schedule',{idea_id:i,day_id:null});
 act('schedule',{idea_id:i,day_id:a});assert.equal(appState(lance,t).dayItems.find(item=>item.idea_id===i)?.timing,'a revised dinner idea');
 act('schedule',{idea_id:i,day_id:a,timing:''});act('schedule',{idea_id:i,day_id:null});act('schedule',{idea_id:i,day_id:b});
 assert.equal(appState(lance,t).dayItems.find(item=>item.idea_id===i)?.timing,'');
 assert.deepEqual(appState(lance,t).dayItems.find(item=>item.idea_id===other),otherBefore);
});
test('optimistic removal, re-add and Undo preserve retained notes without a state reload',()=>{
 const {t,a,b,idea}=fixture(),i=idea('Dinner');act('schedule',{idea_id:i,day_id:a,timing:'a dinner idea'});
 let state=appState(lance,t);
 const move=(day:string|null,timing?:string)=>{
  const item=state.dayItems.find(item=>item.idea_id===i),input={idea_id:i,day_id:day,...(timing===undefined?{}:{timing}),expected:item?{day_id:item.day_id,timing:item.timing}:null,placement:{before_id:null,revision:state.trip!.revision}};
  const preview=previewPlanMove(state,'schedule',input)!;
  const result=act('schedule',input).plan as PlanUpdate;state=applyPlanUpdate(applyPlanUpdate(state,preview),result);
  assert.ok(samePlan(planSnapshot(state),planSnapshot(appState(lance,t))));
  return state.dayItems.find(item=>item.idea_id===i);
 };
 move(null);assert.equal(state.ideas.find(idea=>idea.id===i)?.unscheduled_timing,'a dinner idea');
 // Re-add, undo the addition, re-add on the original day, then move and undo.
 assert.equal(move(b)?.timing,'a dinner idea');move(null,'');
 assert.equal(move(a)?.timing,'a dinner idea');assert.equal(move(b)?.timing,'a dinner idea');assert.equal(move(a)?.timing,'a dinner idea');
 const before=planSnapshot(state);
 assert.throws(()=>act('schedule',{idea_id:i,day_id:null,placement:{before_id:null,revision:state.trip!.revision-1}}),/plan changed/);
 assert.ok(samePlan(before,planSnapshot(appState(lance,t))));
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
 mutate(tina,{action:'editDay',data:{id:a,revision:getTrip(t).revision,title:'A changed day',date:'2027-04-03'}});
 assert.throws(()=>act('applyDayDraft',{job_id:j,version:1,draft:draft([suggestion(c)])}),/plan changed/);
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
test('desktop placement inserts, reorders, moves between days and returns ideas without changing their saved content',()=>{
 const {t,a,b,idea}=fixture(),first=idea('Museum'),middle=idea('Lunch'),last=idea('A walk');
 act('schedule',{idea_id:first,day_id:a,timing:'Morning'});act('schedule',{idea_id:last,day_id:a,timing:'Afternoon'});
 const stop=(id:string)=>appState(lance,t).dayItems.find(i=>i.idea_id===id)!;
 const order=(day:string)=>appState(lance,t).dayItems.filter(i=>i.day_id===day).map(i=>i.idea_id);
 const place=(id:string,day:string|null,before:string|null)=>act('schedule',{idea_id:id,day_id:day,placement:{before_id:before,revision:getTrip(t).revision}});
 const saved=appState(lance,t).ideas;
 place(middle,a,stop(last).id);assert.deepEqual(order(a),[first,middle,last]);
 const middleId=stop(middle).id;place(middle,a,stop(first).id);assert.deepEqual(order(a),[middle,first,last]);assert.equal(stop(middle).id,middleId);
 const moved=place(first,b,null);assert.deepEqual(order(a),[middle,last]);assert.deepEqual(order(b),[first]);assert.equal(stop(first).timing,'Morning');assert.equal(moved.revision,getTrip(t).revision);
 place(first,a,stop(last).id);assert.deepEqual(order(a),[middle,first,last]);assert.deepEqual(order(b),[]);
 place(middle,null,null);assert.deepEqual(order(a),[first,last]);assert.deepEqual(appState(lance,t).ideas,saved);
});
test('desktop placement and undo refuse a concurrent edit without partially moving the idea',()=>{
 const {t,a,b,idea}=fixture(),one=idea('First'),two=idea('Second');act('schedule',{idea_id:one,day_id:a});act('schedule',{idea_id:two,day_id:a});
 const revision=getTrip(t).revision;mutate(tina,{action:'schedule',data:{idea_id:two,day_id:b}});
 const before=appState(lance,t).dayItems;
 assert.throws(()=>act('schedule',{idea_id:one,day_id:b,placement:{before_id:null,revision}}),/plan changed/);
 assert.deepEqual(appState(lance,t).dayItems,before);
 const placed=act('schedule',{idea_id:one,day_id:b,placement:{before_id:before.find(i=>i.idea_id===two)!.id,revision:getTrip(t).revision}});
 act('editDay',{id:a,revision:getTrip(t).revision,title:'Tina’s morning',date:null,position:1});
 assert.throws(()=>act('schedule',{idea_id:one,day_id:a,placement:{before_id:null,revision:placed.revision}}),/plan changed/);
 assert.equal(appState(lance,t).dayItems.find(i=>i.idea_id===one)!.day_id,b);
});
test('desktop placement rejects foreign and passed anchors, and cannot drag flights or booked stays',()=>{
 const {t,a,b,idea}=fixture(),one=idea('First'),two=idea('Second');act('schedule',{idea_id:two,day_id:b});
 const before=appState(lance,t).dayItems,anchor=before[0].id;
 assert.throws(()=>act('schedule',{idea_id:one,day_id:a,placement:{before_id:anchor,revision:getTrip(t).revision}}),/destination day/);
 assert.throws(()=>act('schedule',{idea_id:one,day_id:null,placement:{before_id:anchor,revision:getTrip(t).revision}}),/destination day/);
 assert.deepEqual(appState(lance,t).dayItems,before);
 act('reaction',{idea_id:two,response:'pass',must_do:false});
 assert.throws(()=>act('schedule',{idea_id:one,day_id:b,placement:{before_id:anchor,revision:getTrip(t).revision}}),/was passed/);
 for(const category of ['flight','stay']){
  const id=String(act('createIdea',{trip_id:t,title:category,category,booked:true}).ideaId);
  assert.throws(()=>act('schedule',{idea_id:id,day_id:a,placement:{before_id:null,revision:getTrip(t).revision}}),/booking details/);
 }
 assert.equal(appState(lance,t).dayItems.length,0);
});
test('new dated days are inserted chronologically, equal dates stay stable, undated days append',()=>{
 const {t,a,b}=fixture(),add=(title:string,date:string|null)=>String(act('addDay',{trip_id:t,title,date}).dayId);
 const flexible=add('Whenever',null),early=add('Early','2027-04-01'),same=add('Same date','2027-04-03'),later=add('Later','2027-04-04');
 assert.deepEqual(appState(lance,t).days.map(d=>d.id),[early,a,b,same,later,flexible]);
 const last=add('Another flexible day',null);
 assert.equal(appState(lance,t).days.at(-1)?.id,last);
});
test('day dragging and undo preserve IDs, dates, flights, bookings, notes, reactions and all placements',()=>{
 const {t,a,b,idea}=fixture(),one=idea('Keep this note'),two=idea('Keep this stop');
 for(const [id,timing] of [[one,'09:00 · Coffee first'],[two,'Afternoon']])act('schedule',{idea_id:id,day_id:a,timing});
 act('reaction',{idea_id:one,response:'love'});act('priority',{idea_id:one,enabled:true});act('comment',{idea_id:one,body:'Keep my comment'});
 const flight=String(act('createIdea',{trip_id:t,title:'Flight',category:'flight',booked:true,details:{departure:'2027-04-02T09:00'}}).ideaId);
 act('schedule',{idea_id:flight,day_id:a,timing:'09:00'});
 const before=appState(lance,t),result=act('reorderDays',{trip_id:t,revision:getTrip(t).revision,day_ids:[b,a]}),after=appState(lance,t);
 assert.deepEqual(after.days.map(d=>d.id),[b,a]);assert.deepEqual(after.days.map(d=>d.position),[1,2]);
 assert.deepEqual(after.days.map(({position,...d})=>d).sort((x,y)=>x.id.localeCompare(y.id)),before.days.map(({position,...d})=>d).sort((x,y)=>x.id.localeCompare(y.id)));
 assert.deepEqual(after.dayItems,before.dayItems);assert.deepEqual(after.ideas,before.ideas);assert.deepEqual(after.comments,before.comments);
 act('reorderDays',{trip_id:t,revision:result.revision,day_ids:[a,b]});assert.deepEqual(appState(lance,t).days,before.days);
});
test('day ordering rejects stale moves, stale undo, duplicate, missing and foreign days atomically',()=>{
 const {t,a,b}=fixture(),other=fixture(),revision=getTrip(t).revision;
 act('editDay',{id:a,revision,title:'An edit from Tina',date:'2027-04-02'});
 assert.throws(()=>act('reorderDays',{trip_id:t,revision,day_ids:[b,a]}),/plan changed/);
 const before=appState(lance,t);
 for(const ids of [[a,a],[a],[a,other.a],[a,b,other.a]])assert.throws(()=>act('reorderDays',{trip_id:t,revision:getTrip(t).revision,day_ids:ids}),/days from this trip/);
 assert.deepEqual(appState(lance,t).days,before.days);assert.equal(getTrip(t).revision,before.trip!.revision);
 const move=act('reorderDays',{trip_id:t,revision:getTrip(t).revision,day_ids:[b,a]});
 act('addDay',{trip_id:t,title:'Added by Tina'});
 assert.throws(()=>act('reorderDays',{trip_id:t,revision:move.revision,day_ids:[a,b]}),/plan changed/);
 assert.deepEqual(appState(lance,t).days.slice(0,2).map(d=>d.id),[b,a]);
});
test('title-only edits and removing a date retain manual order; assigning a date moves only that day',()=>{
 const {t,a,b}=fixture();act('reorderDays',{trip_id:t,revision:getTrip(t).revision,day_ids:[b,a]});
 act('editDay',{id:b,revision:getTrip(t).revision,title:'New title',date:'2027-04-03'});
 assert.deepEqual(appState(lance,t).days.map(d=>d.id),[b,a]);
 act('editDay',{id:b,revision:getTrip(t).revision,title:'Flexible',date:null});
 assert.deepEqual(appState(lance,t).days.map(d=>d.id),[b,a]);
 act('editDay',{id:b,revision:getTrip(t).revision,title:'Later',date:'2027-04-05'});
 assert.deepEqual(appState(lance,t).days.map(d=>d.id),[a,b]);
});
test('sort by date preserves flexible-day slots, same-date order, and highlights only adjacent dated inversions',()=>{
 const {t,a,b}=fixture(),u=String(act('addDay',{trip_id:t,title:'Flexible'}).dayId),same=String(act('addDay',{trip_id:t,title:'Same date',date:'2027-04-03'}).dayId);
 act('reorderDays',{trip_id:t,revision:getTrip(t).revision,day_ids:[b,u,same,a]});
 const days=appState(lance,t).days;
 assert.deepEqual([...conflictingDayDates(days)],[same,a]);
 const sorted=sortDatedDays(days);assert.deepEqual(sorted.map(d=>d.id),[a,u,b,same]);assert.equal(conflictingDayDates(sorted).size,0);
 const result=act('reorderDays',{trip_id:t,revision:getTrip(t).revision,day_ids:sorted.map(d=>d.id)});
 assert.deepEqual(appState(lance,t).days.map(d=>d.id),[a,u,b,same]);
 act('reorderDays',{trip_id:t,revision:result.revision,day_ids:days.map(d=>d.id)});assert.deepEqual(appState(lance,t).days,days);
 assert.deepEqual(moveDayBefore([a,b,u],u,a),[u,a,b]);assert.deepEqual(moveDayBefore([a,b,u],a,null),[b,u,a]);
 assert.deepEqual(moveDayBefore([a,b,u],a,a),[a,b,u]);assert.deepEqual(moveDayBefore([a,b,u],a,'missing'),[a,b,u]);
 assert.deepEqual(positionDatedDay([],days[1]).map(d=>d.id),[u]);
});
test('accepting Scout day drafts also inserts by date without moving the existing days',()=>{
 const {t,a,b}=fixture(),j=job(t,null),result=act('applyDayDraft',{job_id:j,version:1,draft:{title:'Before Porto',date:'2027-04-01',stops:[]}});
 assert.deepEqual(appState(lance,t).days.map(d=>d.id),[result.dayId,a,b]);
});

function setupDays(t:string){const trip=getTrip(t);return act('createTripDays',{trip_id:t,start_date:trip.start_date,end_date:trip.end_date});}
function changeTripDates(t:string,start_date:string|null,end_date:string|null){const trip=getTrip(t);act('editTrip',{...trip,archived:Boolean(trip.archived),start_date,end_date});}
test('trip setup creates inclusive calendar days once, with one activity update and no duplicate retry writes',()=>{
 const t=String(act('createTrip',{title:'January getaway',start_date:'2027-01-04',end_date:'2027-01-15'}).tripId);
 const revision=getTrip(t).revision,result=setupDays(t),state=appState(lance,t);
 assert.equal((result.dayIds as string[]).length,12);assert.equal(state.days.length,12);
 assert.deepEqual(state.days.map(d=>d.date),tripDayDates('2027-01-04','2027-01-15'));
 assert.deepEqual(state.days.map(d=>d.position),Array.from({length:12},(_,i)=>i+1));
 assert.ok(state.days.every(d=>d.title===''));assert.equal(dayLabel(state.days[0]),'Day 1');assert.equal(dayLabel(state.days.at(-1)!),'Day 12');
 assert.equal(state.trip!.revision,revision+1);assert.deepEqual(state.dayItems,[]);
 const updates=db().prepare("SELECT * FROM activity WHERE trip_id=? AND kind='day'").all(t) as {title:string;detail:string}[];
 assert.equal(updates.length,1);assert.equal(updates[0].title,'12 days');assert.equal(updates[0].detail,'set up');
 // Another planner or retry can submit the same range safely.
 assert.deepEqual(mutate(tina,{action:'createTripDays',data:{trip_id:t,start_date:'2027-01-04',end_date:'2027-01-15'}}).dayIds,[]);
 assert.deepEqual(appState(lance,t).days,state.days);assert.equal(getTrip(t).revision,state.trip!.revision);
 assert.equal((db().prepare("SELECT count(*) n FROM activity WHERE trip_id=? AND kind='day'").get(t) as {n:number}).n,1);
});
test('setup fills only missing dates, preserving manual order, duplicate-date days, flexible days, flights and placements',()=>{
 const {t,a,b,idea}=fixture(),i=idea('Keep everything');act('schedule',{idea_id:i,day_id:a,timing:'Lunch and a walk'});
 act('reaction',{idea_id:i,response:'love'});act('priority',{idea_id:i,enabled:true});act('comment',{idea_id:i,body:'Keep this note'});
 const flexible=String(act('addDay',{trip_id:t,title:'Whenever'}).dayId),same=String(act('addDay',{trip_id:t,title:'Evening plans',date:'2027-04-03'}).dayId);
 const flight=String(act('createIdea',{trip_id:t,title:'Outbound flight',category:'flight',booked:true}).ideaId);act('schedule',{idea_id:flight,day_id:b,timing:'09:00'});
 act('reorderDays',{trip_id:t,revision:getTrip(t).revision,day_ids:[b,a,same,flexible]});
 changeTripDates(t,'2027-04-01','2027-04-05');const before=appState(lance,t),existing=new Set(before.days.map(d=>d.id));
 const result=setupDays(t),after=appState(lance,t);assert.equal((result.dayIds as string[]).length,3);
 assert.deepEqual(after.days.filter(d=>existing.has(d.id)).map(({position,...d})=>d),before.days.map(({position,...d})=>d));
 assert.deepEqual(after.dayItems,before.dayItems);assert.deepEqual(after.ideas,before.ideas);assert.deepEqual(after.comments,before.comments);
 assert.equal(after.days.filter(d=>d.date==='2027-04-03').length,2);
 assert.deepEqual(after.days.filter(d=>!existing.has(d.id)).map(d=>d.date),['2027-04-01','2027-04-04','2027-04-05']);
});
test('trip date changes only offer setup: extension adds missing days and shortening deletes nothing',()=>{
 const t=String(act('createTrip',{title:'Flexible getaway',start_date:'2027-01-04',end_date:'2027-01-05'}).tripId);setupDays(t);
 const before=appState(lance,t).days;changeTripDates(t,'2027-01-03','2027-01-06');assert.deepEqual(appState(lance,t).days,before);
 assert.throws(()=>act('createTripDays',{trip_id:t,start_date:'2027-01-04',end_date:'2027-01-05'}),/trip dates changed/);
 assert.deepEqual(appState(lance,t).days,before);assert.equal((setupDays(t).dayIds as string[]).length,2);
 const extended=appState(lance,t).days;changeTripDates(t,'2027-01-04','2027-01-05');assert.deepEqual(setupDays(t).dayIds,[]);
 assert.deepEqual(appState(lance,t).days,extended);
});
test('editing an old generated day clears its calendar name without replacing custom names',()=>{
 const t=String(act('createTrip',{title:'Calendar labels',start_date:'2027-01-04',end_date:'2027-01-04'}).tripId);setupDays(t);
 const day=appState(lance,t).days[0];
 // Simulate a generated day from before optional names were supported.
 day.title=calendarDayTitle(day.date!);db().prepare('UPDATE trip_days SET title=? WHERE id=?').run(day.title,day.id);
 act('editDay',{id:day.id,revision:getTrip(t).revision,title:day.title,date:'2027-01-05'});
 assert.equal(appState(lance,t).days[0].title,'');
 act('editDay',{id:day.id,revision:getTrip(t).revision,title:'',date:null});
 assert.equal(appState(lance,t).days[0].title,'');assert.equal(dayLabel(appState(lance,t).days[0]),'Day 1');
 act('editDay',{id:day.id,revision:getTrip(t).revision,title:'Joshua Tree',date:'2027-01-06'});
 act('editDay',{id:day.id,revision:getTrip(t).revision,title:'Joshua Tree',date:'2027-01-07'});
 assert.equal(appState(lance,t).days[0].title,'Joshua Tree');
});
test('setup handles single days, leap years, year boundaries, DST and missing dates',()=>{
 assert.deepEqual(tripDayDates('2028-02-28','2028-03-01'),['2028-02-28','2028-02-29','2028-03-01']);
 assert.deepEqual(tripDayDates('2027-12-31','2028-01-01'),['2027-12-31','2028-01-01']);
 assert.deepEqual(tripDayDates('2027-03-13','2027-03-15'),['2027-03-13','2027-03-14','2027-03-15']);
 assert.deepEqual(tripDayDates('2027-02-30','2027-03-02'),[]);assert.deepEqual(tripDayDates('2027-01-05','2027-01-04'),[]);
 assert.deepEqual(tripDayDates(null,'2027-01-04'),[]);assert.deepEqual(tripDayDates('2027-01-04',null),[]);
 const t=String(act('createTrip',{title:'No dates yet'}).tripId);assert.throws(()=>setupDays(t),/start and end date/);
 assert.equal(appState(lance,t).days.length,0);
 changeTripDates(t,'2027-01-04','2027-01-04');setupDays(t);assert.equal(appState(lance,t).days.length,1);
 assert.equal(appState(lance,t).days[0].title,'');
});

test('duplicate date warnings inspect calendar dates only, including nonadjacent duplicates',()=>{
 const days=[{id:'a',title:'Friday, Jan 8',date:'2027-01-06'},{id:'b',title:'Another Jan 8 title',date:'2027-01-07'},{id:'c',title:'Joshua Tree',date:'2027-01-08'},{id:'d',title:'Friday, Jan 8',date:null}];
 assert.deepEqual([...duplicateDayDates(days)],[]);
 assert.deepEqual([...duplicateDayDates([...days,{id:'e',title:'Lunch',date:'2027-01-06'}])],['a','e']);
 assert.deepEqual([...duplicateDayDates([{id:'a',date:null},{id:'b',date:null}])],[]);
});
test('legacy labels and blank names have useful display labels without changing custom names',()=>{
 const old={title:'Friday, Jan 8',date:'2027-01-08',position:4};
 assert.equal(dayName(old),'');assert.equal(dayLabel(old),'Day 4');assert.equal(old.title,'Friday, Jan 8');
 assert.equal(dayName({...old,date:'2027-01-09'}),'Friday, Jan 8');
 assert.equal(dayName({...old,title:'Arrival day 🎉'}),'Arrival day 🎉');
 assert.equal(dayLabel({...old,title:'',position:2}),'Day 2');
 assert.equal(missingDaysLabel(['2027-01-07','2027-01-13']),'Jan 7 and Jan 13 to add');
 assert.equal(missingDaysLabel(['2027-01-07']),'Jan 7 to add');assert.equal(missingDaysLabel([]),'');
 assert.equal(missingDaysLabel(['2027-01-07','2027-01-08','2027-01-09']),'3 days to add');
});
test('unnamed days survive scheduling, reorder, date edits and undo with their contents intact',()=>{
 const {t,a,b,idea}=fixture();
 const id=String(act('addDay',{trip_id:t,title:'',date:'2027-04-02'}).dayId),stop=idea('Keep this stop');
 act('schedule',{idea_id:stop,day_id:id,timing:'Lunch'});
 const before=appState(lance,t),order=before.days.map(d=>d.id);
 act('reorderDays',{trip_id:t,revision:getTrip(t).revision,day_ids:[b,id,a]});
 const moved=appState(lance,t),day=moved.days.find(d=>d.id===id)!;
 assert.equal(day.title,'');assert.equal(day.date,'2027-04-02');assert.equal(dayLabel(day),'Day 2');assert.deepEqual(moved.dayItems,before.dayItems);
 assert.ok(conflictingDayDates(moved.days).size);assert.deepEqual([...duplicateDayDates(moved.days)].sort(),[id,a].sort());
 act('reorderDays',{trip_id:t,revision:getTrip(t).revision,day_ids:order});assert.deepEqual(appState(lance,t).days,before.days);
 act('editDay',{id,revision:getTrip(t).revision,title:'',date:'2027-04-04'});
 const edited=appState(lance,t);assert.equal(edited.days.at(-1)?.id,id);assert.equal(edited.days.at(-1)?.title,'');assert.equal(duplicateDayDates(edited.days).size,0);assert.deepEqual(edited.dayItems,before.dayItems);
 const newStop=idea('New stop');act('schedule',{idea_id:newStop,day_id:null,new_day:{title:'',date:null}});
 assert.equal(appState(lance,t).days.at(-1)?.title,'');assert.equal(appState(lance,t).days.at(-1)?.date,null);
});
test('shared pages label unnamed days without exposing hidden legacy dates through a title',()=>{
 const source={title:'Trip',destination:'Somewhere',dates:'Jan 4–5',cover:null,ideas:[],days:[{id:'a',title:'Monday, Jan 4',date:'2027-01-04',items:[]},{id:'b',title:'',date:'2027-01-05',items:[]},{id:'c',title:'A custom day',date:null,items:[]}]};
 const page=projectTripPage(source,{...emptyTripPageOptions(),showDates:false});
 assert.deepEqual(page.days.map(d=>d.title),['','','A custom day']);assert.ok(page.days.every(d=>d.date===null));
});
test('Scout day requests and saved drafts accept an optional name',()=>{
 const {t}=fixture();
 const requested=act('createJob',{trip_id:t,kind:'day',brief:'A relaxed afternoon',selected_ids:[],planning:{day_id:null,title:'',date:'2027-04-04'}});
 assert.equal(appState(lance,t).jobs.find(j=>j.id===requested.jobId)?.planning?.title,'');
 const j=job(t,null);act('saveDayDraft',{job_id:j,version:1,draft:{title:'',date:'2027-04-04',stops:[]}});
 const result=act('applyDayDraft',{job_id:j,version:2,draft:{title:'',date:'2027-04-04',stops:[]}});
 assert.equal(appState(lance,t).days.find(d=>d.id===result.dayId)?.title,'');
});

after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});

test('cascade moves flexible plans around fixed bookings and Undo restores the entire previous plan',()=>{
 const {t,a,b,idea}=fixture();
 const c=String(act('addDay',{trip_id:t,title:'Booked tour',date:'2027-04-04'}).dayId),d=String(act('addDay',{trip_id:t,title:'Joshua Tree',date:'2027-04-05'}).dayId),e=String(act('addDay',{trip_id:t,title:'Departure',date:'2027-04-06'}).dayId);
 const walk=idea('Walk and lunch');act('schedule',{idea_id:walk,day_id:d,timing:'10:00 · Bring water'});act('reaction',{idea_id:walk,response:'love'});act('comment',{idea_id:walk,body:'Keep this note'});
 const flight=String(act('createIdea',{trip_id:t,title:'Arrival',category:'flight',booked:true,details:{departure:'2027-04-02T09:00',arrival:'2027-04-02T12:00'}}).ideaId);act('schedule',{idea_id:flight,day_id:a,timing:'09:00'});
 const tour=String(act('createIdea',{trip_id:t,title:'Reserved tour',category:'tour',booked:true}).ideaId);act('schedule',{idea_id:tour,day_id:c,timing:'14:00'});
 act('createIdea',{trip_id:t,title:'Condo',category:'stay',booked:true,details:{checkInDate:'2027-04-02',checkOutDate:'2027-04-06'}});
 const before=appState(lance,t),result=act('reorderDays',{trip_id:t,revision:before.trip!.revision,day_ids:[a,d,b,c,e],cascade:true,moved_id:d}),after=appState(lance,t);
 assert.deepEqual(after.days.map(day=>day.id),[a,d,c,b,e]);assert.deepEqual(after.days.map(day=>day.date),before.days.map(day=>day.date));assert.equal(result.datesUpdated,true);
 assert.deepEqual(after.dayItems,before.dayItems);assert.deepEqual(after.ideas,before.ideas);assert.deepEqual(after.comments,before.comments);assert.equal(conflictingDayDates(after.days).size,0);
 act('reorderDays',{trip_id:t,revision:result.revision,day_ids:before.days.map(day=>day.id),restore:before.days});
 const restored=appState(lance,t);assert.deepEqual(restored.days,before.days);assert.deepEqual(restored.dayItems,before.dayItems);assert.deepEqual(restored.ideas,before.ideas);
});
test('cascade protects transport departure and arrival, stay boundaries, and any booked stop',()=>{
 const {t,a,b}=fixture(),c=String(act('addDay',{trip_id:t,title:'Stay check-out',date:'2027-04-04'}).dayId),d=String(act('addDay',{trip_id:t,title:'Dinner',date:'2027-04-05'}).dayId),e=String(act('addDay',{trip_id:t,title:'Free day',date:'2027-04-06'}).dayId);
 const train=String(act('createIdea',{trip_id:t,title:'Overnight train',category:'train',booked:false,details:{departure:'2027-04-02T23:00',arrival:'2027-04-03T07:00'}}).ideaId);
 const stay=String(act('createIdea',{trip_id:t,title:'Hotel',category:'stay',booked:true,details:{checkInDate:'2027-04-02',checkOutDate:'2027-04-04'}}).ideaId);
 const dinner=String(act('createIdea',{trip_id:t,title:'Dinner reservation',category:'food',booked:true}).ideaId);act('schedule',{idea_id:dinner,day_id:d,timing:'19:00'});
 const before=appState(lance,t);assert.deepEqual([...fixedBookingDays(before.days,before.dayItems,before.ideas)].sort(),[a,b,c,d].sort());
 for(const moved of [a,b,c,d])assert.throws(()=>act('reorderDays',{trip_id:t,revision:before.trip!.revision,day_ids:[e,d,c,b,a],cascade:true,moved_id:moved}),/fixed booking/);
 assert.deepEqual(appState(lance,t).days,before.days);
 act('reaction',{idea_id:train,response:'pass'});act('reaction',{idea_id:stay,response:'pass'});
 const active=appState(lance,t);assert.deepEqual([...fixedBookingDays(active.days,active.dayItems,active.ideas.filter(i=>!i.reactions.some(r=>r.response==='pass')))], [d]);
});
test('cascade retains duplicate dates and undated calendar slots without inventing dates; legacy names undo exactly',()=>{
 const {t,a,b}=fixture(),c=String(act('addDay',{trip_id:t,title:'',date:'2027-04-03'}).dayId),u=String(act('addDay',{trip_id:t,title:'Whenever'}).dayId);
 db().prepare('UPDATE trip_days SET title=? WHERE id=?').run(calendarDayTitle('2027-04-03'),b);
 const before=appState(lance,t),result=act('reorderDays',{trip_id:t,revision:before.trip!.revision,day_ids:[u,a,c,b],cascade:true,moved_id:u});
 const after=appState(lance,t);assert.deepEqual(after.days.map(d=>d.id),[u,a,c,b]);assert.deepEqual(after.days.map(d=>d.date),before.days.map(d=>d.date));assert.equal(after.days.at(-1)?.title,'');assert.equal(after.days[0].title,'Whenever');
 act('reorderDays',{trip_id:t,revision:result.revision,day_ids:before.days.map(d=>d.id),restore:before.days});assert.deepEqual(appState(lance,t).days,before.days);
});
test('cascade and complete Undo reject stale edits and invalid snapshots atomically',()=>{
 const {t,a,b}=fixture(),before=appState(lance,t),result=act('reorderDays',{trip_id:t,revision:before.trip!.revision,day_ids:[b,a],cascade:true,moved_id:b});
 const after=appState(lance,t),restore=(days:unknown)=>act('reorderDays',{trip_id:t,revision:result.revision,day_ids:[a,b],restore:days});
 assert.throws(()=>restore([before.days[0],before.days[0]]),/days from this trip/);
 assert.throws(()=>restore(before.days.map(d=>({...d,date:'2029-01-01'}))),/saved calendar/);
 assert.deepEqual(appState(lance,t).days,after.days);assert.equal(getTrip(t).revision,result.revision);
 act('editDay',{id:a,revision:result.revision,title:'Tina edited this',date:after.days.find(d=>d.id===a)!.date});
 assert.throws(()=>restore(before.days),/plan changed/);assert.throws(()=>act('reorderDays',{trip_id:t,revision:result.revision,day_ids:[a,b],cascade:true,moved_id:a}),/plan changed/);
 assert.equal(appState(lance,t).days.find(d=>d.id===a)?.title,'Tina edited this');
});
test('Undo cannot change a fixed calendar date even when the date set matches',()=>{
 const {t,a,b,idea}=fixture(),fixed=idea('Booked');act('schedule',{idea_id:fixed,day_id:a});db().prepare('UPDATE ideas SET booked=1 WHERE id=?').run(fixed);
 const before=appState(lance,t),restore=before.days.map(d=>({...d,date:d.id===a?'2027-04-03':'2027-04-02'}));
 assert.throws(()=>act('reorderDays',{trip_id:t,revision:before.trip!.revision,day_ids:[b,a],restore}),/fixed bookings/);assert.deepEqual(appState(lance,t).days,before.days);
});
test('cascade no-ops leave the revision unchanged and legacy out-of-order plans can sort before moving',()=>{
 const {t,a,b}=fixture(),before=getTrip(t).revision;
 assert.equal(act('reorderDays',{trip_id:t,revision:before,day_ids:[a,b],cascade:true,moved_id:a}).changed,false);assert.equal(getTrip(t).revision,before);
 act('reorderDays',{trip_id:t,revision:before,day_ids:[b,a]});
 assert.throws(()=>act('reorderDays',{trip_id:t,revision:getTrip(t).revision,day_ids:[a,b],cascade:true,moved_id:a}),/Sort the plan by date/);
 act('reorderDays',{trip_id:t,revision:getTrip(t).revision,day_ids:[a,b]});
 act('reorderDays',{trip_id:t,revision:getTrip(t).revision,day_ids:[b,a],cascade:true,moved_id:b});assert.equal(conflictingDayDates(appState(lance,t).days).size,0);
});


test('instant stop previews match saved placement, timing and removal without changing the original snapshot',()=>{
 const {t,a,b,idea}=fixture(),one=idea('Walk'),two=idea('Lunch'),three=idea('Gallery');
 act('schedule',{idea_id:one,day_id:a,timing:'Morning'});act('schedule',{idea_id:two,day_id:a,timing:'Lunch'});
 for(const [id,day,beforeId] of [[three,a,null],[two,a,appState(lance,t).dayItems.find(i=>i.idea_id===one)!.id],[one,b,null],[two,null,null]] as [string,string|null,string|null][]){
  const before=appState(lance,t),frozen=JSON.stringify(before),input={idea_id:id,day_id:day,placement:{before_id:beforeId,revision:before.trip!.revision}};
  const preview=previewPlanMove(before,'schedule',input)!;assert.ok(preview);assert.equal(JSON.stringify(before),frozen);
  const result=act('schedule',input),saved=appState(lance,t),patch=result.plan as PlanUpdate;
  assert.ok(samePlan(preview,planSnapshot(saved)));assert.ok(samePlan(patch,planSnapshot(saved)));
  assert.deepEqual(Object.keys(patch).sort(),['tripId','revision','days','dayItems','unscheduledTimings'].sort());
  assert.equal(applyPlanUpdate(before,patch).trip!.revision,saved.trip!.revision);
  assert.ok(samePlan(planSnapshot(applyPlanUpdate(before,patch)),patch));
 }
});
test('day previews cascade around bookings, preserve custom names, and match complete Undo',()=>{
 const {t,a,b,idea}=fixture(),c=String(act('addDay',{trip_id:t,title:'Joshua Tree',date:'2027-04-04'}).dayId),d=String(act('addDay',{trip_id:t,title:'Home',date:'2027-04-05'}).dayId);
 const flight=String(act('createIdea',{trip_id:t,title:'Flight',category:'flight',details:{departure:'2027-04-02T08:00',arrival:'2027-04-02T10:00'}}).ideaId);act('schedule',{idea_id:flight,day_id:a});
 act('schedule',{idea_id:idea('Canyon'),day_id:c,timing:'10:00'});
 const before=appState(lance,t),input={trip_id:t,revision:before.trip!.revision,day_ids:[a,c,b,d],cascade:true,moved_id:c};
 const preview=previewPlanMove(before,'reorderDays',input)!,result=act('reorderDays',input),saved=appState(lance,t);
 assert.ok(samePlan(preview,planSnapshot(saved)));assert.equal(saved.days[0].id,a);assert.equal(saved.days[1].title,'Joshua Tree');
 const undo={trip_id:t,revision:result.revision,day_ids:before.days.map(d=>d.id),restore:before.days};
 assert.ok(samePlan(previewPlanMove(saved,'reorderDays',undo)!,planSnapshot(before)));
 act('reorderDays',undo);assert.ok(samePlan(planSnapshot(appState(lance,t)),planSnapshot(before)));
 assert.equal(applyPlanUpdate(saved,planSnapshot(before)),saved,'an older save must not replace a newer revision');
 assert.equal(applyPlanUpdate(saved,{...result.plan as PlanUpdate,tripId:'another-trip'}),saved);
 assert.equal(previewPlanMove(saved,'reorderDays',{...input,revision:-1}),null);
});
