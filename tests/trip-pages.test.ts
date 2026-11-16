import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {hashPassword} from 'better-auth/crypto';
import {db,closeDb} from '../src/lib/db';
import {auth} from '../src/lib/auth';
import {insertAccount} from '../src/lib/accounts';
import {mutate} from '../src/lib/store';
import {saveImage} from '../src/lib/media';
import {tripPageSource,tripPageSettings,changeTripPage,publicTripPage,publicTripPhoto} from '../src/lib/trip-pages';
import {emptyTripPageOptions} from '../src/lib/trip-page-view';
import {GET as settings,POST as save} from '../src/app/api/trip-page/route';
import {GET as photo} from '../src/app/api/trip-page/[token]/media/[id]/route';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-trip-pages-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-trip-pages-at-least-thirty-two-characters';
process.env.BETTER_AUTH_URL='http://localhost:3426';process.env.WANDERLUST_ORIGINS='http://localhost:3426';
await import('../scripts/migrate');
const password='Trip-page-tests-only!',hash=await hashPassword(password);
const owner=insertAccount('Owner','page-owner@example.invalid',hash),member=insertAccount('Member','page-member@example.invalid',hash),outsider=insertAccount('Other','page-other@example.invalid',hash);
const act=(action:string,data:unknown)=>mutate(owner,{action,data});
const request=(url:string,cookie='',body?:unknown,origin='http://localhost:3426')=>new Request('http://localhost:3426'+url,{method:body?'POST':'GET',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
async function login(email:string){const r=await auth().handler(request('/api/auth/sign-in/email','',{email,password}));assert.equal(r.status,200);return r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');}
const ownerCookie=await login('page-owner@example.invalid'),memberCookie=await login('page-member@example.invalid'),otherCookie=await login('page-other@example.invalid');
// Most fixtures explicitly hide logistics; the new-share defaults are checked separately.
const options=()=>({...emptyTripPageOptions(),includeFlights:false});
const token=(url:string)=>new URL(url).pathname.split('/').pop()!;
function fixture(){
 const trip=String(act('createTrip',{title:'A trip worth sharing',destination:'Portugal',description:'SECRET-trip-description',start_date:'2027-04-02',end_date:'2027-04-25'}).tripId);
 db().prepare("INSERT INTO trip_members VALUES (?,?,'editor')").run(trip,member.id);
 const day=String(act('addDay',{trip_id:trip,title:'Porto',date:'2027-04-02'}).dayId),second=String(act('addDay',{trip_id:trip,title:'Douro',date:'2027-04-03'}).dayId);
 const idea=(title:string,category='activity',details:Record<string,string>={},scheduled=true)=>{const id=String(act('createIdea',{trip_id:trip,title,category,note:'SECRET-note',location:category==='stay'?'SECRET-hotel-address':'Porto',url:'https://example.com/SECRET-booking',booked:category==='stay',details:{...details,bookingReference:'SECRET-reference',photoCredit:'A photographer'}}).ideaId);if(scheduled)act('schedule',{idea_id:id,day_id:day,timing:'SECRET-timing-note'});return id;};
 const walk=idea('Riverside walk'),food=idea('A good lunch','food'),stay=idea('Small hotel','stay',{checkInDate:'2027-04-02',checkOutDate:'2027-04-05'},false),flight=idea('The flight','flight',{origin:'YVR',destination:'OPO',flightNumber:'WS 100',departure:'2027-04-02T09:00',arrival:'2027-04-03T10:00'});
 act('comment',{idea_id:walk,body:'SECRET-comment'});
 return {trip,day,second,walk,food,stay,flight,idea};
}
test('new shares start with dates and flights on, photos and stays off, and an editable sharing name',async ()=>{
 const f=fixture(),initial=(await tripPageSettings(owner,f.trip));
 assert.equal(initial.options.mode,'plan');assert.equal(initial.options.showDates,true);assert.equal(initial.options.includeFlights,true);
 assert.equal(initial.options.showPhotos,false);assert.equal(initial.options.includeStays,false);assert.equal(initial.options.sharedBy,owner.name);
 let s=(await changeTripPage(owner,f.trip,0,'save',{...initial.options,sharedBy:'  Alex & Sam  '}));const t=token(s.url);
 assert.equal((await publicTripPage(t)).sharedBy,'Alex & Sam');assert.ok((await publicTripPage(t)).days[0].ideas.some(i=>i.id===f.flight));
 s=(await changeTripPage(owner,f.trip,s.version,'save',{...s.options,sharedBy:'',includeFlights:false,showDates:false}));
 assert.equal(token(s.url),t);assert.equal((await publicTripPage(t)).sharedBy,'');
 const old={...s.options} as Record<string,unknown>;delete old.sharedBy;
 db().prepare('UPDATE trip_pages SET options=? WHERE trip_id=?').run(JSON.stringify(old),f.trip);
 const restored=(await tripPageSettings(owner,f.trip));assert.equal(restored.options.includeFlights,false);assert.equal(restored.options.showDates,false);assert.equal(restored.options.sharedBy,'');assert.equal((await publicTripPage(t)).sharedBy,'');
 await assert.rejects(async ()=>(await changeTripPage(owner,f.trip,s.version,'save',{...s.options,sharedBy:'x'.repeat(121)})),/Check/);
});
test('only owners can read or change sharing; anonymous and unrelated accounts cannot get a link',async()=>{
 const f=fixture();assert.equal((await tripPageSettings(owner,f.trip)).enabled,false);
 await assert.rejects(async ()=>(await tripPageSettings(member,f.trip)),/owner/);await assert.rejects(async ()=>(await tripPageSettings(outsider,f.trip)),/not found/);
 assert.equal((await settings(request(`/api/trip-page?trip=${f.trip}`))).status,401);
 assert.equal((await settings(request(`/api/trip-page?trip=${f.trip}`,otherCookie))).status,404);
 assert.equal((await save(request('/api/trip-page',memberCookie,{tripId:f.trip,version:0,action:'save',options:options()}))).status,403);
 assert.equal((await save(request('/api/trip-page',ownerCookie,{tripId:f.trip,version:0,action:'save',options:options()},'https://unrelated.invalid'))).status,403);
 const r=await save(request('/api/trip-page',ownerCookie,{tripId:f.trip,version:0,action:'save',options:options()}));assert.equal(r.status,200);assert.match(r.headers.get('cache-control')!,/no-store/);
});
test('public projection contains no private descriptions, notes, contacts, booking data, people or arbitrary details',async ()=>{
 const f=fixture(),s=(await changeTripPage(owner,f.trip,0,'save',options()));
 const output=JSON.stringify((await publicTripPage(token(s.url))));assert.equal(output.includes('SECRET'),false);
 for(const hidden of [f.stay,f.flight,owner.id,member.id,f.trip,'photoCredit','contributor_id','reactions'])assert.equal(output.includes(hidden),false,hidden);
 assert.deepEqual((await publicTripPage(token(s.url))).days[0].ideas.map(i=>i.id),[f.walk,f.food]);
 // Even the owner's preview input has the same restricted field set.
 assert.equal(JSON.stringify((await tripPageSource(f.trip))).includes('SECRET'),false);
});
test('sharing preview receives the public signup state on load and save without exposing email configuration',async()=>{
 const values={WANDERLUST_EMAIL_ENABLED:'true',WANDERLUST_PUBLIC_SIGNUP:'true',CLOUDFLARE_ACCOUNT_ID:'preview-test-account',CLOUDFLARE_EMAIL_TOKEN:'preview-test-secret',WANDERLUST_EMAIL_FROM:'preview@example.invalid'};
 const previous=Object.fromEntries(Object.keys(values).map(key=>[key,process.env[key]]));
 try{
  Object.assign(process.env,values);
  const f=fixture(),loaded=await settings(request(`/api/trip-page?trip=${f.trip}`,ownerCookie));
  assert.equal(loaded.status,200);const initial=await loaded.json();assert.equal(initial.signupEnabled,true);
  assert.equal(JSON.stringify(initial).includes('preview-test-secret'),false);
  const saved=await save(request('/api/trip-page',ownerCookie,{tripId:f.trip,version:initial.version,action:'save',options:options()}));
  assert.equal(saved.status,200);assert.equal((await saved.json()).signupEnabled,true);
  process.env.WANDERLUST_PUBLIC_SIGNUP='false';
  assert.equal((await (await settings(request(`/api/trip-page?trip=${f.trip}`,ownerCookie))).json()).signupEnabled,false);
  process.env.WANDERLUST_PUBLIC_SIGNUP='true';process.env.WANDERLUST_EMAIL_ENABLED='false';
  assert.equal((await (await settings(request(`/api/trip-page?trip=${f.trip}`,ownerCookie))).json()).signupEnabled,false);
 }finally{for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
});
test('the same link reflects edits, added plans and moves, while excluded days and activities stay hidden',async ()=>{
 const f=fixture(),s=(await changeTripPage(owner,f.trip,0,'save',{...options(),excludedIdeas:[f.food]}));const t=token(s.url);
 db().prepare('UPDATE ideas SET title=? WHERE id=?').run('A better walk',f.walk);assert.equal((await publicTripPage(t)).days[0].ideas[0].title,'A better walk');
 const extra=f.idea('A new stop');assert.ok((await publicTripPage(t)).days[0].ideas.some(i=>i.id===extra));
 act('schedule',{idea_id:f.walk,day_id:f.second});assert.equal((await publicTripPage(t)).days[1].ideas[0].id,f.walk);
 const updated=(await changeTripPage(owner,f.trip,s.version,'save',{...s.options,excludedDays:[f.day]}));assert.equal(updated.url,s.url);
 assert.deepEqual((await publicTripPage(t)).days.map(d=>d.number),[2]);
 act('schedule',{idea_id:f.walk,day_id:null});assert.deepEqual((await publicTripPage(t)).days[0].ideas,[]);
});
test('highlights include only explicit selections, follow moves and never add new ideas automatically',async ()=>{
 const f=fixture(),s=(await changeTripPage(owner,f.trip,0,'save',{...options(),mode:'highlights',selectedIdeas:[f.walk]}));const t=token(s.url);
 f.idea('Not selected');assert.deepEqual((await publicTripPage(t)).days[0].ideas.map(i=>i.id),[f.walk]);
 act('schedule',{idea_id:f.walk,day_id:f.second});assert.equal((await publicTripPage(t)).days[0].number,2);
 assert.equal((await publicTripPage(t)).days[0].ideas[0].id,f.walk);
});
test('highlight selections and full-plan exclusions remain independent when switching modes',async ()=>{
 const f=fixture(),s=(await changeTripPage(owner,f.trip,0,'save',{...options(),mode:'highlights',selectedIdeas:[f.walk,f.food],excludedIdeas:[f.walk],excludedDays:[f.day]}));
 assert.deepEqual((await publicTripPage(token(s.url))).days[0].ideas.map(i=>i.id),[f.walk,f.food]);
 const next=(await changeTripPage(owner,f.trip,s.version,'save',{...s.options,mode:'plan',excludedDays:[]}));
 assert.deepEqual((await publicTripPage(token(next.url))).days[0].ideas.map(i=>i.id),[f.food]);
});
test('trip dates and included flight timing are independent; opting out removes the entire flight',async ()=>{
 const f=fixture();let version=0;
 for(const showDates of [false,true])for(const includeFlights of [false,true]){
  const s=(await changeTripPage(owner,f.trip,version,'save',{...options(),showDates,includeStays:true,includeFlights}));version=s.version;
  const p=(await publicTripPage(token(s.url)));
  assert.equal(p.stays.length,1);assert.equal(p.stays[0].location,'');assert.equal(Boolean(p.stays[0].dates),showDates);
  assert.equal(Boolean(p.dates),showDates);assert.equal(p.days[0].date,showDates?'2027-04-02':null);
  const flight=p.days[0].ideas.find(i=>i.id===f.flight);assert.equal(Boolean(flight),includeFlights);
  if(includeFlights){assert.equal(flight!.flight?.departure,'2027-04-02T09:00');assert.equal(flight!.flight?.arrival,'2027-04-03T10:00');assert.equal(flight!.flight?.origin,'YVR');}
  if(!showDates&&!includeFlights)assert.equal(JSON.stringify(p).includes('2027-'),false);
  assert.equal(JSON.stringify(p).includes('SECRET'),false);
 }
});
test('passed ideas disappear immediately without losing their saved details',async ()=>{
 const f=fixture(),s=(await changeTripPage(owner,f.trip,0,'save',options()));act('reaction',{idea_id:f.walk,response:'pass',must_do:false});
 assert.deepEqual((await publicTripPage(token(s.url))).days[0].ideas.map(i=>i.id),[f.food]);
 assert.ok(db().prepare('SELECT id FROM ideas WHERE id=?').get(f.walk));
});
test('public photos need a current link and a currently selected image; private photos cannot be guessed',async()=>{
 const f=fixture(),other=fixture(),bytes=await sharp({create:{width:30,height:30,channels:3,background:'#3456ff'}}).png().toBuffer();
 const visible=await saveImage(bytes,f.trip,f.walk,'SECRET-alt','https://example.com/SECRET-path?token=SECRET-token');
 const hidden=await saveImage(bytes,f.trip,f.food,'SECRET-alt'),foreign=await saveImage(bytes,other.trip,other.walk,'SECRET-alt');
 const s=(await changeTripPage(owner,f.trip,0,'save',{...options(),showPhotos:true,excludedIdeas:[f.food]})),t=token(s.url);
 assert.equal(JSON.stringify((await publicTripPage(t))).includes('SECRET'),false);assert.equal((await publicTripPage(t)).days[0].ideas[0].photo?.source,'https://example.com');
 for(const id of [hidden,foreign])await assert.rejects(async ()=>(await publicTripPhoto(t,id)),/Photo not found/);
 const r=await photo(request(`/api/trip-page/${t}/media/${visible}`),{params:Promise.resolve({token:t,id:visible})});assert.equal(r.status,200);assert.match(r.headers.get('cache-control')!,/no-store/);assert.equal(r.headers.get('referrer-policy'),'no-referrer');
 (await changeTripPage(owner,f.trip,s.version,'save',{...s.options,excludedIdeas:[f.walk]}));await assert.rejects(async ()=>(await publicTripPhoto(t,visible)),/Photo not found/);
});
test('replacement, stop and restart invalidate old pages and photo capabilities',async()=>{
 const f=fixture(),bytes=await sharp({create:{width:30,height:30,channels:3,background:'#3456ff'}}).png().toBuffer(),image=await saveImage(bytes,f.trip,f.walk,'Walk');
 const first=(await changeTripPage(owner,f.trip,0,'save',{...options(),showPhotos:true})),second=(await changeTripPage(owner,f.trip,first.version,'replace'));assert.notEqual(first.url,second.url);
 await assert.rejects(async ()=>(await publicTripPage(token(first.url))),/unavailable/);await assert.rejects(async ()=>(await publicTripPhoto(token(first.url),image)),/unavailable/);
 const stopped=(await changeTripPage(owner,f.trip,second.version,'disable'));assert.equal(stopped.enabled,false);assert.equal(stopped.url,'');await assert.rejects(async ()=>(await publicTripPage(token(second.url))),/unavailable/);
 const restarted=(await changeTripPage(owner,f.trip,stopped.version,'save',stopped.options));assert.notEqual(restarted.url,second.url);assert.ok((await publicTripPhoto(token(restarted.url),image)));
});
test('stale saves cannot overwrite another owner and invalid settings do not publish',async ()=>{
 const f=fixture(),other=fixture();
 await assert.rejects(async ()=>(await changeTripPage(owner,f.trip,0,'save',{...options(),mode:'highlights',selectedIdeas:[other.walk]})),/at least one/);
 await assert.rejects(async ()=>(await changeTripPage(owner,f.trip,0,'save',{...options(),unexpected:'field'})),/Check/);
 const s=(await changeTripPage(owner,f.trip,0,'save',options()));await assert.rejects(async ()=>(await changeTripPage(owner,f.trip,0,'disable')),/another window/);assert.ok((await publicTripPage(token(s.url))));
 await assert.rejects(async ()=>(await changeTripPage(owner,f.trip,s.version,'save',{...options(),excludedIdeas:[f.walk,f.food],excludedDays:[f.day,f.second]})),/at least one/);
 assert.equal((await tripPageSettings(owner,f.trip)).version,s.version);
});
test('activity photos are optional and their public access stops when photos are turned off',async()=>{
 const f=fixture(),bytes=await sharp({create:{width:30,height:30,channels:3,background:'#3456ff'}}).png().toBuffer(),image=await saveImage(bytes,f.trip,f.walk,'Walk');
 let s=(await changeTripPage(owner,f.trip,0,'save',options()));assert.equal((await publicTripPage(token(s.url))).days[0].ideas[0].photo,null);await assert.rejects(async ()=>(await publicTripPhoto(token(s.url),image)),/Photo not found/);
 s=(await changeTripPage(owner,f.trip,s.version,'save',{...s.options,showPhotos:true}));assert.ok((await publicTripPhoto(token(s.url),image)));
 (await changeTripPage(owner,f.trip,s.version,'save',{...s.options,showPhotos:false}));await assert.rejects(async ()=>(await publicTripPhoto(token(s.url),image)),/Photo not found/);
});
test('public descriptions are explicit, scoped to selected ideas, and never copied from private notes',async ()=>{
 const f=fixture(),other=fixture(),s=(await changeTripPage(owner,f.trip,0,'save',{...options(),excludedIdeas:[f.food],captions:{[f.walk]:'An easy stroll before lunch.',[f.food]:'HIDDEN-CAPTION',[other.walk]:'FOREIGN-CAPTION'}}));
 const p=(await publicTripPage(token(s.url)));assert.equal(p.days[0].ideas[0].caption,'An easy stroll before lunch.');
 assert.equal(JSON.stringify(p).includes('CAPTION'),false);assert.equal(JSON.stringify(p).includes('SECRET'),false);assert.equal(s.options.captions[other.walk],undefined);
 await assert.rejects(async ()=>(await changeTripPage(owner,f.trip,s.version,'save',{...s.options,captions:{[f.walk]:'x'.repeat(301)}})),/Check/);
});
test('full plan keeps dated quiet days while highlights only includes selected stops',async ()=>{
 const f=fixture(),s=(await changeTripPage(owner,f.trip,0,'save',options()));assert.equal((await publicTripPage(token(s.url))).days[1].title,'Douro');assert.equal((await publicTripPage(token(s.url))).days[1].date,'2027-04-03');
 assert.deepEqual((await publicTripPage(token(s.url))).days[1].ideas,[]);
 const next=(await changeTripPage(owner,f.trip,s.version,'save',{...s.options,mode:'highlights',selectedIdeas:[f.walk]}));assert.equal((await publicTripPage(token(next.url))).days.length,1);
});
test('older saved choices and requests receive compact defaults without breaking their links',async ()=>{
 const f=fixture(),s=(await changeTripPage(owner,f.trip,0,'save',options())),old={...s.options} as Record<string,unknown>;delete old.showPhotos;delete old.captions;
 db().prepare('UPDATE trip_pages SET options=? WHERE trip_id=?').run(JSON.stringify(old),f.trip);
 assert.equal((await tripPageSettings(owner,f.trip)).options.showPhotos,false);assert.deepEqual((await tripPageSettings(owner,f.trip)).options.captions,{});
 assert.ok((await publicTripPage(token(s.url))));const next=(await changeTripPage(owner,f.trip,s.version,'save',old));assert.equal(next.url,s.url);
});
test('archived and unknown trips have no public page, including valid-shaped guessed tokens',async ()=>{
 const f=fixture(),s=(await changeTripPage(owner,f.trip,0,'save',options()));db().prepare('UPDATE trips SET archived=1 WHERE id=?').run(f.trip);
 for(const t of [token(s.url),'a'.repeat(43),'../private',''])await assert.rejects(async ()=>(await publicTripPage(t)),/unavailable/);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
