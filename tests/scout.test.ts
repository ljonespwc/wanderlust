import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {scoutChoices,scoutInitial,scoutSelection,scoutArrangements,scoutInstructions,scoutBrief,filterScoutCandidates} from '../src/lib/scout';
import {db,closeDb} from '../src/lib/db';
import {appState,mutate} from '../src/lib/store';
import type {Idea} from '../src/lib/types';
import {runResearch,type Work} from '../src/lib/ai';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-scout-'));
process.env.WANDERLUST_DATA_DIR=directory;process.env.GEMINI_API_KEY='isolated-no-network';process.env.BETTER_AUTH_SECRET='isolated-scout-secret-never-live';
await import('../scripts/migrate');
const people=[{id:'scout-lance',name:'Lance'},{id:'scout-tina',name:'Tina'}];
for(const p of people)db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(p.id,p.name,`${p.id}@test.invalid`,Date.now(),Date.now());
db().prepare("UPDATE user SET profile_group='original-household'").run();
const act=(action:string,data:unknown)=>mutate(people[0],{action,data});
const trip=String(act('createTrip',{title:'Portugal',destination:'Porto · Algarve',start_date:'2027-04-02',end_date:'2027-04-25'}).tripId);
const make=(title:string,category:Idea['category'])=>String(act('createIdea',{trip_id:trip,title,category,location:'Porto'}).ideaId);
const hotel=make('Hotel one','stay'),hotel2=make('Hotel two','stay'),restaurant=make('Lunch','food');
mutate(people[1],{action:'reaction',data:{idea_id:hotel,response:'love',must_do:true}});
act('reaction',{idea_id:hotel2,response:'interested',must_do:false});

test('Scout groups category-matching loved once and removes stale selections',()=>{
 const ideas=appState(people[0],trip).ideas,groups=scoutChoices(ideas,'stay');
 assert.deepEqual(groups.loved.map(i=>i.id),[hotel]);assert.deepEqual(groups.others.map(i=>i.id),[hotel2]);
 assert.deepEqual(scoutSelection(ideas,'food',[hotel,restaurant,restaurant,'missing']),[restaurant]);
 assert.equal(scoutInitial('Porto · Douro · Algarve').area,'');assert.equal(scoutInitial('Porto, Portugal').area,'Porto, Portugal');
 assert.deepEqual(scoutInitial('Porto').selected,[]);
});
test('passed ideas are excluded from Scout inspiration and restored when Pass is cleared',()=>{
 const ideas=appState(people[0],trip).ideas;
 const passed=ideas.map(i=>i.id===hotel?{...i,reactions:[...i.reactions,{idea_id:i.id,user_id:people[0].id,response:'pass' as const,must_do:0}]}:i);
 assert.deepEqual(scoutChoices(passed,'stay').loved,[]);
 assert.deepEqual(scoutSelection(passed,'stay',[hotel,hotel2]),[hotel2]);
 assert.deepEqual(scoutSelection(ideas,'stay',[hotel,hotel2]),[hotel,hotel2]);
});
test('scoped research preserves explicit context, preferences and dates without changing ideas',()=>{
 const scope={category:'stay',area:'Porto'},before=appState(people[0],trip);
 const data={trip_id:trip,kind:'research',brief:'A quiet place',selected_ids:[hotel],scout:scope};
 const id=String(act('createJob',data).jobId),context=JSON.parse((db().prepare('SELECT context FROM ai_jobs WHERE id=?').get(id) as {context:string}).context);
 assert.deepEqual(context.scout,scope);assert.deepEqual(context.travelStyle,before.travelStyle);assert.equal(context.trip.start_date,'2027-04-02');
 assert.equal(act('createJob',data).jobId,id);
 assert.notEqual(act('createJob',{...data,scout:{...scope,area:'Algarve'}}).jobId,id);
 assert.notEqual(act('createJob',{...data,scout:undefined}).jobId,id);
 assert.deepEqual(appState(people[0],trip).ideas,before.ideas);
 act('cancelJob',{id});act('retryJob',{id});assert.deepEqual(appState(people[0],trip).jobs.find(j=>j.id===id)?.scout,scope);
});
test('scoped searches reject mismatched ideas and missing locations before research',()=>{
 const data={trip_id:trip,kind:'research',brief:'Find stays',scout:{category:'stay',area:'Porto'}};
 assert.throws(()=>act('createJob',{...data,selected_ids:[restaurant]}),/of this type/);
 assert.throws(()=>act('createJob',{...data,scout:{category:'stay',area:''}}),/town, region/);
 assert.throws(()=>act('createJob',{...data,scout:{category:'flight',area:'Porto'}}),/flying from/);
 assert.throws(()=>act('createJob',{...data,dining:{area:'Porto'}}),/find or compare/);
 assert.throws(()=>act('createJob',{...data,scout:{category:'food',area:'Near me',near:{lat:91,lng:0}}}),/90/);
});
test('Food routes to restaurant research while comparison remains a comparison',()=>{
 const scope={category:'food',area:'Ribeira',near:{lat:41.14,lng:-8.61}},food2=make('Dinner','food');
 const id=act('createJob',{trip_id:trip,kind:'research',brief:'Lunch',selected_ids:[restaurant],scout:scope}).jobId;
 const job=appState(people[0],trip).jobs.find(j=>j.id===id)!;assert.deepEqual(job.dining,{area:scope.area,near:scope.near});assert.deepEqual(job.selected_ids,[restaurant]);
 const compare=act('createJob',{trip_id:trip,kind:'compare',brief:'Compare these restaurants',selected_ids:[restaurant,food2],scout:{category:'food',area:''}}).jobId;
 const compared=appState(people[0],trip).jobs.find(j=>j.id===compare)!;assert.equal(compared.kind,'compare');assert.equal(compared.dining,undefined);
 assert.throws(()=>act('createJob',{trip_id:trip,kind:'compare',brief:'Compare',selected_ids:[restaurant],scout:{category:'food',area:''}}),/two to four/);
});
test('refinement retains scope and inspiration, and flights retain the route',()=>{
 const scope={category:'stay',area:'Porto'},first=act('createJob',{trip_id:trip,kind:'research',brief:'Find stays',selected_ids:[hotel],scout:scope}).jobId;
 const next=act('createJob',{trip_id:trip,kind:'research',brief:'A smaller place',selected_ids:[hotel],scout:scope,parent_id:first}).jobId;
 const state=appState(people[0],trip),job=state.jobs.find(j=>j.id===next)!;assert.deepEqual(job.scout,scope);assert.deepEqual(job.selected_ids,[hotel]);
 const flightScope={category:'flight' as const,area:'Porto',origin:'Vancouver'};
 const flight=act('createJob',{trip_id:trip,kind:'research',brief:scoutBrief(flightScope,''),scout:flightScope}).jobId;
 assert.deepEqual(appState(people[0],trip).jobs.find(j=>j.id===flight)?.scout,flightScope);
 assert.equal(scoutBrief(flightScope,''),'Find flights from Vancouver to Porto.');
});

test('day dining and Scout food corrections reach both model stages with location precedence and venue-first sources',async t=>{
 const area='Disneyland Park, Anaheim, California';
 const park=String(act('createIdea',{trip_id:trip,title:'Disneyland day out',category:'activity',location:area}).ideaId);
 const day=String(act('addDay',{trip_id:trip,title:'Disneyland for a Day'}).dayId);
 act('schedule',{idea_id:park,day_id:day,timing:'Morning'});
 const parent=String(act('createJob',{trip_id:trip,kind:'research',brief:'Somewhere nice along the main strip where Disney has all those bars and restaurants',selected_ids:[park],dining:{area,day_id:day}}).jobId);
 db().prepare("UPDATE ai_jobs SET status='ready',summary='Restaurants along Main Street, U.S.A.' WHERE id=?").run(parent);
 const calls:{contents:{parts:{text:string}[]}[];generationConfig?:{responseMimeType?:string};tools?:unknown[]}[]=[];
 const generic={title:'Main Street, U.S.A.',uri:'https://dining-fixture.invalid/main-street/'},venue={title:'Carnation Cafe | Dining',uri:'https://dining-fixture.invalid/carnation-cafe/'};
 t.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
  const request=new Request(input,init);assert.equal(new URL(request.url).hostname,'generativelanguage.googleapis.com');
  const body=await request.json();calls.push(body);
  const structured=body.generationConfig?.responseMimeType==='application/json';
  // Deliberately put the general page first in the model output: source
  // selection must still promote the attributed restaurant-specific page.
  const text=structured?JSON.stringify({summary:'Synthetic result',candidates:[{title:'Carnation Café',category:'food',location:area,reason:'Fixture',sourceIndices:[0,1],details:[],gaps:'',existingIdeaId:null}]}):'Synthetic restaurant research';
  return Response.json({candidates:[{content:{role:'model',parts:[{text}]},...(!structured?{groundingMetadata:{groundingChunks:[{web:generic},{web:venue}]}}:{})}]});
 });
 const before=appState(people[0],trip);
 for(const [brief,fromScout] of [
  ['I want a nice place for dinner in the evening along the Downtown Disney District',false],
  ['I want dinner restaurants in downtown Disney.',false],
  ['A relaxed dinner with outdoor seating.',false],
  ['Find places to eat in Disneyland Park. Actually, dinner in Downtown Disney District.',true],
  ['Find places to eat in Disneyland Park. Somewhere nice along the main strip where Disney has all those bars and restaurants.',true]
 ] as const){
  const id=String(act('createJob',{trip_id:trip,kind:'research',brief,parent_id:parent,...(fromScout?{selected_ids:[],scout:{category:'food',area}}:{selected_ids:[park],dining:{area,day_id:day}})}).jobId);
  const job=db().prepare('SELECT * FROM ai_jobs WHERE id=?').get(id) as Work;
  const stored=JSON.parse(job.context);assert.equal(stored.dining.area,area);assert.equal(job.brief,brief);assert.equal(stored.parent.summary,'Restaurants along Main Street, U.S.A.');
  calls.length=0;const result=await runResearch(job,new AbortController().signal);
  assert.equal(calls.length,2);assert.ok(calls[0].tools?.length);assert.equal(calls[1].tools,undefined);
  for(const call of calls){
   const prompt=call.contents[0].parts[0].text;
   assert.ok(prompt.includes('Request: '+brief));
   assert.match(prompt,/latest explicit location in Request overrides dining.area, saved stops and previous results/);
   assert.match(prompt,/use dining.area only when Request gives no location/);
   assert.doesNotMatch(prompt,/Find three distinct real restaurants in Disneyland Park|The request can narrow the area/);
   assert.match(prompt,/Put that page first in sourceIndices/);
   if(fromScout)assert.match(prompt,/latest explicit location in Request overrides scout.area/);
  }
  assert.equal(result.candidates[0].url,venue.uri);
  assert.deepEqual(result.candidates[0].sources.map(s=>s.url),[venue.uri,generic.uri]);
 }
 const after=appState(people[0],trip);assert.deepEqual(after.ideas,before.ideas);assert.deepEqual(after.dayItems,before.dayItems);
});
test('Scout rejects wrong-category and already-saved suggestions without inventing replacements',()=>{
 const saved=[{title:'Café do Rio',category:'food' as const,url:'https://www.example.com/cafe/'}];
 const candidates=[{title:'Cafe do Rio',category:'food' as const,url:''},{title:'A renamed cafe',category:'food' as const,url:'https://example.com/cafe?utm_source=scout'},{title:'A hotel',category:'stay' as const,url:'https://example.com/hotel'},{title:'A new place',category:'food' as const,url:'https://example.com/place?id=1'},{title:'A new place',category:'food' as const,url:'https://example.com/duplicate'},{title:'Another place',category:'food' as const,url:'https://example.com/place?id=2'}];
 assert.deepEqual(filterScoutCandidates(candidates,{category:'food',area:'Porto'},'research',saved).map(c=>c.title),['A new place','Another place']);
 assert.deepEqual(filterScoutCandidates(candidates,undefined,'compare',saved),[]);
 assert.equal(filterScoutCandidates(candidates,undefined,'research',saved),candidates);
});

test('Scout separates arrangements from inspiration without excluding booked experiences',()=>{
 const base=appState(people[0],trip).ideas[0];
 const idea=(id:string,category:Idea['category'],booked=0):Idea=>({...base,id,title:id,category,booked,reactions:[{idea_id:id,user_id:people[0].id,response:'love',must_do:1}]});
 const excluded=[idea('Outbound','flight'),idea('Return','flight',1),idea('Our condo','stay',1),idea('Avis car rental','other'),idea('Airport transfer to condo','activity',1)];
 const included=[idea('Possible condo','stay'),idea('Dinner','food',1),idea('Museum','activity',1),idea('Scenic train ride','tour',1),idea('A walk','hike',1),idea('A guidebook','other'),idea('Desert driving tour','activity'),idea('Tour with airport transfer','tour')];
 const passed={...idea('Passed condo','stay'),reactions:[{idea_id:'Passed condo',user_id:people[1].id,response:'pass' as const,must_do:0}]};
 const ideas=[...excluded,...included,passed],groups=scoutChoices(ideas,'all');
 assert.deepEqual(groups.loved.map(i=>i.id),included.map(i=>i.id));assert.deepEqual(groups.others,[]);
 const plain=ideas.map(i=>({...i,reactions:i.id===passed.id?i.reactions:[]}));
 assert.deepEqual(scoutChoices(plain,'all').others.map(i=>i.id),included.map(i=>i.id));
 assert.deepEqual(scoutChoices(ideas,'stay').loved.map(i=>i.id),['Possible condo']);
 assert.deepEqual(scoutChoices(ideas,'flight'),{loved:[],others:[]});
 assert.deepEqual(scoutSelection(ideas,'all',ideas.map(i=>i.id)),included.map(i=>i.id));
});
test('background arrangements keep location and timing but not private booking data or passed ideas',()=>{
 const base=appState(people[0],trip).ideas[0];
 const flight:Idea={...base,id:'flight-context',category:'flight',booked:0,details:{flightNumber:'WS 262',origin:'YVR',destination:'PSP',departure:'2027-01-04T09:00',arrival:'2027-01-04T12:00',departureZone:'America/Vancouver',confirmation:'PRIVATE123',baggage:'private notes'},note:'Private confirmation notes'};
 const stay:Idea={...base,id:'stay-context',category:'stay',booked:1,location:'Movie Colony',details:{checkInDate:'2027-01-04',checkOutDate:'2027-01-15',address:'A condo address',confirmation:'PRIVATE456',doorCode:'1234'}};
 const passed:Idea={...flight,id:'passed-context',reactions:[{idea_id:'passed-context',user_id:people[0].id,response:'pass',must_do:0}]};
 const result=scoutArrangements([flight,stay,passed], [{id:'stop',day_id:'arrival-day',idea_id:flight.id,timing:'Morning arrival',position:1}]);
 assert.equal(result.length,2);assert.equal(result[0].booked,false);assert.equal(result[1].booked,true);
 assert.equal(result[0].details.departure,flight.details.departure);assert.equal(result[0].details.destination,'PSP');
 assert.equal(result[1].location,'Movie Colony');assert.equal(result[1].details.checkOutDate,'2027-01-15');
 assert.deepEqual(result[0].planned,[{day_id:'arrival-day',timing:'Morning arrival'}]);
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE|baggage|confirmation|doorCode|Private confirmation/);
 assert.match(scoutInstructions({category:'all',area:'Palm Springs'},'research'),/Unbooked arrangements are tentative/);
});
test('submitted stale arrangements are cleared from inspiration but retained in trip context',()=>{
 const flight=make('Outbound flight','flight'),stay=make('Booked condo','stay');
 act('editIdea',{...appState(people[0],trip).ideas.find(i=>i.id===stay)!,booked:true});
 const id=String(act('createJob',{trip_id:trip,kind:'research',brief:'Find interesting places',selected_ids:[flight,stay,restaurant],scout:{category:'all',area:'Porto'}}).jobId);
 const state=appState(people[0],trip),job=state.jobs.find(j=>j.id===id)!;
 assert.deepEqual(job.selected_ids,[restaurant]);
 const context=JSON.parse((db().prepare('SELECT context FROM ai_jobs WHERE id=?').get(id) as {context:string}).context);
 assert.ok(context.ideas.some((i:Idea)=>i.id===flight));assert.ok(context.ideas.some((i:Idea)=>i.id===stay));
 assert.ok(state.ideas.some(i=>i.id===flight));
 const extract=String(act('createJob',{trip_id:trip,kind:'extract',brief:'Check flight details',selected_ids:[flight]}).jobId);
 assert.deepEqual(appState(people[0],trip).jobs.find(j=>j.id===extract)?.selected_ids,[flight]);
});
test('retry and refinement recheck newly booked stays without changing the saved ideas',()=>{
 const stay1=make('Retry hotel one','stay'),stay2=make('Retry hotel two','stay');
 const request={trip_id:trip,kind:'research',brief:'Quiet stays',selected_ids:[stay1,stay2],scout:{category:'stay',area:'Porto'}};
 const id=String(act('createJob',request).jobId),compare=String(act('createJob',{...request,kind:'compare'}).jobId);
 act('cancelJob',{id});act('cancelJob',{id:compare});act('editIdea',{...appState(people[0],trip).ideas.find(i=>i.id===stay1)!,booked:true});
 act('retryJob',{id});assert.deepEqual(appState(people[0],trip).jobs.find(j=>j.id===id)?.selected_ids,[stay2]);
 assert.throws(()=>act('retryJob',{id:compare}),/two to four/);
 const refined=String(act('createJob',{...request,brief:'Closer to the water',parent_id:id}).jobId);
 assert.deepEqual(appState(people[0],trip).jobs.find(j=>j.id===refined)?.selected_ids,[stay2]);
 assert.equal(appState(people[0],trip).ideas.find(i=>i.id===stay1)?.booked,1);
});

test('an empty completed search can be retried without losing context, but existing suggestions cannot',()=>{
 const id=String(act('createJob',{trip_id:trip,kind:'research',brief:'A fresh hotel request',scout:{category:'stay',area:'Tokyo'}}).jobId);
 db().prepare("UPDATE ai_jobs SET status='ready',summary='Could not verify properties' WHERE id=?").run(id);
 const before=appState(people[0],trip);
 act('retryJob',{id});
 const queued=appState(people[0],trip).jobs.find(j=>j.id===id)!;
 assert.equal(queued.status,'queued');assert.equal(queued.brief,'A fresh hotel request');assert.deepEqual(queued.scout,{category:'stay',area:'Tokyo'});
 assert.deepEqual(appState(people[0],trip).ideas,before.ideas);
 assert.throws(()=>act('retryJob',{id}),/cannot be retried/);
 db().prepare("UPDATE ai_jobs SET status='ready' WHERE id=?").run(id);
 db().prepare("INSERT INTO ai_candidates(id,job_id,trip_id,title,category,reason,evidence_date,position) VALUES('retry-result',?,?,'A verified hotel','stay','Fixture','now',0)").run(id,trip);
 assert.throws(()=>act('retryJob',{id}),/cannot be retried/);
});

after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
