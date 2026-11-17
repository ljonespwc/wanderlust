import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import Database from 'better-sqlite3';
import {db,closeDb} from '../src/lib/db';
import {mutate,appState} from '../src/lib/store';
import {preferences,companionState} from '../src/lib/companion';
import {activityLink,activityText} from '../src/lib/companion-types';
import {emptyTravelStyle,styleValues,travelContext,styleQuestions,type TravelStyle} from '../src/lib/travel-style';
import {sharedTravelStyle,resetTravelStyle} from '../src/lib/travel-style-store';
import {runResearch,type Work} from '../src/lib/ai';
import {emptyTaste,tasteValues} from '../src/lib/travel-taste';
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-style-'));
process.env.WANDERLUST_DATA_DIR=directory;process.env.BETTER_AUTH_SECRET='isolated-style-test-secret-never-used-live';process.env.GEMINI_API_KEY='isolated-style-test';
await import('../scripts/migrate');
const lance={id:'l',name:'Lance'},tina={id:'t',name:'Tina'};
for(const u of [lance,tina])db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(u.id,u.name,`${u.id}@test.invalid`,Date.now(),Date.now());
db().prepare("UPDATE user SET profile_group='original-household'").run();
const call=(user:typeof lance,action:string,data:unknown)=>mutate(user,{action,data});
const trip=String(call(lance,'createTrip',{title:'Shared profile test'}).tripId);
const otherTrip=String(call(lance,'createTrip',{title:'Another trip'}).tripId);
function save(user=lance,overrides:Record<string,unknown>={}){const s=sharedTravelStyle(lance.id,trip);return call(user,'saveTravelStyle',{version:s.version,...styleValues(s),trip_id:trip,...overrides}).travelStyle as TravelStyle;}
function job(brief='Find a hotel',extra:Record<string,unknown>={}){return String(call(lance,'createJob',{trip_id:trip,kind:'research',brief,...extra}).jobId);}
function context(id:string){return JSON.parse((db().prepare('SELECT context FROM ai_jobs WHERE id=?').get(id) as {context:string}).context);}

test('a trip profile is visible to its members and isolated from other trips without resetting personal onboarding or reactions',()=>{
 assert.deepEqual(appState(tina,trip).travelStyle,emptyTravelStyle());
 call(tina,'guide',{mode:'active',step:1});call(lance,'guide',{mode:'done',notificationsAsked:true});
 const tinaGuide=preferences(tina.id).guide,lancePrefs=preferences(lance.id);
 const revision=appState(lance,trip).trip!.revision;
 const s=save(lance,{choices:{pace:'left',hotelSpending:'right'},mealBudget:55,hotelBudget:230,currency:'eur',dietary:'Vegetarian options',access:'Step-free access'});
 assert.equal(s.version,1);assert.equal(s.currency,'EUR');assert.equal(s.updatedBy,'l');
 assert.deepEqual(appState(tina,trip).travelStyle,s);assert.deepEqual(appState(tina,otherTrip).travelStyle,emptyTravelStyle());assert.deepEqual(appState(lance).travelStyle,emptyTravelStyle());
 assert.deepEqual(preferences(tina.id).guide,tinaGuide);
 assert.deepEqual(preferences(lance.id),{...lancePrefs,guide:{...lancePrefs.guide,travelStyleAsked:true}});
 assert.equal(appState(lance,trip).trip!.revision,revision);
 const updates=companionState(tina.id).activity.filter(a=>a.kind==='travel_style');assert.equal(updates.length,1);
 assert.equal(activityText(updates[0]),'Lance updated this trip’s travel style');assert.equal(activityLink(updates[0]),`/app?trip=${trip}&preferences=travel`);
 assert.equal(companionState(lance.id).activity.filter(a=>a.kind==='travel_style').length,0);
 const id=String(call(tina,'createIdea',{trip_id:trip,title:'A place',category:'activity'}).ideaId);
 call(tina,'reaction',{idea_id:id,response:'pass',must_do:false});assert.deepEqual(sharedTravelStyle(lance.id,trip),s);
});
test('concurrent edits are protected, no-op saves stay quiet, and either person can clear a preference',()=>{
 const before=sharedTravelStyle(lance.id,trip),n=companionState(lance.id).activity.length;
 save(tina);assert.equal(sharedTravelStyle(lance.id,trip).version,before.version);assert.equal(companionState(lance.id).activity.length,n);
 const newer=save(tina,{choices:{pace:'either'},dietary:'',hotelBudget:null});
 assert.throws(()=>call(lance,'saveTravelStyle',{version:before.version,...styleValues(before),trip_id:trip}),e=>Boolean(e&&typeof e==='object'&&'status' in e&&e.status===409));
 assert.deepEqual(sharedTravelStyle(lance.id,trip),newer);assert.equal(newer.updatedBy,'t');assert.equal(newer.dietary,'');assert.equal(newer.hotelBudget,null);
});
test('invalid profile values never replace the confirmed profile',()=>{
 const before=sharedTravelStyle(lance.id,trip);
 for(const values of [{choices:{pace:'invented'}},{choices:{unknown:'left'}},{currency:'XYZ'},{hotelBudget:-1},{mealBudget:Infinity},{access:'x'.repeat(601)},{trip_id:'missing'}])assert.throws(()=>save(lance,values));
 assert.deepEqual(sharedTravelStyle(lance.id,trip),before);
 db().prepare("INSERT OR REPLACE INTO app_settings(key,value) VALUES('maintenance','1')").run();
 assert.throws(()=>save(),/backup/);db().prepare("DELETE FROM app_settings WHERE key='maintenance'").run();
});
test('new, refined, and retried Scout jobs capture the confirmed profile; deduplication respects profile changes',()=>{
 const first=job();assert.equal(context(first).travelStyle.version,sharedTravelStyle(lance.id,trip).version);assert.equal(job(),first);
 save(tina,{choices:{pace:'right',hotelStyle:'left',cuisine:'left'},mealBudget:60});
 const second=job();assert.notEqual(second,first);assert.equal(context(second).travelStyle.version,sharedTravelStyle(lance.id,trip).version);
 const refined=job('Try something quieter',{parent_id:first});assert.deepEqual(context(refined).travelStyle,sharedTravelStyle(lance.id,trip));
 call(lance,'cancelJob',{id:first});call(lance,'retryJob',{id:first});assert.deepEqual(context(first).travelStyle,sharedTravelStyle(lance.id,trip));
 const day=job('An easy day',{kind:'day',planning:{day_id:null,title:'Porto',date:null}});
 const dining=job('Lunch',{dining:{area:'Porto'}});assert.deepEqual(context(day).travelStyle,context(dining).travelStyle);
});
test('card choices map exactly to relevant Scout preferences without guessing at unanswered fields',()=>{
 const style:TravelStyle={...emptyTravelStyle(),version:1,updatedAt:new Date().toISOString(),choices:Object.fromEntries(styleQuestions.map(q=>[q.id,'left'])),currency:'EUR',hotelBudget:200,mealBudget:50,access:'Step-free access',dietary:'Vegetarian'};
 const full=travelContext(style,'research')!;assert.equal(full.priorities.length,12);
 for(const q of styleQuestions)assert.equal(full.priorities.find(p=>p.preference===q.label)?.value,q.left.preference);
 const dining=travelContext(style,'research',true)!,day=travelContext(style,'day')!;
 assert.equal('hotelPerRoomPerNight' in dining.budgets,false);assert.equal('hotelPerRoomPerNight' in day.budgets,false);
 assert.ok(dining.priorities.some(p=>p.preference==='Restaurant confidence'));assert.ok(!day.priorities.some(p=>p.preference==='Flight priorities'));
 assert.equal(day.requirements.access,'Step-free access');assert.equal(dining.budgets.mealPerPersonIncludingDrinks,50);
 assert.equal(travelContext(style,'extract'),undefined);assert.equal(travelContext(emptyTravelStyle(),'research'),undefined);
 assert.deepEqual(travelContext({...style,choices:{}},'research')!.priorities,[]);
});
test('both actual Gemini request stages receive preferences, while extraction has no preference context',async()=>{
 const original=globalThis.fetch;const calls:string[]=[];
 globalThis.fetch=async(input,init)=>{const request=new Request(input,init);const body=await request.text();calls.push(body);const parsed=JSON.parse(body);const text=parsed.generationConfig?.responseMimeType==='application/json'?JSON.stringify({summary:'Fixture result',candidates:[]}):'Verified research fixture';return new Response(JSON.stringify({candidates:[{content:{role:'model',parts:[{text}]},finishReason:'STOP'}]}),{headers:{'content-type':'application/json'}});};
 try{
  const state=appState(lance,trip);state.ideas=[];const work:Work={id:'mock',trip_id:trip,user_id:'l',kind:'research',brief:'A comfortable hotel',selected_ids:'[]',context:JSON.stringify(state),attempt:0};
  await runResearch(work,new AbortController().signal);assert.equal(calls.length,2);
  for(const body of calls){assert.match(body,/Shared travel preferences/);assert.match(body,/Step-free access/);assert.match(body,/mealPerPersonIncludingDrinks/);assert.match(body,/current request may explicitly override soft/);}
  calls.length=0;await runResearch({...work,kind:'extract'},new AbortController().signal);assert.equal(calls.length,2);
  assert.ok(JSON.parse(calls[0]).tools.some((tool:{googleSearch?:unknown})=>tool.googleSearch));
  for(const body of calls){assert.ok(!body.includes('Step-free access'));assert.ok(!body.includes('Shared by Lance and Tina'));assert.match(body,/Fill in the ONE selected saved idea/);assert.match(body,/opening hours/);}
 }finally{globalThis.fetch=original;}
});
test('visual survey choices persist for both people and distinguish preferred from required amenities',()=>{
 const taste={...emptyTaste(),priorities:['food','value','location'] as const,interests:['markets','coast','art'] as const,stayTypes:['apartment'] as const,stayQualities:['character','comfort'] as const,stayFeatures:{kitchen:'require',pool:'prefer'},walkDuration:'medium',walkTerrain:'hills'};
 const s=save(lance,{taste});assert.deepEqual(s.taste,taste);assert.deepEqual(appState(tina,trip).travelStyle.taste,taste);
 const stay=travelContext(s,'research',false,'stay')!;
 assert.ok(stay.priorities.some(p=>p.preference==='A kitchen'&&p.value.startsWith('Required')));
 assert.ok(stay.priorities.some(p=>p.preference==='A pool'&&p.value.includes('optional')));
 assert.ok(stay.priorities.some(p=>p.value.includes('Apartments and condos')));
 assert.ok(!stay.priorities.some(p=>p.preference==='Walking time'||p.preference==='Restaurant atmosphere'));
 const food=travelContext(s,'research',false,'food')!;
 assert.ok(food.priorities.some(p=>p.preference==='Really good food'));
 assert.ok(!food.priorities.some(p=>p.preference==='A kitchen'||p.preference==='Places we like to stay'||p.preference==='Walking time'));
 const day=travelContext(s,'day')!;
 assert.ok(day.priorities.some(p=>p.value.includes('one to three hours')));
 assert.ok(day.priorities.some(p=>p.value.includes('Some hills')));
 assert.ok(!day.priorities.some(p=>p.preference==='Places we like to stay'));
 assert.equal(day.requirements.access,s.access);
});
test('new survey validation rejects unknown, repeated, excessive and invalid importance choices',()=>{
 const before=sharedTravelStyle(lance.id,trip),base=tasteValues(before);
 for(const taste of [{...base,interests:['made-up']},{...base,interests:['art','art']},{...base,priorities:['food','value','location','comfort']},{...base,stayFeatures:{kitchen:'maybe'}},{...base,walkDuration:'all week'},{...base,walkTerrain:'technical'},{...base,extra:'unknown'}])assert.throws(()=>save(tina,{taste}));
 assert.deepEqual(sharedTravelStyle(lance.id,trip),before);
});
test('old clients preserve richer choices and a newer revision protects them against stale saves',()=>{
 const before=sharedTravelStyle(lance.id,trip);const oldInput={version:before.version,...styleValues(before),trip_id:trip};delete oldInput.taste;
 const result=call(tina,'saveTravelStyle',oldInput).travelStyle as TravelStyle;
 assert.deepEqual(result.taste,before.taste);assert.equal(result.version,before.version);
 const updated=save(tina,{taste:{...tasteValues(before),stayFeatures:{kitchen:'prefer'}}});
 assert.throws(()=>call(lance,'saveTravelStyle',oldInput),/preferences changed/);
 assert.deepEqual(sharedTravelStyle(lance.id,trip),updated);
});
test('cleared interests are unknown and no detailed choices are invented for an older profile',()=>{
 const s=save(lance,{choices:{},taste:emptyTaste()});
 assert.deepEqual(travelContext(s,'research')!.priorities,[]);
 const legacy={...s,choices:{interests:'left' as const,hotelStyle:'right' as const,walking:'left' as const}};delete legacy.taste;
 assert.deepEqual(tasteValues(legacy),emptyTaste());
 assert.equal(travelContext(legacy,'research')!.priorities.length,3);
 const explicit={...legacy,taste:{...emptyTaste(),interests:['art' as const],stayTypes:['apartment' as const],walkDuration:'medium' as const}};
 const relevant=travelContext(explicit,'research')!.priorities;
 assert.ok(!relevant.some(p=>['Things to explore','Hotel style','Walks & hikes'].includes(p.preference)));
 assert.ok(relevant.some(p=>p.value.includes('Art, galleries')));
});
test('category-specific visual preferences reach both Gemini stages without provider calls',async()=>{
 save(lance,{taste:{...emptyTaste(),stayTypes:['apartment'],stayFeatures:{kitchen:'require'},interests:['art'],walkDuration:'long'}});
 const original=globalThis.fetch,calls:string[]=[];
 globalThis.fetch=async(input,init)=>{const body=await new Request(input,init).text();calls.push(body);const structured=JSON.parse(body).generationConfig?.responseMimeType==='application/json';return new Response(JSON.stringify({candidates:[{content:{role:'model',parts:[{text:structured?JSON.stringify({summary:'Fixture',candidates:[]}):'Fixture research'}]},finishReason:'STOP'}]}),{headers:{'content-type':'application/json'}});};
 try{
  const context={...appState(lance,trip),ideas:[],scout:{category:'stay',area:'Porto'}};
  await runResearch({id:'visual-style',trip_id:trip,user_id:'l',kind:'research',brief:'A place to stay',selected_ids:'[]',context:JSON.stringify(context),attempt:0},new AbortController().signal);
  assert.equal(calls.length,2);for(const body of calls){assert.match(body,/Apartments and condos/);assert.match(body,/Required for accommodation/);assert.ok(!body.includes('Walking time'));assert.ok(!body.includes('Art, galleries, and museums'));}
 }finally{globalThis.fetch=original;}
});
test('the ordinary database backup retains the shared travel profile',async()=>{
 const destination=path.join(directory,'snapshot');execFileSync(process.execPath,['--import','tsx','scripts/backup.ts',destination],{cwd:process.cwd(),env:process.env,stdio:'pipe'});
 const copy=new Database(path.join(destination,'wanderlust.sqlite'),{readonly:true});
 try{const value=copy.prepare("SELECT value FROM app_settings WHERE key=?").get(`travel-style:trip:${trip}`) as {value:string};assert.deepEqual(JSON.parse(value.value),sharedTravelStyle(lance.id,trip));}finally{copy.close();}
});
test('reset clears the shared survey, reopens it for both people, and rejects old edits',()=>{
 const before=sharedTravelStyle(lance.id,trip),people=[lance,tina].map(person=>({person,prefs:preferences(person.id)}));
 const tables=['trips','ideas','reactions','comments','trip_days','day_items','media','ai_jobs','activity','user'];
 const content=()=>tables.map(table=>db().prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());
 const savedContent=content();
 const cleared=resetTravelStyle(before.version,{userId:lance.id,tripId:trip});
 assert.deepEqual(cleared,{...emptyTravelStyle(),version:before.version+1});
 for(const {person,prefs} of people){
  assert.deepEqual(appState(person,trip).travelStyle,cleared);
  assert.deepEqual(preferences(person.id),{...prefs,guide:{...prefs.guide,travelStyleAsked:false}});
 }
 assert.deepEqual(content(),savedContent);
 assert.equal(travelContext(cleared,'research'),undefined);
 assert.throws(()=>call(lance,'saveTravelStyle',{version:before.version,...styleValues(before),trip_id:trip}),/preferences changed/);
 assert.throws(()=>resetTravelStyle(before.version,{userId:lance.id,tripId:trip}),/preferences changed/);
 // Finishing a fresh survey with every question left open is still completion.
 const completed=save(lance);
 assert.ok(completed.updatedAt);assert.equal(completed.version,cleared.version+1);assert.equal(preferences(lance.id).guide.travelStyleAsked,true);
 assert.throws(()=>call(tina,'saveTravelStyle',{version:before.version,...styleValues(before),trip_id:trip}),/preferences changed/);
});
test('reset refuses during backup and the operator command requires explicit confirmation',()=>{
 const before=sharedTravelStyle(lance.id,trip);
 db().prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();
 try{assert.throws(()=>resetTravelStyle(before.version,{userId:lance.id,tripId:trip}),/backup/);}finally{db().prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();}
 assert.throws(()=>execFileSync(process.execPath,['--import','tsx','scripts/reset-travel-style.ts'],{cwd:process.cwd(),env:process.env,stdio:'pipe'}),/Usage/);
 assert.deepEqual(sharedTravelStyle(lance.id,trip),before);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
