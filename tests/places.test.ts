import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {db,closeDb} from '../src/lib/db';
import {restaurantName,mapSearchQuery} from '../src/lib/place-types';
import {appState,mutate} from '../src/lib/store';
import {decodePolyline,normalizePlace,searchPlaces,dayRoute,useMapsAllowance,linkedPlace} from '../src/lib/places';
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-places-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-place-tests-not-live';
process.env.GEMINI_API_KEY='test-only-never-sent';
process.env.GOOGLE_MAPS_SERVER_KEY='test-only-never-sent';
await import('../scripts/migrate');
const person={id:'restaurant-test-user',name:'Test'};
db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(person.id,person.name,'restaurant-test@example.invalid',Date.now(),Date.now());
const act=(action:string,data:unknown)=>mutate(person,{action,data});
const trip=String(act('createTrip',{title:'Restaurant test'}).tripId);
const idea=String(act('createIdea',{trip_id:trip,title:'A restaurant',category:'food'}).ideaId);
const day=String(act('addDay',{trip_id:trip,title:'Porto',date:null}).dayId);
const placeId='ChIJ3Y6dteNkJA0R0h7Eo919-Go';
test('restaurant requests preserve day context and reject foreign days',()=>{
 const result=act('createJob',{trip_id:trip,kind:'research',brief:'A relaxed lunch',dining:{area:'Porto',day_id:day,near:{lat:41.1,lng:-8.6}}});
 const job=appState(person,trip).jobs.find(j=>j.id===result.jobId)!;
 assert.equal(job.dining?.area,'Porto');assert.equal(job.dining?.day_id,day);assert.equal('context' in job,false);
 assert.throws(()=>act('createJob',{trip_id:trip,kind:'research',brief:'Lunch',dining:{area:'Porto',day_id:'another-trip'}}),/this trip/);
 assert.throws(()=>act('createJob',{trip_id:trip,kind:'day',brief:'Lunch',dining:{area:'Porto'}}),/restaurant request/);
 assert.throws(()=>act('createJob',{trip_id:trip,kind:'research',brief:'Lunch',dining:{area:'Porto',near:{lat:100,lng:0}}}));
});
test('linking a place preserves notes and reactions, stores only its ID, and rejects stale changes',()=>{
 const before=appState(person,trip).ideas.find(i=>i.id===idea)!;
 act('reaction',{idea_id:idea,response:'love',must_do:false});
 act('linkPlace',{id:idea,revision:before.revision,place_id:placeId});
 const saved=appState(person,trip).ideas.find(i=>i.id===idea)!;
 assert.deepEqual(saved.details,{_placeId:placeId});assert.equal(saved.reactions[0].response,'love');assert.equal(saved.title,before.title);
 assert.throws(()=>act('linkPlace',{id:idea,revision:before.revision,place_id:null}),/changed/);
 assert.equal(linkedPlace(trip,idea),placeId);assert.throws(()=>linkedPlace(trip,'foreign-idea'),/this trip/);
});
test('live place facts retain attribution without inventing missing facts or currencies',()=>{
 const p=normalizePlace({id:placeId,displayName:{text:'Example'},rating:4.6,userRatingCount:1300,priceLevel:'PRICE_LEVEL_MODERATE',photos:[{name:'places/id/photos/photo',authorAttributions:[{displayName:'Photographer',uri:'https://example.com/person'}]}],reviews:[{text:{text:'A review'},authorAttribution:{displayName:'Reviewer'},googleMapsUri:'https://maps.google.com/review'}]});
 assert.equal(p.price,'Moderate');assert.equal(p.rating,4.6);assert.equal(p.reviewCount,1300);assert.equal(p.openNow,undefined);assert.equal(p.photo?.authors[0].name,'Photographer');assert.equal(p.reviews?.[0].author,'Reviewer');
 const empty=normalizePlace({id:placeId,displayName:{text:'Unknown'}});assert.equal(empty.rating,undefined);assert.equal(empty.reviewCount,undefined);assert.equal(empty.price,undefined);
});
test('place requests keep the credential in a header and sanitize upstream errors',async()=>{
 const original=global.fetch;
 try{
  global.fetch=async(input,init)=>{assert.equal(String(input).includes('test-only'),false);assert.equal((init?.headers as Record<string,string>)['X-Goog-Api-Key'],'test-only-never-sent');return Response.json({error:{message:'secret upstream error'}},{status:403});};
  await assert.rejects(()=>searchPlaces('Porto'),e=>e instanceof Error&&!e.message.includes('secret')&&e.message.includes('Google Maps'));
 }finally{global.fetch=original;}
});
test('routing requires every saved stop to have a confirmed place, and follows saved order',async()=>{
 const second=String(act('createIdea',{trip_id:trip,title:'Walk',category:'activity'}).ideaId);
 act('schedule',{idea_id:idea,day_id:day,timing:'12:30'});act('schedule',{idea_id:second,day_id:day});
 await assert.rejects(()=>dayRoute(trip,day,'WALK'),/Locate each stop/);
 act('linkPlace',{id:second,revision:1,place_id:'ChIJsecondplace12345'});
 const original=global.fetch;
 try{
  global.fetch=async(_,init)=>{const p=JSON.parse(String(init?.body));assert.equal(p.origin.placeId,placeId);assert.equal(p.destination.placeId,'ChIJsecondplace12345');assert.equal(p.travelMode,'WALK');return Response.json({routes:[{polyline:{encodedPolyline:'_p~iF~ps|U_ulLnnqC_mqNvxq`@'},legs:[{duration:'721s',distanceMeters:1100}]}]});};
  const r=await dayRoute(trip,day,'WALK');assert.equal(r.legs[0].minutes,13);assert.equal(r.legs[0].from,idea);assert.equal(r.legs[0].to,second);assert.equal(r.path.length,3);
 }finally{global.fetch=original;}
});
test('a passed stop is excluded from routing even though its saved plan record remains',async()=>{
 const t=String(act('createTrip',{title:'Passed route'}).tripId),d=String(act('addDay',{trip_id:t,title:'A day'}).dayId);
 const a=String(act('createIdea',{trip_id:t,title:'Active',category:'activity'}).ideaId),b=String(act('createIdea',{trip_id:t,title:'Passed',category:'activity'}).ideaId);
 act('schedule',{idea_id:a,day_id:d});act('schedule',{idea_id:b,day_id:d});act('reaction',{idea_id:b,response:'pass',must_do:false});
 assert.deepEqual(await dayRoute(t,d,'WALK'),{path:[],legs:[]});
 assert.ok(db().prepare('SELECT id FROM day_items WHERE idea_id=?').get(b));
});
test('API allowances survive process-independent reads and stop at the cap',()=>{
 const key=`maps-usage:${new Date().toISOString().slice(0,7)}:search`;
 db().prepare('INSERT OR REPLACE INTO app_settings(key,value) VALUES(?,?)').run(key,'199');
 useMapsAllowance('search');assert.throws(()=>useMapsAllowance('search'),/allowance/);
});
test('route decoder rejects incomplete data',()=>{assert.throws(()=>decodePolyline('_p~iF'));});
test('restaurant matching tolerates a generic prefix but keeps different names distinct',()=>{
 assert.equal(restaurantName('Restaurante Abadia do Porto'),restaurantName('Abadia do Porto'));
 assert.equal(restaurantName('ADEGA SÃO NICOLAU'),restaurantName('Adega Sao Nicolau'));
 assert.notEqual(restaurantName('Taberna do Porto'),restaurantName('Tasca do Porto'));
});
test('changing an idea address removes its old map match without losing other details',()=>{
 const created=String(act('createIdea',{trip_id:trip,title:'Lunch',category:'food',location:'Porto',details:{cuisine:'Portuguese'}}).ideaId);
 act('linkPlace',{id:created,revision:1,place_id:placeId});
 const saved=appState(person,trip).ideas.find(i=>i.id===created)!;
 act('editIdea',{...saved,booked:Boolean(saved.booked),location:'Aveiro'});
 const edited=appState(person,trip).ideas.find(i=>i.id===created)!;
 assert.equal(edited.details._placeId,undefined);assert.equal(edited.details.cuisine,'Portuguese');
});
test('the combined allowance rejects a call before its estimated monthly ceiling is exceeded',()=>{
 const key=`maps-budget:${new Date().toISOString().slice(0,7)}`;
 db().prepare('INSERT OR REPLACE INTO app_settings(key,value) VALUES(?,?)').run(key,'999');
 assert.throws(()=>useMapsAllowance('details'),/allowance/);
 assert.equal((db().prepare('SELECT value FROM app_settings WHERE key=?').get(key) as {value:string}).value,'999');
 useMapsAllowance('map');assert.throws(()=>useMapsAllowance('map'),/allowance/);
});
test('map and photo endpoints require a session and reject foreign origins',async()=>{
 const {POST}=await import('../src/app/api/places/route');
 const {GET}=await import('../src/app/api/places/photo/route');
 const foreign=await POST(new Request('http://localhost:3226/api/places',{method:'POST',headers:{origin:'https://elsewhere.invalid'}}));
 assert.equal(foreign.status,403);
 const anonymous=await POST(new Request('http://localhost:3226/api/places',{method:'POST',headers:{origin:'http://localhost:3226'}}));
 assert.equal(anonymous.status,401);
 assert.equal((await GET(new Request('http://localhost:3226/api/places/photo'))).status,401);
});
test('broad outings search their area and exact venues keep their name',()=>{
 assert.equal(mapSearchQuery({title:'Aveiro · canals and ovos moles',location:'Aveiro',category:'activity'}),'Aveiro');
 assert.equal(mapSearchQuery({title:'A cliff walk',location:'',category:'hike'}),'A cliff walk');
 assert.equal(mapSearchQuery({title:'Abadia',location:'Porto',category:'food'}),'Abadia Porto');
 assert.equal(normalizePlace({id:placeId,types:['locality','political']}).isArea,true);
 assert.equal(normalizePlace({id:placeId,types:['restaurant']}).isArea,false);
});
test('area pins are saved without provider facts and cannot be used as precise route stops',async()=>{
 const t=String(act('createTrip',{title:'Area pin test'}).tripId),d=String(act('addDay',{trip_id:t,title:'Around Aveiro'}).dayId);
 const a=String(act('createIdea',{trip_id:t,title:'Aveiro',category:'activity'}).ideaId),b=String(act('createIdea',{trip_id:t,title:'Lunch',category:'food'}).ideaId);
 act('linkPlace',{id:a,revision:1,place_id:placeId,pin_kind:'area'});act('linkPlace',{id:b,revision:1,place_id:'ChIJsecondplace12345'});
 act('schedule',{idea_id:a,day_id:d});act('schedule',{idea_id:b,day_id:d});
 assert.deepEqual(appState(person,t).ideas.find(i=>i.id===a)?.details,{_placeId:placeId,_pinKind:'area'});
 await assert.rejects(()=>dayRoute(t,d,'WALK'),/exact starting point/);
 act('linkPlace',{id:a,revision:2,place_id:'ChIJexactplace12345',pin_kind:'place'});
 assert.equal(appState(person,t).ideas.find(i=>i.id===a)?.details._pinKind,undefined);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
