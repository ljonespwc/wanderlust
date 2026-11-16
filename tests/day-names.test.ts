import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {db,closeDb} from '../src/lib/db';
import {mutate,appState} from '../src/lib/store';
import {dayDisplayName,dayName,dayLabel} from '../src/lib/day-order';
import {processDayName,pendingDayNames,recoverDayNames} from '../src/lib/day-name-jobs';
import {cleanDayName} from '../src/lib/day-name-ai';
import {nameFingerprint,namingInput} from '../src/lib/day-naming';
import {projectTripPage,emptyTripPageOptions} from '../src/lib/trip-page-view';
import {tripPageSource} from '../src/lib/trip-pages';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-day-names-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-naming-test-secret-at-least-32-characters';
await import('../scripts/migrate');
const owner={id:'naming-owner',name:'Owner'};
db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,1,1,1)').run(owner.id,owner.name,'naming@example.invalid');
const act=(action:string,data:unknown)=>mutate(owner,{action,data});
const due=(id:string)=>db().prepare('UPDATE day_name_work SET due_at=0 WHERE day_id=?').run(id);
const cached=(id:string)=>db().prepare('SELECT * FROM day_name_cache WHERE day_id=?').all(id);
const version=(id:string)=>(db().prepare('SELECT version FROM day_name_work WHERE day_id=?').get(id) as {version:number}).version;
function fixture(title=''){
  const trip=String(act('createTrip',{title:'Day naming fixture'}).tripId);
  const day=String(act('addDay',{trip_id:trip,title,date:'2027-01-04'}).dayId);
  const second=String(act('addDay',{trip_id:trip,title:'',date:'2027-01-05'}).dayId);
  const idea=(title:string,category='activity')=>String(act('createIdea',{trip_id:trip,title,category,location:'Palm Springs'}).ideaId);
  const add=(id:string,target=day)=>act('schedule',{idea_id:id,day_id:target});
  const read=()=>appState(owner,trip);
  const label=(id=day)=>dayDisplayName(read().days.find(d=>d.id===id)!);
  const edit=(title:string)=>act('editDay',{id:day,title,date:'2027-01-04',revision:read().trip!.revision});
  return {trip,day,second,idea,add,read,label,edit};
}
test('empty stays blank, one idea names instantly without AI, and all custom names survive',async()=>{
  const f=fixture();let calls=0;const run=async()=>{calls++;return {title:'Should never be needed',model:'fixture',usage:{}};};
  assert.equal(f.label(),'');assert.equal(dayLabel(f.read().days[0]),'Day 1');
  due(f.day);await processDayName(f.day,run);assert.equal(calls,0);
  f.add(f.idea('Indian Canyons','hike'));assert.equal(f.label(),'Indian Canyons');
  due(f.day);await processDayName(f.day,run);assert.equal(calls,0);
  f.edit('My own canyon day');f.add(f.idea('Lunch at FARM','food'));
  due(f.day);await processDayName(f.day,run);assert.equal(calls,0);assert.equal(f.label(),'My own canyon day');
  f.edit('');assert.equal(dayName(f.read().days[0]),'');due(f.day);await processDayName(f.day,run);assert.equal(calls,1);
  assert.equal(f.read().days[0].title,'');assert.equal(f.label(),'Should never be needed');
});
test('quick changes debounce, duplicate deliveries call once, and derived names do not invalidate Undo',async()=>{
  const f=fixture();f.add(f.idea('Indian Canyons','hike'));f.add(f.idea('FARM','food'));
  let calls=0;const run=async()=>{calls++;return {title:'Canyons and a good lunch',model:'fixture',usage:{promptTokenCount:200}};};
  await processDayName(f.day,run);assert.equal(calls,0);assert.ok(!(await pendingDayNames()).some(j=>j.id===f.day));
  const revision=f.read().trip!.revision,activity=f.read().companion.activity.length;
  due(f.day);await Promise.all([processDayName(f.day,run),processDayName(f.day,run)]);
  assert.equal(calls,1);assert.equal(f.label(),'Canyons and a good lunch');assert.equal(f.read().trip!.revision,revision);assert.equal(f.read().companion.activity.length,activity);
  assert.equal(f.read().days[0].title,'');assert.equal(cached(f.day).length,1);
  await processDayName(f.day,run);assert.equal(calls,1);
});
test('moving ideas updates both days, removal clears the name, and Undo reuses the exact cached name',async()=>{
  const f=fixture(),a=f.idea('Canyons','hike'),b=f.idea('Lunch','food');f.add(a);f.add(b);
  let calls=0;const run=async()=>{calls++;return {title:'Canyons then lunch',model:'fixture',usage:{}};};
  due(f.day);await processDayName(f.day,run);assert.equal(f.label(),'Canyons then lunch');
  f.add(b,f.second);assert.equal(f.label(),'Canyons');assert.equal(f.label(f.second),'Lunch');
  f.add(b);assert.equal(f.label(),'Canyons then lunch');due(f.day);await processDayName(f.day,run);assert.equal(calls,1);assert.equal(f.label(f.second),'');
  for(const id of [a,b])act('schedule',{idea_id:id,day_id:null});
  assert.equal(f.label(),'');assert.equal(f.read().ideas.length,2);
});
test('late results cannot overwrite a custom name or a newly changed set of ideas',async()=>{
  const f=fixture(),a=f.idea('Canyons'),b=f.idea('Lunch');f.add(a);f.add(b);
  due(f.day);await processDayName(f.day,async()=>{f.edit('Our anniversary');return {title:'Stale automatic title',model:'fixture',usage:{}};});
  assert.equal(f.label(),'Our anniversary');assert.equal(cached(f.day).length,0);
  f.edit('');due(f.day);await processDayName(f.day,async()=>{f.add(b,f.second);return {title:'Stale automatic title',model:'fixture',usage:{}};});
  assert.equal(f.label(),'Canyons');assert.equal(cached(f.day).length,0);
  assert.ok((db().prepare('SELECT status FROM day_name_work WHERE day_id=?').get(f.day) as {status:string}).status==='pending');
});
test('reorder, date, timing, notes and reactions do not pay for another summary; identity changes do',async()=>{
  const f=fixture(),a=f.idea('Canyons','hike'),b=f.idea('Lunch','food');f.add(a);f.add(b);
  const before=version(f.day),ideas=f.read().ideas;
  assert.equal(nameFingerprint(ideas),nameFingerprint([...ideas].reverse()));
  assert.ok(!JSON.stringify(namingInput(ideas)).includes('note'));
  act('schedule',{idea_id:a,day_id:f.day,timing:'After lunch'});
  act('schedule',{idea_id:a,day_id:f.day,direction:'down'});
  act('reaction',{idea_id:a,response:'love',must_do:true});
  act('editDay',{id:f.day,title:'',date:'2027-01-06',revision:f.read().trip!.revision});
  assert.equal(version(f.day),before);
  const original=f.read().ideas.find(i=>i.id===a)!;
  act('editIdea',{...original,title:'Palm Canyon trail',booked:false});assert.ok(version(f.day)>before);
  act('reaction',{idea_id:b,response:'pass',must_do:false});assert.equal(f.label(),'Palm Canyon trail');
  act('reaction',{idea_id:b,response:null,must_do:false});assert.match(f.label(),/Lunch/);
});
test('failures retain usable names, do not retry endlessly, and expired claims settle safely',async()=>{
  const f=fixture(),a=f.idea('Canyons'),b=f.idea('Lunch');f.add(a);f.add(b);
  let calls=0;const run=async()=>{calls++;throw new Error('Provider unavailable');};
  due(f.day);await processDayName(f.day,run);await processDayName(f.day,run);assert.equal(calls,1);assert.match(f.label(),/Canyons/);
  f.add(b,f.second);f.add(b);due(f.day);await processDayName(f.day,run);assert.equal(calls,1);
  db().prepare("UPDATE day_name_work SET status='running',claimed_at=0 WHERE day_id=?").run(f.day);
  await recoverDayNames();assert.equal((db().prepare('SELECT status FROM day_name_work WHERE day_id=?').get(f.day) as {status:string}).status,'done');
  for(const invalid of ['',123,'x'.repeat(101),'One\nTwo','<script>'])assert.throws(()=>cleanDayName(invalid));
});
test('shared names use only visible ideas, and names stay isolated to their trip',async()=>{
  const f=fixture(),a=f.idea('Public museum'),b=f.idea('Private surprise');f.add(a);f.add(b);
  due(f.day);await processDayName(f.day,async()=>({title:'Museum and private surprise',model:'fixture',usage:{}}));
  const source=await tripPageSource(f.trip),options=emptyTripPageOptions();
  assert.equal(projectTripPage(source,options).days[0].title,'Museum and private surprise');
  const filtered=projectTripPage(source,{...options,excludedIdeas:[b]});
  assert.equal(filtered.days[0].title,'Public museum');assert.ok(!JSON.stringify(filtered).includes('surprise'));
  assert.equal(projectTripPage(source,{...options,excludedIdeas:[a,b]}).days[0].title,'');
  const other=fixture();assert.equal(other.label(),'');assert.equal(other.read().days.some(d=>d.auto_title?.includes('surprise')),false);
});
test('deleting a day clears derived work and cache, preserves ideas, and rejects unauthorized mutations',async()=>{
  const f=fixture();f.add(f.idea('Canyons'));f.add(f.idea('Lunch'));due(f.day);
  await processDayName(f.day,async()=>({title:'Canyons and lunch',model:'fixture',usage:{}}));
  assert.throws(()=>mutate({id:'stranger',name:'Other'},{action:'schedule',data:{idea_id:f.read().ideas[0].id,day_id:f.second}}),/not found/);
  act('deleteDay',{id:f.day,revision:f.read().trip!.revision});
  assert.equal(cached(f.day).length,0);assert.equal(db().prepare('SELECT * FROM day_name_work WHERE day_id=?').get(f.day),undefined);assert.equal(f.read().ideas.length,2);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
