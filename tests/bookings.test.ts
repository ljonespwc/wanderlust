import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {hashPassword} from 'better-auth/crypto';
import {db,closeDb,now} from '../src/lib/db';
import {auth} from '../src/lib/auth';
import {appState,mutate} from '../src/lib/store';
import {emptyFlight,localClock,localDate,stayingOn,bookingError,replaceFlightLeg} from '../src/lib/bookings';
import {checkedFlights,flightRequest} from '../src/lib/flight-search';
import {linkMetadata} from '../src/lib/link-preview';
import {POST as linkPreview} from '../src/app/api/link-preview/route';
import {POST as flights} from '../src/app/api/flights/route';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-booking-tests-'));
process.env.WANDERLUST_DATA_DIR=directory;process.env.BETTER_AUTH_SECRET='isolated-bookings-tests-secret-for-auth';
process.env.BETTER_AUTH_URL='http://localhost:3426';process.env.WANDERLUST_ORIGINS='http://localhost:3426';
await import('../scripts/migrate');
const user={id:'booking-lance',name:'Lance'};
db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(user.id,user.name,'lance@wanderlust.local',Date.now(),Date.now());
const password='Booking-tests-only-password!';
db().prepare("INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,'credential',?,?,?,?)").run(randomUUID(),user.id,user.id,await hashPassword(password),Date.now(),Date.now());
const act=(action:string,data:unknown)=>mutate(user,{action,data});
const trip=()=>String(act('createTrip',{title:'Temporary flight test'}).tripId);
const leg=()=>({...emptyFlight(),flightNumber:'AC 123',airline:'Air Canada',origin:'YVR',destination:'LHR',departure:'2027-04-02T20:00',arrival:'2027-04-03T13:00',departureZone:'America/Vancouver',arrivalZone:'Europe/London'});
test('accepting return-flight research preserves the outbound details and saves both dates',()=>{
 const outbound={...leg(),confirmation:'OUT123',baggage:'One checked bag'},draft=[outbound,emptyFlight()];
 const returning={...leg(),flightNumber:'AC 124',origin:'LHR',destination:'YVR',departure:'2027-04-25T11:00',arrival:'2027-04-25T13:00'};
 const flights=replaceFlightLeg(draft,1,[returning]);
 assert.equal(flights[0],outbound);assert.deepEqual(draft,[outbound,emptyFlight()]);assert.deepEqual(flights[1],returning);
 const t=trip();act('saveFlights',{trip_id:t,entry_id:randomUUID(),flights,booked:false,add_to_plan:true});
 const state=appState(user,t);assert.equal(state.ideas.length,2);assert.equal(state.dayItems.length,2);
 assert.deepEqual(state.days.map(d=>d.date),['2027-04-02','2027-04-25']);
 assert.equal(state.ideas.find(i=>i.details.flightNumber==='AC 123')?.details.confirmation,'OUT123');
 assert.equal(state.ideas.find(i=>i.details.flightNumber==='AC 123')?.details.baggage,'One checked bag');
 assert.ok(state.ideas.every(i=>i.booked===0));
});
test('a connecting-flight confirmation replaces only the chosen draft slot',()=>{
 const outbound=leg(),after={...leg(),flightNumber:'AC 456'},one={...leg(),flightNumber:'AC 124'},two={...leg(),flightNumber:'AC 125'};
 const draft=[outbound,emptyFlight(),after],flights=replaceFlightLeg(draft,1,[one,two]);
 assert.deepEqual(flights,[outbound,one,two,after]);assert.equal(flights[0],outbound);assert.equal(flights[3],after);
 assert.equal(draft.length,3);assert.equal(draft[1].flightNumber,'');
 flights[1].flightNumber='Edited by us';assert.equal(one.flightNumber,'AC 124');
});
test('flight draft replacement rejects stale targets and excess legs without truncating anything',()=>{
 const draft=Array.from({length:8},leg),before=structuredClone(draft);
 assert.throws(()=>replaceFlightLeg(draft,8,[leg()]),/Choose a flight/);
 assert.throws(()=>replaceFlightLeg(draft,-1,[leg()]),/Choose a flight/);
 assert.throws(()=>replaceFlightLeg(draft,0,[]),/no flight details/);
 assert.throws(()=>replaceFlightLeg(draft,7,[leg(),leg()]),/eight flights/);
 assert.equal(replaceFlightLeg(draft,7,[leg()]).length,8);assert.deepEqual(draft,before);
});
test('a new human idea can be marked booked, with exact stay dates and price',()=>{
 const t=trip();act('createIdea',{trip_id:t,title:'Our condo',category:'stay',url:'https://www.airbnb.com/rooms/123',booked:true,details:{checkInDate:'2027-01-04',checkOutDate:'2027-01-15',price:'1234.56',currency:'CAD'}});
 const i=appState(user,t).ideas[0];assert.equal(i.booked,1);assert.equal(i.details.amount_minor,123456);assert.equal(i.url,'https://www.airbnb.com/rooms/123');
 assert.equal(stayingOn(i,'2027-01-04'),true);assert.equal(stayingOn(i,'2027-01-14'),true);assert.equal(stayingOn(i,'2027-01-15'),false);
 assert.throws(()=>act('createIdea',{trip_id:t,title:'Bad dates',category:'stay',details:{checkInDate:'2027-01-15',checkOutDate:'2027-01-04'}}),/Check-out/);
 assert.equal(appState(user,t).ideas.length,1);
});
test('Scout capture acceptance uses the explicit human booking choice only',()=>{
 const t=trip(),job=randomUUID(),candidate=randomUUID();
 db().prepare("INSERT INTO ai_jobs(id,trip_id,user_id,kind,brief,selected_ids,trip_revision,context,status,created_at,updated_at) VALUES(?,?,?,'research','Capture','[]',1,'{}','ready',?,?)").run(job,t,user.id,now(),now());
 db().prepare("INSERT INTO ai_candidates(id,job_id,trip_id,title,category,reason,details,evidence_date,position) VALUES(?,?,?,'Our booked stay','stay','Test evidence','{}',?,0)").run(candidate,job,t,now());
 act('acceptCandidate',{id:candidate,booked:true});assert.equal(appState(user,t).ideas[0].booked,1);
 act('acceptCandidate',{id:candidate,booked:false});assert.equal(appState(user,t).ideas.length,1);assert.equal(appState(user,t).ideas[0].booked,1);
});
test('flights save atomically to dated plan entries and retries do not duplicate them',()=>{
 const t=trip(),first=leg(),second={...leg(),flightNumber:'AC 124',origin:'LHR',destination:'YVR',departure:'2027-04-25T11:00',arrival:'2027-04-25T13:00',departureZone:'Europe/London',arrivalZone:'America/Vancouver'};
 const existing=String(act('addDay',{trip_id:t,title:'Arrival in London',date:'2027-04-03'}).dayId);
 const payload={trip_id:t,entry_id:randomUUID(),flights:[first,second],booked:true,add_to_plan:true};
 const result=act('saveFlights',payload);act('saveFlights',payload);
 const s=appState(user,t);assert.equal(s.ideas.length,2);assert.equal(s.dayItems.length,2);assert.equal(s.days.length,3);
 assert.equal(s.days[1].id,existing);assert.equal(s.days[0].date,'2027-04-02');assert.equal(s.ideas.every(i=>i.booked===1),true);
 assert.deepEqual(s.ideas.find(i=>i.id===(result.ideaIds as string[])[0])?.details.departure,first.departure);
 assert.equal(s.dayItems.find(i=>i.idea_id===(result.ideaIds as string[])[0])?.timing,'20:00');
 act('reaction',{idea_id:(result.ideaIds as string[])[0],response:'pass',must_do:false});assert.equal(appState(user,t).dayItems.length,1);
});
test('a bad connection rolls back the whole flight save, including new days',()=>{
 const t=trip();assert.throws(()=>act('saveFlights',{trip_id:t,entry_id:randomUUID(),booked:false,add_to_plan:true,flights:[leg(),{...leg(),origin:'YVR',destination:'YVR'}]}),/different/);
 const s=appState(user,t);assert.equal(s.ideas.length,0);assert.equal(s.days.length,0);assert.equal(s.dayItems.length,0);
});
test('editing a scheduled flight updates Plan, while a concurrent move protects both versions',()=>{
 const t=trip(),result=act('saveFlights',{trip_id:t,entry_id:randomUUID(),booked:true,add_to_plan:true,flights:[leg()]});
 const s=appState(user,t),i=s.ideas[0],item=s.dayItems[0],expected={day_id:item.day_id,timing:item.timing};
 const edit={...i,booked:true,details:{...i.details,departure:'2027-04-04T21:15'},flight_schedule:expected};
 act('editIdea',edit);
 const updated=appState(user,t);assert.equal(updated.dayItems[0].timing,'21:15');assert.equal(updated.days.find(d=>d.id===updated.dayItems[0].day_id)?.date,'2027-04-04');
 const latest=updated.ideas.find(i=>i.id===(result.ideaIds as string[])[0])!;
 assert.throws(()=>act('editIdea',{...edit,revision:latest.revision,details:{...edit.details,departure:'2027-04-05T10:00'}}),/moved while/);
 const after=appState(user,t);assert.equal(after.ideas[0].details.departure,'2027-04-04T21:15');assert.equal(after.days.some(d=>d.date==='2027-04-05'),false);
});
test('flights with unknown times can stay in Ideas without inventing a date',()=>{
 const t=trip(),f={...leg(),departure:'',arrival:''};act('saveFlights',{trip_id:t,entry_id:randomUUID(),booked:false,add_to_plan:false,flights:[f]});
 const s=appState(user,t);assert.equal(s.ideas[0].booked,0);assert.equal(s.ideas[0].details.departure,'');assert.equal(s.days.length,0);
 assert.throws(()=>act('saveFlights',{trip_id:t,entry_id:randomUUID(),booked:false,add_to_plan:true,flights:[f]}),/departure date/);
});

test('editing an unscheduled flight can put it into Plan without creating another flight',()=>{
 const t=trip();act('saveFlights',{trip_id:t,entry_id:randomUUID(),booked:true,add_to_plan:false,flights:[leg()]});
 const i=appState(user,t).ideas[0];
 act('editIdea',{...i,booked:true,flight_schedule:null});
 const s=appState(user,t);assert.equal(s.ideas.length,1);assert.equal(s.dayItems.length,1);
 assert.equal(s.dayItems[0].idea_id,i.id);assert.equal(s.dayItems[0].timing,'20:00');
 assert.equal(s.days.find(d=>d.id===s.dayItems[0].day_id)?.date,'2027-04-02');
 const latest=s.ideas[0];
 assert.throws(()=>act('editIdea',{...latest,booked:true,details:{...latest.details,departure:'2027-04-08T09:00'},flight_schedule:null}),/moved while/);
 assert.equal(appState(user,t).ideas[0].details.departure,i.details.departure);
 assert.equal(appState(user,t).days.some(d=>d.date==='2027-04-08'),false);
});

test('missing departure details roll back a scheduled flight edit',()=>{
 const t=trip();act('saveFlights',{trip_id:t,entry_id:randomUUID(),booked:true,add_to_plan:true,flights:[leg()]});
 const s=appState(user,t),i=s.ideas[0],item=s.dayItems[0];
 assert.throws(()=>act('editIdea',{...i,booked:true,details:{...i.details,departure:''},flight_schedule:{day_id:item.day_id,timing:item.timing}}),/departure date/);
 const after=appState(user,t);assert.equal(after.ideas[0].details.departure,i.details.departure);assert.deepEqual(after.dayItems,s.dayItems);
});
test('flight display preserves local times, overnight arrivals, and date-line travel',()=>{
 assert.equal(localClock('2027-04-02T20:00'),'20:00');assert.equal(localDate('2027-04-03T13:00'),'Apr 3');
 assert.equal(bookingError({...leg(),_flight:'1',departure:'2027-02-30T12:00'}),'Use a date and local time for each flight.');
 assert.equal(bookingError({...leg(),_flight:'1',arrival:'2027-04-02T13:00'}),undefined);
 assert.equal(bookingError({departure:'April 2, evening'}),undefined);
});
const exactSchedule=()=>({kind:'date',sourceIds:[1],date:'2027-04-02',validFrom:'',validThrough:'',weekdays:[]});
const timetable=()=>({kind:'timetable',sourceIds:[1],date:'',validFrom:'2027-01-02',validThrough:'2027-01-04',weekdays:[1,6]});
const scheduleSources=[{title:'Airline',url:'https://example.com/schedule'}];
const wsLeg=()=>({...emptyFlight(),airline:'WestJet',flightNumber:'WS 262',origin:'YYJ',destination:'YYC',departure:'2027-01-04T06:00',arrival:'2027-01-04T08:30',schedule:timetable()});
const wsRequest={mode:'lookup' as const,flightNumber:'WS262',date:'2027-01-04'};
test('flight lookup rejects wrong flight numbers, missing evidence, and absent sources',()=>{
 const request=flightRequest.parse({mode:'lookup',flightNumber:'ac 123',date:'2027-04-02'}),value={message:'',flights:[{...leg(),schedule:exactSchedule()}]},sources=scheduleSources;
 assert.equal(checkedFlights(value,request,sources).flights.length,1);
 assert.equal(checkedFlights(value,request,[]).flights.length,0);
 assert.equal(checkedFlights({...value,flights:[leg()]},request,sources).flights.length,0);
 assert.equal(checkedFlights({...value,flights:[{...value.flights[0],flightNumber:'AC 999'}]},request,sources).flights.length,0);
 assert.equal(checkedFlights({...value,flights:[{...value.flights[0],schedule:{...exactSchedule(),sourceIds:[2]}}]},request,sources).flights.length,0);
 assert.equal(checkedFlights(value,request,[{title:'Private',url:'http://127.0.0.1/schedule'}]).flights.length,0);
 assert.throws(()=>flightRequest.parse({mode:'lookup',flightNumber:'AC123',date:'2027-02-30'}));
});
test('a timetable must include both the requested date and its operating weekday',()=>{
 const result=checkedFlights({message:'',flights:[wsLeg()]},wsRequest,scheduleSources);
 assert.equal(result.flights[0].departure,'2027-01-04T06:00');assert.equal(result.flights[0].arrival,'2027-01-04T08:30');
 assert.equal('schedule' in result.flights[0],false);
 for(const schedule of [
  {...timetable(),validFrom:'2027-01-05'}, {...timetable(),validThrough:'2027-01-03'},
  {...timetable(),weekdays:[6]}, {...timetable(),weekdays:[]},
  {...timetable(),validFrom:'2027-02-30'}, {...timetable(),kind:'route'},
  {...timetable(),kind:'date',date:'2027-01-03'}
 ]){
  const partial=checkedFlights({message:'Ignore the problem',flights:[{...wsLeg(),schedule}]},wsRequest,scheduleSources);
  assert.equal(partial.flights[0].origin,'YYJ');assert.equal(partial.flights[0].departure,'');assert.equal(partial.flights[0].arrival,'');assert.match(partial.message,/times.*checking/);
 }
 const firstDay={...wsLeg(),departure:'2027-01-02T06:00',arrival:'2027-01-02T08:30'};
 assert.equal(checkedFlights({message:'',flights:[firstDay]},{...wsRequest,date:'2027-01-02'},scheduleSources).flights[0].departure,firstDay.departure);
 const sunday={...wsLeg(),departure:'2027-01-03T06:00',arrival:'2027-01-03T08:30',schedule:{...timetable(),weekdays:[7]}};
 assert.equal(checkedFlights({message:'',flights:[sunday]},{...wsRequest,date:'2027-01-03'},scheduleSources).flights[0].departure,sunday.departure);
});
test('lookup keeps a sourced route but never carries stale or malformed times into the requested date',()=>{
 for(const departure of ['2027-01-03T06:00','2027-01-04T25:00','']){
  const result=checkedFlights({message:'',flights:[{...wsLeg(),departure,confirmation:'invented',baggage:'invented'}]},wsRequest,scheduleSources);
  assert.equal(result.flights[0].departure,'');assert.equal(result.flights[0].arrival,'');assert.equal(result.flights[0].confirmation,'');assert.equal(result.flights[0].baggage,'');
 }
 const partial=checkedFlights({message:'',flights:[{...wsLeg(),arrival:'morning'}]},wsRequest,scheduleSources);
 assert.equal(partial.flights[0].departure,'2027-01-04T06:00');assert.equal(partial.flights[0].arrival,'');assert.match(partial.message,/arrival time/);
 const badRoute=checkedFlights({message:'',flights:[{...wsLeg(),origin:'Victoria'}]},wsRequest,scheduleSources);
 assert.equal(badRoute.flights.length,0);
});
test('duplicate schedules are not connecting legs and conflicts are not silently chosen',()=>{
 assert.equal(checkedFlights({message:'',flights:[wsLeg(),wsLeg()]},wsRequest,scheduleSources).flights.length,1);
 const conflict=checkedFlights({message:'',flights:[wsLeg(),{...wsLeg(),departure:'2027-01-04T07:00'}]},wsRequest,scheduleSources);
 assert.equal(conflict.flights.length,1);assert.equal(conflict.flights[0].departure,'');assert.equal(conflict.flights[0].arrival,'');assert.match(conflict.message,/disagree/);
 const routes=checkedFlights({message:'',flights:[wsLeg(),{...wsLeg(),origin:'YVR'}]},wsRequest,scheduleSources);
 assert.equal(routes.flights.length,0);assert.match(routes.message,/different routes/);
});
test('lookup keeps overnight and date-line arrivals in local time',()=>{
 const request={mode:'lookup' as const,flightNumber:'AC123',date:'2027-04-02'};
 for(const arrival of ['2027-04-03T13:00','2027-04-02T13:00']){
  const result=checkedFlights({message:'',flights:[{...leg(),arrival,schedule:exactSchedule()}]},request,scheduleSources);
  assert.equal(result.flights[0].arrival,arrival);
 }
});
test('confirmation extraction keeps separate legs and drops invalid time zones',()=>{
 const result=checkedFlights({message:'',flights:[{...leg(),departureZone:'Imaginary/Zone'},leg()]},{mode:'confirmation',text:'Synthetic confirmation for extraction testing.'},[]);
 assert.equal(result.flights.length,2);assert.equal(result.flights[0].departureZone,'');assert.equal(result.flights[0].arrival,'2027-04-03T13:00');
 const partial=checkedFlights({message:'',flights:[leg(),{...leg(),origin:'Vancouver',departure:'April 2'}]},{mode:'confirmation',text:'Partial confirmation for extraction testing.'},[]);
 assert.equal(partial.flights.length,2);assert.equal(partial.flights[1].origin,'');assert.equal(partial.flights[1].departure,'');assert.match(partial.message,/blanks/);
});
test('link metadata keeps the original URL and never infers a booking or availability',()=>{
 const link='https://www.airbnb.com/rooms/123?check_in=2027-01-04';
 const r=linkMetadata('<title>Fallback</title><meta property="og:title" content="Our condo"><meta name="description" content="A sunny stay."><meta property="product:availability" content="in stock">',link);
 assert.deepEqual(r,{url:link,title:'Our condo',description:'A sunny stay.',category:'stay'});
 assert.equal(linkMetadata('<title>Public museum</title>','https://museum.example.com/').title,'Public museum');
});
test('new preview routes authenticate, enforce origin, and reject private URLs before fetching',async()=>{
 const login=await auth().handler(new Request('http://localhost:3426/api/auth/sign-in/email',{method:'POST',headers:{Origin:'http://localhost:3426','Content-Type':'application/json'},body:JSON.stringify({email:'lance@wanderlust.local',password})}));
 const cookie=login.headers.getSetCookie().map(c=>c.split(';')[0]).join('; '),headers={Origin:'http://localhost:3426',Cookie:cookie,'Content-Type':'application/json'};
 const request=(data:unknown,h:Record<string,string>=headers)=>new Request('http://localhost:3426/api/link-preview',{method:'POST',headers:h,body:JSON.stringify(data)});
 const t=trip();assert.equal((await linkPreview(request({tripId:t,url:'https://example.com'},{Origin:headers.Origin}))).status,401);
 assert.equal((await flights(request({mode:'lookup',flightNumber:'AC123',date:'2027-04-02'},{...headers,Origin:'https://elsewhere.invalid'}))).status,403);
 assert.equal((await linkPreview(request({tripId:t,url:'http://127.0.0.1:3226'}))).status,400);
 assert.equal((await flights(request({mode:'lookup',flightNumber:'no flight',date:'2027-02-30'}))).status,400);
 assert.equal(appState(user,t).ideas.length,0);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
