import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {scoutChoices,scoutInitial,scoutSelection,scoutBrief,filterScoutCandidates} from '../src/lib/scout';
import {db,closeDb} from '../src/lib/db';
import {appState,mutate} from '../src/lib/store';
import type {Idea} from '../src/lib/types';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-scout-'));
process.env.WANDERLUST_DATA_DIR=directory;process.env.GEMINI_API_KEY='isolated-no-network';process.env.BETTER_AUTH_SECRET='isolated-scout-secret-never-live';
await import('../scripts/migrate');
const people=[{id:'scout-lance',name:'Lance'},{id:'scout-tina',name:'Tina'}];
for(const p of people)db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(p.id,p.name,`${p.id}@test.invalid`,Date.now(),Date.now());
const act=(action:string,data:unknown)=>mutate(people[0],{action,data});
const trip=String(act('createTrip',{title:'Portugal',destination:'Porto · Algarve',start_date:'2027-04-02',end_date:'2027-04-25'}).tripId);
const make=(title:string,category:Idea['category'])=>String(act('createIdea',{trip_id:trip,title,category,location:'Porto'}).ideaId);
const hotel=make('Hotel one','stay'),hotel2=make('Hotel two','stay'),restaurant=make('Lunch','food');
mutate(people[1],{action:'reaction',data:{idea_id:hotel,response:'love',must_do:true}});
act('reaction',{idea_id:hotel2,response:'interested',must_do:false});

test('Scout groups category-matching favourites once and removes stale selections',()=>{
 const ideas=appState(people[0],trip).ideas,groups=scoutChoices(ideas,'stay');
 assert.deepEqual(groups.favourites.map(i=>i.id),[hotel]);assert.deepEqual(groups.others.map(i=>i.id),[hotel2]);
 assert.deepEqual(scoutSelection(ideas,'food',[hotel,restaurant,restaurant,'missing']),[restaurant]);
 assert.equal(scoutInitial('Porto · Douro · Algarve').area,'');assert.equal(scoutInitial('Porto, Portugal').area,'Porto, Portugal');
 assert.deepEqual(scoutInitial('Porto').selected,[]);
});
test('passed ideas are excluded from Scout inspiration and restored when Pass is cleared',()=>{
 const ideas=appState(people[0],trip).ideas;
 const passed=ideas.map(i=>i.id===hotel?{...i,reactions:[...i.reactions,{idea_id:i.id,user_id:people[0].id,response:'pass' as const,must_do:0}]}:i);
 assert.deepEqual(scoutChoices(passed,'stay').favourites,[]);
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
test('Scout rejects wrong-category and already-saved suggestions without inventing replacements',()=>{
 const saved=[{title:'Café do Rio',category:'food' as const,url:'https://www.example.com/cafe/'}];
 const candidates=[{title:'Cafe do Rio',category:'food' as const,url:''},{title:'A renamed cafe',category:'food' as const,url:'https://example.com/cafe?utm_source=scout'},{title:'A hotel',category:'stay' as const,url:'https://example.com/hotel'},{title:'A new place',category:'food' as const,url:'https://example.com/place?id=1'},{title:'A new place',category:'food' as const,url:'https://example.com/duplicate'},{title:'Another place',category:'food' as const,url:'https://example.com/place?id=2'}];
 assert.deepEqual(filterScoutCandidates(candidates,{category:'food',area:'Porto'},'research',saved).map(c=>c.title),['A new place','Another place']);
 assert.deepEqual(filterScoutCandidates(candidates,undefined,'compare',saved),[]);
 assert.equal(filterScoutCandidates(candidates,undefined,'research',saved),candidates);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
