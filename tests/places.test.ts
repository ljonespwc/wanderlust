import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {db,closeDb} from '../src/lib/db';
import {restaurantName,matchRestaurant,mapSearchQuery} from '../src/lib/place-types';
import {appState,mutate} from '../src/lib/store';
import {decodePolyline,normalizePlace,searchPlaces,placeDetails,dayRoute,placeLocation,linkedPlace} from '../src/lib/places';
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
test('linking a place preserves notes and reactions, stores only its ID, and rejects stale changes',async()=>{
 const before=appState(person,trip).ideas.find(i=>i.id===idea)!;
 act('reaction',{idea_id:idea,response:'love',must_do:false});
 act('linkPlace',{id:idea,revision:before.revision,place_id:placeId});
 const saved=appState(person,trip).ideas.find(i=>i.id===idea)!;
 assert.deepEqual(saved.details,{_placeId:placeId});assert.equal(saved.reactions[0].response,'love');assert.equal(saved.title,before.title);
 assert.throws(()=>act('linkPlace',{id:idea,revision:before.revision,place_id:null}),/changed/);
 assert.equal(await linkedPlace(trip,idea),placeId);await assert.rejects(()=>linkedPlace(trip,'foreign-idea'),/this trip/);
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
test('map and restaurant matching request only identity fields and preserve matching context',async()=>{
 const original=global.fetch,requests:{fields:string[];body:Record<string,any>}[]=[];
 try{
  global.fetch=async(_,init)=>{
   requests.push({fields:(init?.headers as Record<string,string>)['X-Goog-FieldMask'].split(','),body:JSON.parse(String(init?.body))});
   return Response.json({places:[{id:placeId,displayName:{text:'Abadia do Porto'},formattedAddress:'Porto, Portugal',location:{latitude:41.1,longitude:-8.6},types:['restaurant'],googleMapsUri:'https://maps.google.com/example'}]});
  };
  const found=await searchPlaces(' Abadia do Porto ',{lat:41.1,lng:-8.6},true);
  await searchPlaces('Aveiro');
  for(const request of requests){
   assert.ok(request.fields.includes('places.displayName'));assert.ok(request.fields.includes('places.location'));assert.ok(request.fields.includes('places.types'));
   assert.equal(request.fields.some(f=>/rating|userRatingCount|priceLevel|OpeningHours|websiteUri|photos|reviews/.test(f)),false);
  }
  assert.equal(requests[0].body.textQuery,'Abadia do Porto');assert.equal(requests[0].body.includedType,'restaurant');assert.equal(requests[0].body.pageSize,3);
  assert.deepEqual(requests[0].body.locationBias,{circle:{center:{latitude:41.1,longitude:-8.6},radius:3000}});
  assert.equal(requests[1].body.includedType,undefined);assert.equal(requests[1].body.locationBias,undefined);
  assert.equal(restaurantName(found[0].name),restaurantName('Restaurante Abadia do Porto'));assert.deepEqual(found[0].location,{lat:41.1,lng:-8.6});
 }finally{global.fetch=original;}
});
test('overlapping detail reads share one provider request without retaining the result',async()=>{
 const original=global.fetch;let calls=0;
 try{
  global.fetch=async(_,init)=>{
   calls++;const fields=(init?.headers as Record<string,string>)['X-Goog-FieldMask'].split(',');
   for(const field of ['rating','userRatingCount','regularOpeningHours','priceLevel','photos'])assert.ok(fields.includes(field));
   assert.equal(fields.includes('reviews'),false);
   return Response.json({id:placeId,displayName:{text:'A restaurant'},rating:4.6,regularOpeningHours:{weekdayDescriptions:['Monday: 12–10']}});
  };
  const [first,second]=await Promise.all([placeDetails(placeId),placeDetails(placeId)]);
  assert.equal(calls,1);assert.equal(first.rating,4.6);assert.deepEqual(second.hours,['Monday: 12–10']);
  first.hours!.push('Changed by a caller');assert.deepEqual(second.hours,['Monday: 12–10']);
  await placeDetails(placeId);assert.equal(calls,2);
 }finally{global.fetch=original;}
});
test('reviews remain an explicit request and coalesce independently from ordinary details',async()=>{
 const original=global.fetch,masks:string[][]=[];
 try{
  global.fetch=async(_,init)=>{
   const fields=(init?.headers as Record<string,string>)['X-Goog-FieldMask'].split(',');masks.push(fields);
   return Response.json({id:placeId,...(fields.includes('reviews')?{reviews:[{text:{text:'Useful review'},authorAttribution:{displayName:'Visitor'}}]}:{})});
  };
  const [details,reviews,alsoReviews]=await Promise.all([placeDetails(placeId),placeDetails(placeId,true),placeDetails(placeId,true)]);
  assert.equal(masks.length,2);assert.equal(masks.filter(m=>m.includes('reviews')).length,1);
  assert.deepEqual(details.reviews,[]);assert.equal(reviews.reviews?.[0].text,'Useful review');assert.deepEqual(alsoReviews,reviews);
 }finally{global.fetch=original;}
});
test('failed concurrent detail requests are cleared and never retried automatically',async()=>{
 const original=global.fetch;let calls=0;
 try{
  global.fetch=async()=>{calls++;return Response.json({error:{message:'private provider failure'}},{status:429});};
  const results=await Promise.allSettled([placeDetails(placeId),placeDetails(placeId)]);
  assert.equal(calls,1);
  for(const result of results){assert.equal(result.status,'rejected');if(result.status==='rejected'){assert.equal(result.reason.status,429);assert.equal(result.reason.message.includes('private'),false);}}
  global.fetch=async()=>{calls++;return Response.json({id:placeId,rating:4.7});};
  assert.equal((await placeDetails(placeId)).rating,4.7);assert.equal(calls,2);
  await assert.rejects(()=>placeDetails('invalid'),/Choose a place/);assert.equal(calls,2);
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
test('day routes skip flights, including old pins, without changing the itinerary',async()=>{
 const t=String(act('createTrip',{title:'Mixed arrival day'}).tripId),d=String(act('addDay',{trip_id:t,title:'Arrival'}).dayId);
 const create=(title:string,category:string)=>String(act('createIdea',{trip_id:t,title,category}).ideaId);
 const first=create('Hotel','stay'),last=create('Dinner','food');
 act('linkPlace',{id:first,revision:1,place_id:placeId});act('linkPlace',{id:last,revision:1,place_id:'ChIJsecondplace12345'});
 act('schedule',{idea_id:first,day_id:d});
 // Flights must not consume the route-stop allowance or require a location.
 for(let n=0;n<13;n++){
  const flight=create(`Flight ${n}`,'flight');
  if(n===0)act('linkPlace',{id:flight,revision:1,place_id:'ChIJoldflightpin12345',pin_kind:'area'});
  act('schedule',{idea_id:flight,day_id:d});
 }
 act('schedule',{idea_id:last,day_id:d});
 const before=appState(person,t),original=global.fetch;let calls=0;
 try{
  global.fetch=async(_,init)=>{calls++;const p=JSON.parse(String(init?.body));assert.equal(p.origin.placeId,placeId);assert.equal(p.destination.placeId,'ChIJsecondplace12345');assert.deepEqual(p.intermediates,[]);assert.equal(p.travelMode,'DRIVE');return Response.json({routes:[{polyline:{encodedPolyline:'_p~iF~ps|U_ulLnnqC_mqNvxq`@'},legs:[{duration:'600s',distanceMeters:5000}]}]});};
  const route=await dayRoute(t,d,'DRIVE');assert.equal(calls,1);assert.deepEqual(route.legs,[{from:first,to:last,minutes:10,metres:5000}]);
  assert.deepEqual(appState(person,t).dayItems,before.dayItems);assert.deepEqual(appState(person,t).ideas,before.ideas);
 }finally{global.fetch=original;}
});
test('flight-only days and one place plus flights never request a route',async()=>{
 const t=String(act('createTrip',{title:'Flying home'}).tripId),d=String(act('addDay',{trip_id:t,title:'Flight day'}).dayId);
 const flight=String(act('createIdea',{trip_id:t,title:'Return flight',category:'flight'}).ideaId);
 act('schedule',{idea_id:flight,day_id:d});const original=global.fetch;let calls=0;
 try{
  global.fetch=async()=>{calls++;throw new Error('No provider call expected');};
  assert.deepEqual(await dayRoute(t,d,'WALK'),{path:[],legs:[]});
  const hotel=String(act('createIdea',{trip_id:t,title:'Hotel',category:'stay'}).ideaId);act('schedule',{idea_id:hotel,day_id:d});
  assert.deepEqual(await dayRoute(t,d,'DRIVE'),{path:[],legs:[]});assert.equal(calls,0);
 }finally{global.fetch=original;}
});
test('map reordering skips flights while Plan reordering still includes them',()=>{
 const t=String(act('createTrip',{title:'Map ordering'}).tripId),d=String(act('addDay',{trip_id:t,title:'Mixed day'}).dayId);
 const ids=['flight','food','flight','activity','flight'].map((category,index)=>{
  const id=String(act('createIdea',{trip_id:t,title:`Stop ${index}`,category}).ideaId);act('schedule',{idea_id:id,day_id:d,timing:`Time ${index}`});return id;
 });
 const order=()=>appState(person,t).dayItems.map(i=>i.idea_id),before=appState(person,t).dayItems;
 act('schedule',{idea_id:ids[3],day_id:d,direction:'up',map_only:true});assert.deepEqual(order(),[ids[0],ids[3],ids[2],ids[1],ids[4]]);
 for(const flight of [ids[0],ids[2],ids[4]])assert.deepEqual(appState(person,t).dayItems.find(i=>i.idea_id===flight),before.find(i=>i.idea_id===flight));
 act('schedule',{idea_id:ids[3],day_id:d,direction:'down',map_only:true});assert.deepEqual(order(),ids);
 act('schedule',{idea_id:ids[1],day_id:d,direction:'up',map_only:true});assert.deepEqual(order(),ids);
 act('schedule',{idea_id:ids[1],day_id:d,direction:'up'});assert.deepEqual(order(),[ids[1],ids[0],ids[2],ids[3],ids[4]]);
});
test('route decoder rejects incomplete data',()=>{assert.throws(()=>decodePolyline('_p~iF'));});
test('restaurant matching tolerates a generic prefix but keeps different names distinct',()=>{
 assert.equal(restaurantName('Restaurante Abadia do Porto'),restaurantName('Abadia do Porto'));
 assert.equal(restaurantName('ADEGA SÃO NICOLAU'),restaurantName('Adega Sao Nicolau'));
 assert.notEqual(restaurantName('Taberna do Porto'),restaurantName('Tasca do Porto'));
});
test('restaurant matching accepts a city-qualified name only at the same street address',()=>{
 const farm={name:'Farm',address:'6 La Plaza, Palm Springs, CA 92262, USA'};
 assert.equal(matchRestaurant({title:'FARM Palm Springs',location:'6 La Plaza, Palm Springs, CA 92262'},[farm]),farm);
 assert.equal(matchRestaurant({title:'Farm',location:'6 La Plaza, Palm Springs'},[{...farm,name:'FARM Palm Springs'}])?.name,'FARM Palm Springs');
 assert.equal(matchRestaurant({title:'Palm Springs Farm',location:'6 La Plaza, Palm Springs'},[farm]),farm);
 assert.equal(matchRestaurant({title:'FARM Restaurant',location:'6 La Plaza, Palm Springs'},[farm]),farm);
});
test('restaurant matching tolerates accents, conjunctions and common address abbreviations',()=>{
 const place={name:'Rooster and the Pig',address:'356 S Indian Canyon Dr, Palm Springs, CA 92262, USA'};
 assert.equal(matchRestaurant({title:'Rooster & the Pig Palm Springs',location:'356 South Indian Canyon Drive, Palm Springs, CA 92262'},[place]),place);
 const cafe={name:'Cafe Sao Nicolau',address:'Porto, Portugal'};
 assert.equal(matchRestaurant({title:'Restaurante Café São Nicolau',location:'Porto'},[cafe]),cafe);
});
test('restaurant matching keeps unrelated names distinct even at a shared address',()=>{
 const farm={name:'Farm',address:'6 La Plaza, Palm Springs, CA 92262, USA'};
 for(const title of ['Farmhouse','Farm and Table','Farm Kitchen','Palm Springs',''])assert.equal(matchRestaurant({title,location:'6 La Plaza, Palm Springs, CA 92262'},[farm]),undefined,title);
});
test('restaurant matching requires a street address for name variants',()=>{
 const farm={name:'Farm',address:'6 La Plaza, Palm Springs, CA 92262, USA'};
 for(const location of ['', 'Palm Springs', 'Palm Springs, CA 92262'])assert.equal(matchRestaurant({title:'FARM Palm Springs',location},[farm]),undefined,location);
 assert.equal(matchRestaurant({title:'Farm',location:'Palm Springs'},[farm]),farm);
});
test('restaurant matching rejects wrong addresses and chooses the confirmed branch',()=>{
 const correct={name:'Farm',address:'6 La Plaza, Palm Springs, CA 92262, USA'};
 const wrong={name:'Farm',address:'16 La Plaza, Palm Springs, CA 92262, USA'};
 const idea={title:'Farm',location:'6 La Plaza, Palm Springs, CA 92262'};
 assert.equal(matchRestaurant(idea,[wrong]),undefined);
 assert.equal(matchRestaurant(idea,[wrong,correct]),correct);
 assert.equal(matchRestaurant({...idea,title:'FARM Palm Springs'},[wrong]),undefined);
 assert.equal(matchRestaurant(idea,[{...correct,address:'6 La Plaza, Palm Desert, CA 92260, USA'}]),undefined);
});
test('restaurant matching refuses ambiguous results and empty listing names',()=>{
 const farm={name:'Farm',address:'6 La Plaza, Palm Springs, CA 92262, USA'};
 const idea={title:'FARM Palm Springs',location:'6 La Plaza, Palm Springs, CA 92262'};
 assert.equal(matchRestaurant(idea,[farm,{...farm,name:'Farm Palm Springs'}]),undefined);
 assert.equal(matchRestaurant({title:'Farm',location:'Palm Springs'},[farm,farm]),undefined);
 assert.equal(matchRestaurant(idea,[{...farm,name:''}]),undefined);
});
test('changing an idea address removes its old map match without losing other details',()=>{
 const created=String(act('createIdea',{trip_id:trip,title:'Lunch',category:'food',location:'Porto',details:{cuisine:'Portuguese'}}).ideaId);
 act('linkPlace',{id:created,revision:1,place_id:placeId});
 const saved=appState(person,trip).ideas.find(i=>i.id===created)!;
 act('editIdea',{...saved,booked:Boolean(saved.booked),location:'Aveiro'});
 const edited=appState(person,trip).ideas.find(i=>i.id===created)!;
 assert.equal(edited.details._placeId,undefined);assert.equal(edited.details.cuisine,'Portuguese');
});
test('historical dollar estimates and monthly counters do not block provider requests',async()=>{
 const month=new Date().toISOString().slice(0,7),budget=`maps-budget:${month}`,usage=`maps-usage:${month}:search`;
 db().prepare('INSERT OR REPLACE INTO app_settings(key,value) VALUES(?,?)').run(budget,'1000');
 db().prepare('INSERT OR REPLACE INTO app_settings(key,value) VALUES(?,?)').run(usage,'200');
 const original=global.fetch;let calls=0;
 try{
  global.fetch=async()=>{calls++;return Response.json({places:[]});};
  await searchPlaces('Porto');closeDb();await searchPlaces('Porto');assert.equal(calls,2);
  assert.equal(String((db().prepare('SELECT value FROM app_settings WHERE key=?').get(usage) as {value:string}).value),'202');
  assert.equal((db().prepare('SELECT value FROM app_settings WHERE key=?').get(budget) as {value:string}).value,'1000');
 }finally{global.fetch=original;}
});
test('real Google quota errors remain explicit and never retry automatically',async()=>{
 const original=global.fetch;let calls=0;
 try{
  global.fetch=async()=>{calls++;return Response.json({error:{message:'private provider details'}},{status:429});};
  await assert.rejects(()=>searchPlaces('Porto'),(e:any)=>e.status===429&&e.message.includes('Google’s request limit')&&!e.message.includes('private'));
  assert.equal(calls,1);
 }finally{global.fetch=original;}
});
test('map pins fetch only coordinates and share concurrent and repeat requests',async()=>{
 const original=global.fetch;let calls=0;
 try{
  global.fetch=async(_,init)=>{calls++;assert.equal((init?.headers as Record<string,string>)['X-Goog-FieldMask'],'id,location');return Response.json({location:{latitude:33.8,longitude:-116.5}});};
  const id='ChIJpinCache12345',results=await Promise.all([placeLocation(id),placeLocation(id),placeLocation(id)]);
  assert.deepEqual(results,[{lat:33.8,lng:-116.5},{lat:33.8,lng:-116.5},{lat:33.8,lng:-116.5}]);
  results[0]!.lat=0;assert.deepEqual(await placeLocation(id),{lat:33.8,lng:-116.5});assert.equal(calls,1);
 }finally{global.fetch=original;}
});
test('map coordinate cache expires after a day and remains bounded',async()=>{
 const original=global.fetch,now=Date.now;let calls=0;
 try{
  global.fetch=async()=>{calls++;return Response.json({location:{latitude:34,longitude:-116}});};
  const id='ChIJexpiry12345';await placeLocation(id);await placeLocation(id);assert.equal(calls,1);
  const start=now();Date.now=()=>start+24*60*60*1000+1;await placeLocation(id);assert.equal(calls,2);Date.now=now;
  for(let i=0;i<256;i++)await placeLocation(`ChIJbounded${i}`);
  const before=calls;await placeLocation(id);assert.equal(calls,before+1);
 }finally{global.fetch=original;Date.now=now;}
});
test('failed and invalid coordinates are not cached and can be retried',async()=>{
 const original=global.fetch;let calls=0;
 try{
  global.fetch=async()=>{calls++;if(calls===1)throw new Error('Network failed');return Response.json({location:{latitude:calls===2?100:34,longitude:-116}});};
  const id='ChIJretry12345';await assert.rejects(()=>placeLocation(id),/Network failed/);
  assert.equal(await placeLocation(id),undefined);assert.deepEqual(await placeLocation(id),{lat:34,lng:-116});assert.equal(calls,3);
 }finally{global.fetch=original;}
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
test('authenticated map config is free of estimates and pins remain trip-scoped',async()=>{
 const {auth}=await import('../src/lib/auth'),{hashPassword}=await import('better-auth/crypto');
 const {POST}=await import('../src/app/api/places/route');
 const password='Map-test-only-password!';
 db().prepare("INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,'credential',?,?,?,?)").run('map-test-account',person.id,person.id,await hashPassword(password),Date.now(),Date.now());
 process.env.GOOGLE_MAPS_BROWSER_KEY='test-browser-key';
 const origin='http://localhost:3226';
 const login=await auth().handler(new Request(origin+'/api/auth/sign-in/email',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email:'restaurant-test@example.invalid',password})}));assert.equal(login.status,200);
 const cookie=login.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
 const post=(data:unknown)=>POST(new Request(origin+'/api/places',{method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(data)}));
 const original=global.fetch;let calls=0;
 try{
  global.fetch=async()=>{calls++;return Response.json({location:{latitude:41.1,longitude:-8.6}});};
  const counters=()=>db().prepare("SELECT key,value FROM app_settings WHERE key LIKE 'maps-%' ORDER BY key").all();
  const before=counters();const config=await post({action:'config',trip_id:trip});assert.equal(config.status,200);assert.deepEqual(await config.json(),{key:'test-browser-key'});assert.deepEqual(counters(),before);assert.equal(calls,0);
  const pin=await post({action:'pin',trip_id:trip,entity_id:idea});assert.equal(pin.status,200);assert.deepEqual(await pin.json(),{location:{lat:41.1,lng:-8.6}});assert.equal(calls,1);
  const other=String(act('createTrip',{title:'Different trip'}).tripId);
  assert.equal((await post({action:'pin',trip_id:other,entity_id:idea})).status,404);assert.equal(calls,1);
  const located=await post({action:'locate',trip_id:trip,entity_id:idea});assert.equal(located.status,200);assert.equal((await located.json()).id,placeId);assert.equal(calls,1);
  assert.equal((await post({action:'locate',trip_id:other,entity_id:idea})).status,404);assert.equal(calls,1);
 }finally{global.fetch=original;delete process.env.GOOGLE_MAPS_BROWSER_KEY;}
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
