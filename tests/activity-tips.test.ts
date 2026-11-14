import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {db,closeDb,now} from '../src/lib/db';
import {mutate,appState} from '../src/lib/store';
import {runResearch,type Work} from '../src/lib/ai';
import {emptyTravelStyle,travelContext,styleQuestions} from '../src/lib/travel-style';
import {emptyTaste} from '../src/lib/travel-taste';
import {supportsActivityTips,hasActivityTips,activityTipFields,activityDetailsBrief} from '../src/lib/activity-tips';
import type {Details} from '../src/lib/types';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-activity-tips-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-activity-tips-test-secret';
process.env.GEMINI_API_KEY='isolated-test-only';
await import('../scripts/migrate');
const user={id:'activity-tester',name:'Tester'};
db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(user.id,user.name,'activity@test.invalid',Date.now(),Date.now());
const call=(action:string,data:unknown)=>mutate(user,{action,data});
const tripId=String(call('createTrip',{title:'Activity tips test'}).tripId);
const ideaId=String(call('createIdea',{trip_id:tripId,title:'The canyon walk',category:'hike',location:'Palm Springs',note:'My own note',details:{openingHours:'Saved hours',access:'My access note',_placeId:'test-place'}}).ideaId);
const current=()=>appState(user,tripId).ideas.find(i=>i.id===ideaId)!;
function proposal(details:Details,gaps=''){
 const target=current(),id=randomUUID();
 const jobId=String(call('createJob',{trip_id:tripId,kind:'extract',brief:activityDetailsBrief,selected_ids:[ideaId]}).jobId);
 db().prepare("UPDATE ai_jobs SET status='ready',updated_at=? WHERE id=?").run(now(),jobId);
 db().prepare('INSERT INTO ai_candidates(id,job_id,trip_id,title,category,url,location,reason,details,sources,gaps,target_idea_id,target_revision,evidence_date,position) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,jobId,tripId,target.title,'hike','','Palm Springs','Useful before you go.',JSON.stringify(details),'[]',gaps,ideaId,target.revision,now(),0);
 return {id,target_revision:target.revision};
}

test('activity extraction scopes preferences by category and never invents an unanswered profile',()=>{
 const style={...emptyTravelStyle(),updatedAt:now(),choices:Object.fromEntries(styleQuestions.map(q=>[q.id,'left' as const])),taste:{...emptyTaste(),interests:['art' as const,'hikes' as const],walkDuration:'short' as const,walkTerrain:'level' as const,stayFeatures:{kitchen:'require' as const}},mealBudget:60,hotelBudget:300,access:'Step-free access'};
 for(const category of ['stay','activity','tour','hike','other']){
  assert.ok(supportsActivityTips(category));
  const context=travelContext(style,'extract',false,category)!;
  assert.equal(context.requirements.access,'Step-free access');
  assert.ok(!context.priorities.some(p=>p.preference==='Restaurant atmosphere'||p.preference==='Flight priorities'));
  assert.ok(!('mealPerPersonIncludingDrinks' in context.budgets));
  if(category==='stay'){assert.equal(context.budgets.hotelPerRoomPerNight,300);assert.ok(context.priorities.some(p=>p.preference==='A kitchen'));}
  else{assert.ok(!('hotelPerRoomPerNight' in context.budgets));assert.ok(!context.priorities.some(p=>p.preference==='A kitchen'));}
 }
 const hike=travelContext(style,'extract',false,'hike')!;
 assert.ok(hike.priorities.some(p=>p.preference==='Walking time'&&p.value.includes('one hour')));
 assert.ok(hike.priorities.some(p=>p.preference==='Walking terrain'&&p.value.includes('level')));
 assert.ok(!hike.priorities.some(p=>p.value.includes('museums')));
 assert.ok(travelContext(style,'extract',false,'activity')!.priorities.some(p=>p.value.includes('museums')));
 assert.equal(travelContext(emptyTravelStyle(),'extract',false,'activity'),undefined);
 assert.equal(travelContext(style,'extract',false,'flight'),undefined);
 assert.equal(supportsActivityTips('flight'),false);assert.equal(supportsActivityTips('food'),false);
});

test('both research stages include factual basics and preference-aware tips; identity and three-tip limit are enforced',async()=>{
 const original=globalThis.fetch,calls:string[]=[];
 let fields:Record<string,string>={distance:'2 km',difficulty:'Easy',experienceTips:'The signed loop includes the palm grove.',preparationTips:'Carry water as the operator requests.',fitTips:'For a short walk, consider the signed 2 km loop.',timingTips:'An extra tip must be capped.',_activityTipsVersion:'forged'};
 let sourced=true;
 globalThis.fetch=async(input,init)=>{
  const body=await new Request(input,init).text();calls.push(body);const parsed=JSON.parse(body);
  const structured=parsed.generationConfig?.responseMimeType==='application/json';
  const text=structured?JSON.stringify({summary:'Fixture',candidates:[{title:'Wrong name',category:'food',location:'Wrong town',reason:'A few useful things.',sourceIndices:[0],details:Object.entries(fields).map(([key,value])=>({key,value})),gaps:'Current conditions remain unconfirmed.',existingIdeaId:null}]}):'Source-backed visitor information fixture';
  return new Response(JSON.stringify({candidates:[{content:{role:'model',parts:[{text}]},finishReason:'STOP',...(!structured&&sourced?{groundingMetadata:{groundingChunks:[{web:{title:'Operator visit fixture',uri:'https://activity-test.invalid/visit'}}]}}:{})}]}),{headers:{'content-type':'application/json'}});
 };
 try{
  call('priority',{idea_id:ideaId,enabled:true});call('reaction',{idea_id:ideaId,response:'interested'});
  const context=appState(user,tripId);context.travelStyle={...emptyTravelStyle(),updatedAt:now(),choices:{walking:'left',hotelStyle:'right'},access:'Step-free entrance'};
  const work:Work={id:'mock',trip_id:tripId,user_id:user.id,kind:'extract',brief:activityDetailsBrief,selected_ids:JSON.stringify([ideaId]),context:JSON.stringify(context),attempt:0};
  const result=await runResearch(work,new AbortController().signal);
  assert.equal(calls.length,2);
  for(const body of calls){assert.match(body,/shared trip flag/);assert.match(body,/Missing reactions mean unanswered/);assert.doesNotMatch(body,/must_do/);assert.ok(body.replaceAll('\\"','"').includes('"priority":true'));assert.match(body,/interested/);assert.match(body,/Step-free entrance/);assert.match(body,/Prefer gentle walks/);assert.match(body,/Keep factual basics complete/);assert.match(body,/Do not suggest a different place/);assert.match(body,/Look for address/);assert.doesNotMatch(body,/well-equipped hotels/);}
  const c=result.candidates[0];assert.equal(c.title,current().title);assert.equal(c.category,'hike');assert.equal(c.location,'Palm Springs');assert.equal(c.details.distance,'2 km');assert.equal(c.details.difficulty,'Easy');assert.equal(c.details._activityTipsVersion,'1');assert.equal(activityTipFields(c.details).length,3);assert.equal(current().enriched,0);
  fields={distance:'2 km'};const factsOnly=await runResearch(work,new AbortController().signal);assert.equal(factsOnly.candidates.length,1);assert.equal(hasActivityTips(factsOnly.candidates[0].details),false);
  fields={};assert.equal((await runResearch(work,new AbortController().signal)).candidates.length,0);
  fields={fitTips:'An unsupported suitability claim'};sourced=false;assert.equal((await runResearch(work,new AbortController().signal)).candidates.length,0);
 }finally{globalThis.fetch=original;}
});

test('saving practical details and tips updates one idea while preserving its notes, reactions and plan',()=>{
 const dayId=String(call('addDay',{trip_id:tripId,title:'Canyon day'}).dayId);call('schedule',{idea_id:ideaId,day_id:dayId,timing:'Morning'});call('reaction',{idea_id:ideaId,response:'love',must_do:true});
 const before=current(),plan=appState(user,tripId).dayItems;
 const p=proposal({_activityTipsVersion:'1',distance:'2 km',fitTips:'Consider the short signed loop.'},'Current conditions need checking.');
 assert.deepEqual(current(),before);
 call('acceptCandidate',{...p,title:before.title,details:{distance:'2 km',fitTips:'Consider the short signed loop.',_activityTipsVersion:'forged'}});
 const saved=current();assert.equal(saved.id,before.id);assert.equal(saved.title,before.title);assert.equal(saved.note,before.note);assert.equal(saved.category,'hike');assert.equal(saved.details.access,'My access note');assert.equal(saved.details.openingHours,'Saved hours');assert.equal(saved.details._placeId,'test-place');assert.equal(saved.details._activityTipsVersion,'1');assert.equal(saved.details.evidenceNotes,'Current conditions need checking.');assert.equal(saved.details.distance,'2 km');assert.ok(hasActivityTips(saved.details));assert.deepEqual(saved.reactions,before.reactions);assert.deepEqual(appState(user,tripId).dayItems,plan);assert.equal(appState(user,tripId).ideas.length,1);
});

test('refresh replaces the tip set, clears resolved gaps, keeps other details and rejects concurrent edits',()=>{
 const p=proposal({_activityTipsVersion:'1',preparationTips:'The operator asks visitors to carry water.'});call('acceptCandidate',p);
 assert.equal(current().details.fitTips,undefined);assert.equal(current().details.distance,'2 km');assert.equal(current().details.evidenceNotes,'');assert.equal(current().details.access,'My access note');
 const stale=proposal({_activityTipsVersion:'1',distance:'3 km',fitTips:'New advice.'});const saved=current();call('editIdea',{...saved,booked:Boolean(saved.booked),note:'Updated personal note'});
 assert.throws(()=>call('acceptCandidate',stale),/changed since/);
 const facts=proposal({_activityTipsVersion:'1',distance:'2 km'});call('acceptCandidate',facts);assert.equal(hasActivityTips(current().details),false);assert.equal(current().note,'Updated personal note');
});

test('tip recognition ignores empty fields and prototype keys',()=>{
 assert.deepEqual(activityTipFields({_activityTipsVersion:'1',fitTips:'Useful advice',constructor:'bad',preparationTips:'',distance:'2 km'}),[['fitTips','Useful advice']]);
 assert.equal(hasActivityTips({fitTips:'Legacy custom text'}),false);assert.equal(hasActivityTips({_activityTipsVersion:'1',fitTips:''}),false);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
