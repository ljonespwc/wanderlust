import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {db,closeDb,now} from '../src/lib/db';
import {mutate,appState} from '../src/lib/store';
import {runResearch,type Work} from '../src/lib/ai';
import {emptyTravelStyle,travelContext} from '../src/lib/travel-style';
import {hasRestaurantTips,restaurantTipsOnly,restaurantTipsBrief,isGoogleRestaurantFact} from '../src/lib/restaurant-tips';
import {ideaDetailResearch} from '../src/lib/journeys';
import type {Details,Candidate,Job} from '../src/lib/types';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-restaurant-tips-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-restaurant-tips-test-secret';
process.env.GEMINI_API_KEY='isolated-test-only';
await import('../scripts/migrate');
const user={id:'tips-tester',name:'Tester'};
db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(user.id,user.name,'tips@test.invalid',Date.now(),Date.now());
const call=(action:string,data:unknown)=>mutate(user,{action,data});
const tripId=String(call('createTrip',{title:'Restaurant tips test'}).tripId);
const ideaId=String(call('createIdea',{trip_id:tripId,title:'The little cafe',category:'food',location:'Porto',note:'My own note',details:{openingHours:'Saved old hours',phone:'Saved phone',access:'My saved access note',_placeId:'test-place'}}).ideaId);
function current(){return appState(user,tripId).ideas.find(i=>i.id===ideaId)!;}
function proposal(details:Details){
 const target=current(),id=randomUUID();
 const jobId=String(call('createJob',{trip_id:tripId,kind:'extract',brief:restaurantTipsBrief,selected_ids:[ideaId]}).jobId);
 db().prepare("UPDATE ai_jobs SET status='ready',updated_at=? WHERE id=?").run(now(),jobId);
 db().prepare('INSERT INTO ai_candidates(id,job_id,trip_id,title,category,url,location,reason,details,sources,gaps,target_idea_id,target_revision,evidence_date,position) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,jobId,tripId,target.title,'food','','Porto','Useful before you go.',JSON.stringify(details),'[]','Dietary cross-contact is not confirmed.',ideaId,target.revision,now(),0);
 return {id,target_revision:target.revision};
}

test('restaurant extraction uses food preferences and requirements without hotel preferences',()=>{
 const style={...emptyTravelStyle(),updatedAt:now(),choices:{atmosphere:'left' as const,hotelStyle:'right' as const},mealBudget:60,hotelBudget:400,dietary:'Vegetarian',access:'Step-free entrance'};
 const context=travelContext(style,'extract',false,'food')!;
 assert.equal(context.requirements.food,'Vegetarian');assert.equal(context.requirements.access,'Step-free entrance');
 assert.equal(context.budgets.mealPerPersonIncludingDrinks,60);assert.ok(!('hotelPerRoomPerNight' in context.budgets));
 assert.ok(context.priorities.some(p=>p.preference==='Restaurant atmosphere'));assert.ok(!context.priorities.some(p=>p.preference==='Hotel style'));
 assert.ok(travelContext(style,'extract',false,'hike'));assert.equal(travelContext(emptyTravelStyle(),'extract',false,'food'),undefined);
});

test('both Gemini stages get dining context; basic facts and unsourced tips cannot become saved tips',async()=>{
 const original=globalThis.fetch,calls:string[]=[];
 let fields={menuTips:'The published menu includes a vegetable plate.',openingHours:'10–6',address:'A street',phone:'123',rating:'5',_restaurantTipsVersion:'forged'};
 let sourced=true;
 globalThis.fetch=async(input,init)=>{
  const request=new Request(input,init),body=await request.text();calls.push(body);const parsed=JSON.parse(body);
  const structured=parsed.generationConfig?.responseMimeType==='application/json';
  const text=structured?JSON.stringify({summary:'Fixture result',candidates:[{title:'Changed name',category:'food',location:'Wrong town',reason:'Menu information.',sourceIndices:[0],details:Object.entries(fields).map(([key,value])=>({key,value})),gaps:'',existingIdeaId:null}]}):'Source-backed menu research fixture';
  return new Response(JSON.stringify({candidates:[{content:{role:'model',parts:[{text}]},finishReason:'STOP',...(!structured&&sourced?{groundingMetadata:{groundingChunks:[{web:{title:'Official menu fixture',uri:'https://restaurant-test.invalid/menu'}}]}}:{})}]}),{headers:{'content-type':'application/json'}});
 };
 try{
  const context=appState(user,tripId);context.travelStyle={...emptyTravelStyle(),updatedAt:now(),choices:{atmosphere:'left'},mealBudget:60,dietary:'Vegetarian',access:'Step-free entrance'};
  const work:Work={id:'mock',trip_id:tripId,user_id:user.id,kind:'extract',brief:restaurantTipsBrief,selected_ids:JSON.stringify([ideaId]),context:JSON.stringify(context),attempt:0};
  const result=await runResearch(work,new AbortController().signal);
  assert.equal(calls.length,2);
  for(const body of calls){assert.match(body,/Vegetarian/);assert.match(body,/Step-free entrance/);assert.match(body,/mealPerPersonIncludingDrinks/);assert.match(body,/beyond the Google panel/);assert.doesNotMatch(body,/Look for address, what visitors can do/);assert.doesNotMatch(body,/Use address,visitType,openingHours/);}
  assert.equal(result.candidates.length,1);assert.equal(result.candidates[0].title,current().title);assert.equal(result.candidates[0].location,'Porto');
  assert.deepEqual(result.candidates[0].details,{menuTips:fields.menuTips,_restaurantTipsVersion:'1'});
  assert.equal(current().enriched,0);
  fields={...fields,menuTips:''};assert.equal((await runResearch(work,new AbortController().signal)).candidates.length,0);
  fields={...fields,menuTips:'A purported tip'};sourced=false;assert.equal((await runResearch(work,new AbortController().signal)).candidates.length,0);
 }finally{globalThis.fetch=original;}
});

test('older saved or pending restaurant details do not hide the new tips action',()=>{
 const idea={...current(),enriched:1};
 assert.equal(ideaDetailResearch(idea,{jobs:[],candidates:[]}).status,'fill');
 const job={id:'old',kind:'extract',selected_ids:[ideaId],status:'ready',created_at:now()} as Job;
 const candidate:Candidate={id:'legacy',job_id:'old',trip_id:tripId,title:idea.title,category:'food',url:'',location:'Porto',reason:'',sources:[],gaps:'',evidence_date:now(),position:0,idea_id:null,target_idea_id:ideaId,status:'pending',details:{openingHours:'10–6'}};
 assert.equal(ideaDetailResearch(idea,{jobs:[job],candidates:[candidate]}).status,'fill');
 assert.equal(hasRestaurantTips(candidate.details),false);
 assert.equal(hasRestaurantTips({_restaurantTipsVersion:'1',menuTips:''}),false);
});

test('explicit Save tips updates the same idea, preserves other facts and plan, and marks only useful tips complete',()=>{
 const dayId=String(call('addDay',{trip_id:tripId,title:'Lunch day'}).dayId);
 call('schedule',{idea_id:ideaId,day_id:dayId,timing:'Lunch'});call('reaction',{idea_id:ideaId,response:'love',must_do:true});
 const before=current(),plan=appState(user,tripId).dayItems;
 const p=proposal({_restaurantTipsVersion:'1',menuTips:'Vegetable plate on the menu.',paymentTips:'Cards accepted.'});
 assert.deepEqual(current(),before);
 call('acceptCandidate',{...p,title:before.title,details:{menuTips:'Vegetable plate on the menu.',paymentTips:'Cards accepted.',openingHours:'Must not overwrite',phone:'Must not overwrite'}});
 const saved=current();assert.equal(saved.id,before.id);assert.equal(saved.note,'My own note');assert.equal(saved.location,'Porto');assert.equal(saved.origin,before.origin);assert.equal(saved.contributor_id,before.contributor_id);
 assert.equal(saved.details.openingHours,'Saved old hours');assert.equal(saved.details.phone,'Saved phone');assert.equal(saved.details.access,'My saved access note');assert.equal(saved.details._placeId,'test-place');
 assert.equal(saved.details._restaurantTipsVersion,'1');assert.ok(saved.details._restaurantTipsCheckedAt);assert.equal(saved.details._restaurantTipsNotes,'Dietary cross-contact is not confirmed.');
 assert.equal(ideaDetailResearch(saved,appState(user,tripId)).status,'saved');assert.deepEqual(appState(user,tripId).dayItems,plan);assert.deepEqual(saved.reactions,before.reactions);
 assert.equal(appState(user,tripId).ideas.length,1);
});

test('refresh replaces the prior tip set, preserves other notes, and rejects stale or empty saves',()=>{
 const p=proposal({_restaurantTipsVersion:'1',reservationTips:'Book on the restaurant website.'});
 call('acceptCandidate',{...p,details:{reservationTips:'Book on the restaurant website.'}});
 const saved=current();assert.equal(saved.details.menuTips,undefined);assert.equal(saved.details.paymentTips,undefined);assert.equal(saved.details.access,'My saved access note');
 const stale=proposal({_restaurantTipsVersion:'1',menuTips:'A new tip.'});
 call('editIdea',{...saved,booked:Boolean(saved.booked),note:'My revised note'});
 assert.throws(()=>call('acceptCandidate',stale),/changed since/);
 const empty=proposal({_restaurantTipsVersion:'1',menuTips:'A new tip.'});assert.throws(()=>call('acceptCandidate',{...empty,details:{}}),/no tips to save/);
 assert.equal(current().note,'My revised note');
});

test('Google basics are hidden only by explicit keys; booking and custom notes remain available',()=>{
 for(const key of ['openingHours','Opening hours','phone_number','reviewCount','address','openNow'])assert.equal(isGoogleRestaurantFact(key),true);
 for(const key of ['booking','access','holidayClosure','paymentTips','amount_minor','partySize','My notes'])assert.equal(isGoogleRestaurantFact(key),false);
 assert.deepEqual(restaurantTipsOnly({menuTips:'Menu fact',openingHours:'10–6',constructor:'bad',visitTips:'',dietaryTips:null}),{menuTips:'Menu fact'});
});

after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
