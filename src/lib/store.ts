import {asUser,requireTrip,homePeople,tripPeople} from './access';
import {attachCandidatePhoto} from './candidate-photo-store';
import {photoAttemptFresh,type PhotoAttempt} from './photo-attempt';
import {suggestionSubjectEdited,differentSubjectDetails} from './suggestion-subject';
import {proposalIdea,sameValue,planChanged} from './proposal-conflicts';
import {seedTripStyle} from './travel-style-store';
import { randomUUID } from 'node:crypto';
import {bookingError,flightKeys,flightTitle,validLocalTime,trainKeys,trainTitle,type TrainLeg,type FlightLeg} from './bookings';
import { captureContent,recordContentChanges,companionState,companionActions,companionMutate } from './companion';
import { z } from 'zod';
import {sharedTravelStyle,saveTravelStyle} from './travel-style-store';
import { db, now, maintenance } from './db';
import { HttpError } from './auth';
import { avatarFilename } from './profile';
import {isPassed} from './companion-types';
import {dayName,positionDatedDay,tripDayDates,fixedBookingDays,cascadeDayDates,conflictingDayDates} from './day-order';
import {passedCandidateIdea} from './journeys';
import {scoutSelection} from './scout';
import {hasRestaurantTips,restaurantTipsOnly,restaurantTipFields} from './restaurant-tips';
import {supportsActivityTips,activityTipFields} from './activity-tips';
import { placesReady,mapsReady,validPlaceId } from './places';
import {isMapIdea,clearMapMatch,mapIdentityChanged} from './place-types';
import {isTransportCategory} from './types';
import type { AppState, Candidate, Day, DayItem, Idea, Job, Media, Person, Reaction, Trip, Details, Comment, Planning, DayDraft } from './types';

const text = (max=2000) => z.string().trim().max(max);
const id = z.string().min(1).max(80);
const category = z.enum(['stay','flight','train','activity','tour','hike','food','other']);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>!isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v,'Enter a valid date.').nullable();
const url = text(3000).refine(v=>!v || validUrl(v),'Use a public http or https link without a username or password.');
function validUrl(v:string) { try {const u=new URL(v);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password;}catch{return false;} }
const ideaFields = z.object({title:text(160).min(1),category,url:url.default(''),location:text(200).default(''),note:text(8000).default(''),details:z.record(z.string(),z.union([z.string().max(2000),z.number().finite(),z.null()])).default({})});
export function parse<T>(schema:z.ZodType<T>,value:unknown):T {const r=schema.safeParse(value);if(!r.success)throw new HttpError(r.error.issues.map(i=>`${i.path.join('.')}: ${i.message}`).join(' · '));return r.data;}
function row<T>(sql:string,...args:(string|number|null)[]) {return db().prepare(sql).get(...args) as T|undefined;}
function rows<T>(sql:string,...args:(string|number|null)[]) {return db().prepare(sql).all(...args) as T[];}
export function getTrip(tripId:string) {requireTrip(tripId);const t=row<Trip>('SELECT * FROM trips WHERE id=?',tripId);if(!t)throw new HttpError('This trip was not found.',404);return t;}
export function getIdea(ideaId:string) {const i=row<Idea>('SELECT * FROM ideas WHERE id=?',ideaId);if(!i)throw new HttpError('This idea was not found.',404);requireTrip(i.trip_id);return i;}
function requireActiveIdea(ideaId:string){if(row('SELECT 1 FROM reactions WHERE idea_id=? AND response=?',ideaId,'pass'))throw new HttpError('This idea was passed. Bring it back from Passed in Ideas first.',409);}
function scoutContext(state:AppState){return {ideas:state.ideas.filter(i=>!isPassed(i)),days:state.days,dayItems:state.dayItems,dismissed:[...state.candidates.filter(c=>c.status==='dismissed'),...state.ideas.filter(isPassed)].map(({title,url})=>({title,url}))};}
function saveDayOrder(days:Day[]) {const update=db().prepare('UPDATE trip_days SET position=? WHERE id=?');days.forEach((day,index)=>update.run(index+1,day.id));}
function changed(tripId:string) {db().prepare('UPDATE trips SET revision=revision+1, updated_at=? WHERE id=?').run(now(),tripId);}
function writable() {if(maintenance())throw new HttpError('A backup is in progress. Your input is safe; try saving again shortly.',503);}
function normalizeDetails(input:Details):Details {
  const d={...input};
  if(typeof d.price==='string'){
    if(d.price.trim()===''){d.amount_minor=null;delete d.price;}
    else {
    const currency=String(d.currency||'').toUpperCase();
    if(!/^[A-Z]{3}$/.test(currency))throw new HttpError('Add a three-letter currency, such as CAD or EUR.');
    const digits=new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits ?? 2;
    if(!new RegExp(`^\\d{1,9}(?:\\.\\d{1,${Math.max(digits,1)}})?$`).test(d.price) || (digits===0 && d.price.includes('.')))throw new HttpError('Use a non-negative price with the correct decimal places for this currency.');
    const parts=d.price.split('.');d.amount_minor=Number(parts[0])*10**digits+Number((parts[1]||'').padEnd(digits,'0'));d.currency=currency;d.currency_digits=digits;delete d.price;
    }
  }
  for(const key of ['departureZone','arrivalZone']) if(d[key]) {try {new Intl.DateTimeFormat('en',{timeZone:String(d[key])});}catch{throw new HttpError('Use a valid time zone such as America/Vancouver or Europe/Lisbon.');}}
  const error=bookingError(d);if(error)throw new HttpError(error);
  return d;
}
export function appState(user:Person,tripId?:string):AppState {
  return asUser(user,()=>{
  const people=(tripId?tripPeople(tripId):homePeople(user.id)).map(p=>({...p,image:avatarFilename(p.image)?p.image:null}));
  const trips=rows<Trip>(`SELECT t.*, (SELECT count(*) FROM ideas i WHERE i.trip_id=t.id AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=i.id AND r.response='pass')) idea_count FROM trips t JOIN trip_members tm ON tm.trip_id=t.id WHERE tm.user_id=? ORDER BY archived, created_at DESC`,user.id);
  const trip=tripId?getTrip(tripId):null;
  const state:AppState={travelStyle:sharedTravelStyle(user.id,tripId),canShare:!!trip&&Boolean(row("SELECT 1 FROM trip_members WHERE trip_id=? AND user_id=? AND role='owner'",trip.id,user.id)),user:people.find(p=>p.id===user.id)||user,people,trips,trip,ideas:[],comments:[],days:[],dayItems:[],jobs:[],candidates:[],aiReady:Boolean(process.env.GEMINI_API_KEY),placesReady:placesReady(),mapsReady:mapsReady(),companion:companionState(user.id)};
  if(!trip)return state;
  const media=rows<Media>('SELECT id,idea_id,alt,source_url FROM media WHERE trip_id=?',trip.id);
  const reactions=rows<Reaction>('SELECT r.* FROM reactions r JOIN ideas i ON r.idea_id=i.id WHERE i.trip_id=?',trip.id);
  state.ideas=rows<Idea & {details:string;sources:string}>('SELECT * FROM ideas WHERE trip_id=? ORDER BY created_at DESC',trip.id).map(i=>{const details=JSON.parse(i.details);return {...i,details,sources:JSON.parse(i.sources),media:media.filter(m=>m.idea_id===i.id).sort((a,b)=>Number(b.id===details._photoId)-Number(a.id===details._photoId)),reactions:reactions.filter(r=>r.idea_id===i.id)};});
  state.comments=rows<Comment>('SELECT c.* FROM comments c JOIN ideas i ON i.id=c.idea_id WHERE i.trip_id=? ORDER BY c.created_at',trip.id);
  state.days=rows<Day>('SELECT * FROM trip_days WHERE trip_id=? ORDER BY position,id',trip.id);
  state.dayItems=rows<DayItem>("SELECT di.* FROM day_items di JOIN trip_days d ON d.id=di.day_id WHERE d.trip_id=? AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=di.idea_id AND r.response='pass') ORDER BY di.position,di.id",trip.id);
  const planState={...state,ideas:state.ideas.filter(i=>!isPassed(i))};
  state.jobs=rows<Job & {selected_ids:string;context:string}>('SELECT id,trip_id,kind,brief,status,summary,error,trip_revision,created_at,selected_ids,sources,context FROM ai_jobs WHERE trip_id=? ORDER BY created_at DESC',trip.id).map(({context,...j})=>{
    const saved=JSON.parse(context),planning=saved.planning as Planning|undefined;
    const checkPlan=j.kind==='day'&&j.status==='ready'&&planning&&!planning.applied_day_id&&!planning.dismissed&&j.trip_revision!==trip.revision;
    return {...j,selected_ids:JSON.parse(j.selected_ids),sources:JSON.parse(j.sources as unknown as string),planning,plan_conflict:Boolean(checkPlan&&planChanged(saved,planState,planning!.day_id)),dining:saved.dining,capture:saved.capture,scout:saved.scout};
  });
  state.candidates=rows<Candidate & {details:string;sources:string;photo_attempt:string|null}>(`SELECT c.*,CASE WHEN p.candidate_id IS NOT NULL THEN json_object('media_id',p.media_id,'attempted_at',p.attempted_at,'status',p.status,'source_url',p.source_url,'attempts',p.attempts) END photo_attempt FROM ai_candidates c LEFT JOIN candidate_photos p ON p.candidate_id=c.id WHERE c.trip_id=? ORDER BY c.rowid`,trip.id).map(({photo_attempt,...c})=>{const attempt=photo_attempt?JSON.parse(photo_attempt) as PhotoAttempt:undefined;return {...c,details:JSON.parse(c.details),sources:JSON.parse(c.sources),photo_checked:photoAttemptFresh(attempt,c.url),photo:media.find(m=>m.id===attempt?.media_id)||null};});
  return state;
  });
}
export function mutate(user:Person,raw:unknown):Record<string,unknown> {
  return asUser(user,()=>{
  const envelope=parse(z.object({action:text(60).min(1),data:z.unknown()}),raw);
  if(envelope.action==='saveTravelStyle')return saveTravelStyle(user,envelope.data);
  if(companionActions.has(envelope.action))return companionMutate(user,envelope.action,envelope.data);
  return db().transaction(()=>{
    const scope=contentTrip(envelope.action,envelope.data),before=scope!==null?captureContent(scope):null;
    const result=mutateCore(user,raw);
    if(before)recordContentChanges(user,before,captureContent(scope||String(result.tripId)),envelope.action==='createTripDays'?String(result.tripId):undefined);
    return result;
  })();
  });
}
// Return null for operations that do not alter trip content; undefined for a
// new trip. Resolve IDs server-side, never from an untrusted alternate trip ID.
function contentTrip(action:string,data:unknown):string|null|undefined {
 if(action==='createTrip')return undefined;
 const value=z.object({id:id.optional(),trip_id:id.optional(),idea_id:id.optional(),job_id:id.optional()}).safeParse(data);
 if(!value.success)return null;
 const p=value.data;
 if(['createIdea','saveFlights','saveTrain','addDay','createTripDays','reorderDays'].includes(action))return p.trip_id?getTrip(p.trip_id).id:null;
 if(action==='editTrip')return p.id?getTrip(p.id).id:null;
 if(['editIdea','linkPlace'].includes(action))return p.id?getIdea(p.id).trip_id:null;
 if(['reaction','priority','comment','schedule'].includes(action))return p.idea_id?getIdea(p.idea_id).trip_id:null;
 const table=['editDay','deleteDay'].includes(action)?'trip_days':action==='acceptCandidate'?'ai_candidates':['applyDayDraft','applyDay'].includes(action)?'ai_jobs':null;
 if(!table)return null;
 const key=p.job_id||p.id;
 const entity=key?row<{trip_id:string}>(`SELECT trip_id FROM ${table} WHERE id=?`,key):undefined;
 return entity?getTrip(entity.trip_id).id:null;
}
function priorCreation(user:Person,tripId:string,action:string,entryId?:string){
 if(!entryId)return;
 return row<{entity_id:string}>('SELECT entity_id FROM creation_receipts WHERE user_id=? AND trip_id=? AND action=? AND entry_id=?',user.id,tripId,action,entryId)?.entity_id;
}
function rememberCreation(user:Person,tripId:string,action:string,entryId:string|undefined,entityId:string){
 if(entryId)db().prepare('INSERT INTO creation_receipts VALUES (?,?,?,?,?)').run(user.id,tripId,action,entryId,entityId);
}
function mutateCore(user:Person,raw:unknown):Record<string,unknown> {
  writable();
  const envelope=parse(z.object({action:text(60).min(1),data:z.unknown()}),raw);
  const v=envelope.data;
  switch(envelope.action){
    case 'createTrip':{
      const p=parse(z.object({title:text(160).min(1),destination:text(200).default(''),description:text(4000).default(''),start_date:date.default(null),end_date:date.default(null)}),v);
      if(p.start_date&&p.end_date&&p.end_date<p.start_date)throw new HttpError('Choose an end date on or after the start date.');
      const tripId=randomUUID();db().prepare('INSERT INTO trips (id,title,destination,description,start_date,end_date,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').run(tripId,p.title,p.destination,p.description,p.start_date,p.end_date,now(),now());
      for(const person of homePeople(user.id))db().prepare("INSERT INTO trip_members VALUES (?,?,'owner')").run(tripId,person.id);
      seedTripStyle(tripId,user.id);return {tripId};
    }
    case 'editTrip':{
      const p=parse(z.object({id,revision:z.number().int(),title:text(160).min(1),destination:text(200),description:text(4000),start_date:date,end_date:date,archived:z.boolean()}),v);
      getTrip(p.id);if(p.start_date&&p.end_date&&p.end_date<p.start_date)throw new HttpError('Choose an end date on or after the start date.');
      const result=db().prepare('UPDATE trips SET title=?,destination=?,description=?,start_date=?,end_date=?,archived=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?').run(p.title,p.destination,p.description,p.start_date,p.end_date,p.archived?1:0,now(),p.id,p.revision);
      if(!result.changes)throw new HttpError('This trip changed while you were editing. Your input is still here. Close and reopen to compare the latest version.',409);return {};
    }
    case 'createIdea':{
      const p=parse(ideaFields.extend({trip_id:id,entry_id:z.string().uuid().optional(),booked:z.boolean().default(false)}),v);getTrip(p.trip_id);const prior=priorCreation(user,p.trip_id,'createIdea',p.entry_id);if(prior)return {ideaId:prior};const ideaId=randomUUID();const details=normalizeDetails(p.details);
      db().transaction(()=>{db().prepare('INSERT INTO ideas (id,trip_id,title,category,url,location,note,details,contributor_id,booked,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(ideaId,p.trip_id,p.title,p.category,p.url,p.location,p.note,JSON.stringify(details),user.id,p.booked?1:0,now(),now());changed(p.trip_id);rememberCreation(user,p.trip_id,'createIdea',p.entry_id,ideaId);})();return {ideaId};
    }
    case 'saveFlights':{
      const leg=z.object(Object.fromEntries(flightKeys.map(k=>[k,text(k==='baggage'?500:120).default('')])) as Record<typeof flightKeys[number],z.ZodDefault<z.ZodString>>);
      const p=parse(z.object({trip_id:id,entry_id:z.string().uuid(),booked:z.boolean(),add_to_plan:z.boolean(),flights:z.array(leg).min(1).max(8),sources:z.array(z.object({title:text(200),url})).max(20).default([])}),v);
      getTrip(p.trip_id);
      const existing=rows<{id:string}>("SELECT id FROM ideas WHERE trip_id=? AND contributor_id=? AND json_extract(details,'$._flightEntry')=? ORDER BY created_at,id",p.trip_id,user.id,p.entry_id);
      if(existing.length)return {ideaIds:existing.map(i=>i.id)};
      const ideaIds:string[]=[];
      for(const f of p.flights){
        const flight={...f,origin:f.origin.toUpperCase(),destination:f.destination.toUpperCase()} as FlightLeg;
        if(!flight.origin||!flight.destination)throw new HttpError('Add both airports for each flight.');
        if(p.add_to_plan&&!validLocalTime(flight.departure))throw new HttpError('Add a departure date and local time to place this flight in the plan.');
        const details=normalizeDetails({...flight,_flight:'1',_flightEntry:p.entry_id});
        const saved=mutateCore(user,{action:'createIdea',data:{trip_id:p.trip_id,title:flightTitle(flight),category:'flight',location:`${flight.origin} → ${flight.destination}`,booked:p.booked,details}});
        const ideaId=String(saved.ideaId);ideaIds.push(ideaId);
        db().prepare('UPDATE ideas SET sources=? WHERE id=?').run(JSON.stringify(p.sources),ideaId);
        if(p.add_to_plan)scheduleTransport(user,ideaId,flight,null);
      }
      return {ideaIds};
    }
    case 'saveTrain':{
      const leg=z.object(Object.fromEntries(trainKeys.map(key=>[key,text(120).default('')])) as Record<typeof trainKeys[number],z.ZodDefault<z.ZodString>>);
      const p=parse(z.object({trip_id:id,entry_id:z.string().uuid(),train:leg,booked:z.boolean(),add_to_plan:z.boolean(),url:url.default(''),note:text(8000).default('')}),v);
      getTrip(p.trip_id);
      const existing=row<{id:string}>("SELECT id FROM ideas WHERE trip_id=? AND contributor_id=? AND json_extract(details,'$._trainEntry')=?",p.trip_id,user.id,p.entry_id);
      if(existing)return {ideaId:existing.id,dayId:row<DayItem>('SELECT * FROM day_items WHERE idea_id=?',existing.id)?.day_id};
      const train=p.train as TrainLeg,details=normalizeDetails({...train,_train:'1',_trainEntry:p.entry_id});
      if(p.add_to_plan&&!validLocalTime(train.departure))throw new HttpError('Add a departure date and local time to place this train in the plan.');
      const result=mutateCore(user,{action:'createIdea',data:{trip_id:p.trip_id,title:trainTitle(train),category:'train',location:`${train.origin} → ${train.destination}`,url:p.url,note:p.note,booked:p.booked,details}}),ideaId=String(result.ideaId);
      if(p.add_to_plan)scheduleTransport(user,ideaId,train,null);
      return {ideaId,dayId:row<DayItem>('SELECT * FROM day_items WHERE idea_id=?',ideaId)?.day_id};
    }
    case 'editIdea':{
      const p=parse(ideaFields.extend({id,revision:z.number().int(),booked:z.boolean(),flight_schedule:z.object({day_id:id,timing:text(120)}).nullable().optional(),train_schedule:z.object({day_id:id,timing:text(120)}).nullable().optional()}),v);const idea=getIdea(p.id);const details=normalizeDetails(p.details);
      if(mapIdentityChanged({...idea,details:JSON.parse(idea.details as unknown as string)},p)){clearMapMatch(details);if(row('SELECT 1 FROM ai_candidates WHERE idea_id=? AND target_idea_id IS NULL',idea.id))details._candidateSubjectChanged='1';}
      db().transaction(()=>{const result=db().prepare('UPDATE ideas SET title=?,category=?,url=?,location=?,note=?,details=?,booked=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?').run(p.title,p.category,p.url,p.location,p.note,JSON.stringify(details),p.booked?1:0,now(),p.id,p.revision);if(!result.changes)throw new HttpError('This idea was updated while you were editing. Copy your changes before closing, then reopen it to see the latest version.',409);if(p.flight_schedule!==undefined){if(p.category!=='flight'||details._flight!=='1')throw new HttpError('Choose a flight to update its date in Plan.');scheduleTransport(user,p.id,details as FlightLeg,p.flight_schedule);}if(p.train_schedule!==undefined){if(p.category!=='train'||details._train!=='1')throw new HttpError('Choose a train to update its date in Plan.');scheduleTransport(user,p.id,details as TrainLeg,p.train_schedule);}changed(idea.trip_id);})();return {};
    }
    case 'reaction':{
      const p=parse(z.object({idea_id:id,response:z.enum(['love','interested','pass']).nullable()}),v);const idea=getIdea(p.idea_id);
      db().prepare('INSERT INTO reactions (idea_id,user_id,response,must_do) VALUES (?,?,?,0) ON CONFLICT(idea_id,user_id) DO UPDATE SET response=excluded.response').run(p.idea_id,user.id,p.response);changed(idea.trip_id);return {};
    }
    case 'priority':{
      const p=parse(z.object({idea_id:id,enabled:z.boolean()}),v);const idea=getIdea(p.idea_id);
      if(p.enabled)requireActiveIdea(p.idea_id);
      const enabled=Boolean(row('SELECT 1 FROM reactions WHERE idea_id=? AND must_do=1 LIMIT 1',p.idea_id));
      if(enabled===p.enabled)return {};
      if(p.enabled)db().prepare('INSERT INTO reactions (idea_id,user_id,response,must_do) VALUES (?,?,NULL,1) ON CONFLICT(idea_id,user_id) DO UPDATE SET must_do=1').run(p.idea_id,user.id);
      else db().prepare('UPDATE reactions SET must_do=0 WHERE idea_id=?').run(p.idea_id);
      changed(idea.trip_id);return {};
    }
    case 'comment':{
      const p=parse(z.object({idea_id:id,body:text(4000).min(1)}),v);const idea=getIdea(p.idea_id);db().transaction(()=>{db().prepare('INSERT INTO comments VALUES (?,?,?,?,?)').run(randomUUID(),p.idea_id,user.id,p.body,now());changed(idea.trip_id);})();return {};
    }
    case 'addDay':{
      const p=parse(z.object({trip_id:id,entry_id:z.string().uuid().optional(),title:text(120),date:date.default(null)}),v);getTrip(p.trip_id);const prior=priorCreation(user,p.trip_id,'addDay',p.entry_id);if(prior){if(!row('SELECT 1 FROM trip_days WHERE id=?',prior))throw new HttpError('This day was saved and later deleted. Close this form to start a new day.',409);return {dayId:prior};}const dayId=randomUUID();
      const days=rows<Day>('SELECT * FROM trip_days WHERE trip_id=? ORDER BY position,id',p.trip_id);
      const day:Day={id:dayId,trip_id:p.trip_id,title:p.title,date:p.date,position:days.length+1};
      db().prepare('INSERT INTO trip_days VALUES (?,?,?,?,?)').run(day.id,day.trip_id,day.title,day.date,day.position);
      saveDayOrder(positionDatedDay(days,day));changed(p.trip_id);rememberCreation(user,p.trip_id,'addDay',p.entry_id,dayId);return {dayId};
    }
    case 'createTripDays':{
      const p=parse(z.object({trip_id:id,start_date:date,end_date:date}),v),trip=getTrip(p.trip_id);
      if(trip.start_date!==p.start_date||trip.end_date!==p.end_date)throw new HttpError('The trip dates changed. Refresh the plan before adding days.',409);
      const dates=tripDayDates(trip.start_date,trip.end_date);
      if(!dates.length)throw new HttpError('Add a start and end date to the trip first.');
      let days=rows<Day>('SELECT * FROM trip_days WHERE trip_id=? ORDER BY position,id',trip.id);
      const existing=new Set(days.map(day=>day.date)),dayIds:string[]=[];
      const insert=db().prepare('INSERT INTO trip_days VALUES (?,?,?,?,?)');
      for(const date of dates){
        if(existing.has(date))continue;
        const day:Day={id:randomUUID(),trip_id:trip.id,title:'',date,position:days.length+1};
        insert.run(day.id,day.trip_id,day.title,day.date,day.position);
        days=positionDatedDay(days,day);dayIds.push(day.id);
      }
      if(dayIds.length){saveDayOrder(days);changed(trip.id);}
      return {tripId:trip.id,dayIds};
    }
    case 'editDay':{
      const p=parse(z.object({id,revision:z.number().int(),title:text(120),date}),v);
      const day=row<Day>('SELECT * FROM trip_days WHERE id=?',p.id);if(!day)throw new HttpError('This day was not found.',404);
      if(getTrip(day.trip_id).revision!==p.revision)throw new HttpError('The trip changed while you were editing. Close and reopen this day to see the latest version.',409);
      // Retire untouched legacy calendar labels when a day is edited.
      if(p.title===day.title)p.title=dayName(day);
      const days=rows<Day>('SELECT * FROM trip_days WHERE trip_id=? ORDER BY position,id',day.trip_id);
      saveDayOrder(positionDatedDay(days,{...day,title:p.title,date:p.date}));
      db().prepare('UPDATE trip_days SET title=?,date=? WHERE id=?').run(p.title,p.date,day.id);changed(day.trip_id);return {};
    }
    case 'reorderDays':{
      const p=parse(z.object({trip_id:id,revision:z.number().int(),day_ids:z.array(id),cascade:z.boolean().default(false),moved_id:id.optional(),restore:z.array(z.object({id,title:text(120),date})).optional()}),v);
      if(getTrip(p.trip_id).revision!==p.revision)throw new HttpError('The plan changed while you were moving days. Try again with the updated plan.',409);
      const days=rows<Day>('SELECT * FROM trip_days WHERE trip_id=? ORDER BY position,id',p.trip_id),byId=new Map(days.map(day=>[day.id,day]));
      if(p.day_ids.length!==days.length||new Set(p.day_ids).size!==days.length||p.day_ids.some(id=>!byId.has(id)))throw new HttpError('Choose the days from this trip.');
      if(p.cascade&&p.restore)throw new HttpError('Choose a move or Undo.');
      let ordered=p.day_ids.map(id=>byId.get(id)!);
      if(p.cascade||p.restore){
        const ideas=rows<Pick<Idea,'id'|'category'|'booked'>&{details:string}>("SELECT id,category,booked,details FROM ideas WHERE trip_id=? AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=ideas.id AND r.response='pass')",p.trip_id).map(idea=>({...idea,details:JSON.parse(idea.details)}));
        const items=rows<DayItem>('SELECT di.* FROM day_items di JOIN trip_days d ON d.id=di.day_id WHERE d.trip_id=?',p.trip_id);
        const fixed=fixedBookingDays(days,items,ideas);
        if(p.cascade){
          if(!p.moved_id||!byId.has(p.moved_id))throw new HttpError('Choose a day to move.');
          if(fixed.has(p.moved_id))throw new HttpError('This day has a fixed booking. Move a flexible day instead.');
          if(conflictingDayDates(days).size)throw new HttpError('Sort the plan by date before moving days.');
          ordered=cascadeDayDates(days,p.day_ids,fixed);
        }else if(p.restore){
          const previous=new Map(p.restore.map(day=>[day.id,day]));
          if(previous.size!==days.length||p.restore.length!==days.length||p.restore.some(day=>!byId.has(day.id)))throw new HttpError('Choose the days from this trip.');
          // Undo restores this same calendar, not arbitrary dates or fixed bookings.
          const calendar=(values:{date:string|null}[])=>JSON.stringify(values.map(day=>day.date).sort());
          if(calendar(p.restore)!==calendar(days)||days.some(day=>fixed.has(day.id)&&previous.get(day.id)!.date!==day.date))throw new HttpError('Keep fixed bookings and the saved calendar dates.');
          ordered=ordered.map(day=>({...day,...previous.get(day.id)!}));
        }
      }
      const datesUpdated=ordered.some(day=>day.date!==byId.get(day.id)!.date);
      const didChange=ordered.some((day,index)=>day.id!==days[index].id||day.date!==byId.get(day.id)!.date||day.title!==byId.get(day.id)!.title);
      if(didChange){
        const update=db().prepare('UPDATE trip_days SET position=?,date=?,title=? WHERE id=?');
        ordered.forEach((day,index)=>update.run(index+1,day.date,day.title,day.id));changed(p.trip_id);
      }
      return {revision:getTrip(p.trip_id).revision,changed:didChange,datesUpdated};
    }
    case 'deleteDay':{
      const p=parse(z.object({id,revision:z.number().int()}),v);
      const day=row<Day>('SELECT * FROM trip_days WHERE id=?',p.id);if(!day)throw new HttpError('This day was not found.',404);
      if(getTrip(day.trip_id).revision!==p.revision)throw new HttpError('The trip changed while you were editing. Close and reopen this day before deleting it.',409);
      db().prepare('DELETE FROM day_items WHERE day_id=?').run(day.id);
      db().prepare('DELETE FROM trip_days WHERE id=?').run(day.id);
      rows<Day>('SELECT * FROM trip_days WHERE trip_id=? ORDER BY position,id',day.trip_id).forEach((d,index)=>db().prepare('UPDATE trip_days SET position=? WHERE id=?').run(index+1,d.id));
      changed(day.trip_id);return {};
    }
    case 'schedule':{
      const p=parse(z.object({idea_id:id,day_id:id.nullable(),timing:text(120).optional(),expected:z.object({day_id:id,timing:text(120)}).nullable().optional(),direction:z.enum(['up','down']).optional(),placement:z.object({before_id:id.nullable(),revision:z.number().int()}).optional(),map_only:z.boolean().default(false),new_day:z.object({title:text(120),date:date.default(null)}).optional()}),v);const idea=getIdea(p.idea_id);
      if(p.day_id||p.new_day||p.direction)requireActiveIdea(idea.id);
      const prior=row<DayItem>('SELECT * FROM day_items WHERE idea_id=?',idea.id);
      // Optional desktop arrangement: insert once, atomically, against the plan
      // that was visible when the drag started. Existing scheduling is unchanged.
      if(p.placement){
        if(p.direction||p.new_day||p.map_only)throw new HttpError('Choose one way to move this idea.');
        if(getTrip(idea.trip_id).revision!==p.placement.revision)throw new HttpError('The plan changed while you were moving this idea. Try again with the updated plan.',409);
        if(isTransportCategory(idea.category)||(idea.category==='stay'&&idea.booked))throw new HttpError('Edit the booking details to change these dates.');
        if(p.placement.before_id){
          const anchor=row<DayItem>('SELECT * FROM day_items WHERE id=?',p.placement.before_id);
          if(!p.day_id||!anchor||anchor.day_id!==p.day_id||anchor.idea_id===idea.id)throw new HttpError('Choose a position in the destination day.');
          requireActiveIdea(anchor.idea_id);
        }
      }
      if(p.expected!==undefined&&(p.expected?.day_id!==(prior?.day_id||undefined)||p.expected?.timing!==(prior?.timing??undefined))&&!(p.expected===null&&!prior))throw new HttpError('This stop moved while you were editing. Close and reopen it to see the latest plan.',409);
      if(p.new_day&&(p.day_id||p.direction))throw new HttpError('Choose an existing day or create one.');
      if(p.new_day){const result=mutateCore(user,{action:'addDay',data:{trip_id:idea.trip_id,...p.new_day}});p.day_id=String(result.dayId);}
      if(p.day_id){const day=row<Day>('SELECT * FROM trip_days WHERE id=?',p.day_id);if(!day||day.trip_id!==idea.trip_id)throw new HttpError('Choose a day from this trip.');}
      db().transaction(()=>{
        if(!p.day_id)db().prepare('DELETE FROM day_items WHERE idea_id=?').run(idea.id);
        else if(p.direction){
          const all=rows<DayItem&{category:string}>("SELECT di.*,i.category FROM day_items di JOIN ideas i ON i.id=di.idea_id WHERE di.day_id=? AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=di.idea_id AND r.response='pass') ORDER BY di.position,di.id",p.day_id);
          const a=all.findIndex(i=>i.idea_id===idea.id),step=p.direction==='up'?-1:1;let b=a+step;
          if(p.map_only)while(b>=0&&b<all.length&&!isMapIdea(all[b]))b+=step;
          if(a>=0&&b>=0&&b<all.length&&(!p.map_only||isMapIdea(all[a]))){[all[a],all[b]]=[all[b],all[a]];all.forEach((item,index)=>db().prepare('UPDATE day_items SET position=? WHERE id=?').run(index+1,item.id));}
        }else{
          const n=row<{n:number}>('SELECT COALESCE(MAX(position),0)+1 n FROM day_items WHERE day_id=?',p.day_id)!.n;
          const existing=row<DayItem>('SELECT * FROM day_items WHERE idea_id=?',idea.id);
          db().prepare('INSERT INTO day_items (id,day_id,idea_id,timing,position) VALUES (?,?,?,?,?) ON CONFLICT(idea_id) DO UPDATE SET day_id=excluded.day_id,timing=excluded.timing,position=excluded.position').run(randomUUID(),p.day_id,idea.id,p.timing??existing?.timing??'',existing?.day_id===p.day_id?existing.position:n);
        }
        if(p.placement&&p.day_id){
          const all=rows<DayItem>('SELECT * FROM day_items WHERE day_id=? ORDER BY position,id',p.day_id),moved=all.find(i=>i.idea_id===idea.id)!;
          const ordered=all.filter(i=>i.idea_id!==idea.id),index=p.placement.before_id?ordered.findIndex(i=>i.id===p.placement!.before_id):ordered.length;
          ordered.splice(index,0,moved);
          ordered.forEach((item,index)=>db().prepare('UPDATE day_items SET position=? WHERE id=?').run(index+1,item.id));
        }
        changed(idea.trip_id);
      })();return {dayId:p.day_id,...(p.placement?{revision:getTrip(idea.trip_id).revision}:{})};
    }
    case 'linkPlace':{
      const p=parse(z.object({id,revision:z.number().int(),place_id:z.string().nullable(),pin_kind:z.enum(['area','place']).default('place')}),v),idea=getIdea(p.id);
      if(idea.revision!==p.revision)throw new HttpError('This idea changed. Reopen it before changing the location.',409);
      const details=JSON.parse(idea.details as unknown as string);if(p.place_id)details._placeId=validPlaceId(p.place_id);else delete details._placeId;
      if(p.place_id&&p.pin_kind==='area')details._pinKind='area';else delete details._pinKind;
      db().prepare('UPDATE ideas SET details=?,revision=revision+1,updated_at=? WHERE id=?').run(JSON.stringify(details),now(),idea.id);changed(idea.trip_id);return {};
    }
    case 'createJob':{
      if(!process.env.GEMINI_API_KEY)throw new HttpError('The scout is not connected yet. You can keep planning together.');
      const p=parse(z.object({trip_id:id,kind:z.enum(['extract','similar','research','compare','day']),brief:text(4000).min(1),selected_ids:z.array(id).max(20).default([]),parent_id:id.optional(),capture:ideaFields.optional(),scout:z.object({category:z.enum(['all','stay','flight','activity','tour','hike','food','other']),area:text(200),origin:text(200).optional(),near:z.object({lat:z.number().min(-90).max(90),lng:z.number().min(-180).max(180)}).optional()}).optional(),planning:z.object({day_id:id.nullable(),title:text(120),date,draft:dayDraftSchema.optional()}).optional(),dining:z.object({area:text(200).min(1),day_id:id.optional(),idea_id:id.optional(),near:z.object({lat:z.number().min(-90).max(90),lng:z.number().min(-180).max(180)}).optional()}).optional()}),v);
      const state=appState(user,p.trip_id);let selected=state.ideas.filter(i=>p.selected_ids.includes(i.id));if(selected.length!==new Set(p.selected_ids).size)throw new HttpError('Selected ideas must belong to this trip.');
      selected.forEach(i=>requireActiveIdea(i.id));
      if(p.dining?.idea_id)requireActiveIdea(p.dining.idea_id);
      if(p.capture&&(p.kind!=='research'||p.selected_ids.length||p.planning||p.dining||p.scout))throw new HttpError('Use this request to fill in one new idea.');
      if(p.scout){
        if(!['research','compare'].includes(p.kind)||p.planning||p.dining)throw new HttpError('Use Scout to find or compare ideas.');
        if(p.scout.category!=='all'&&selected.some(i=>i.category!==p.scout!.category))throw new HttpError('Choose saved ideas of this type.');
        p.selected_ids=scoutSelection(state.ideas,p.scout.category,p.selected_ids);
        selected=selected.filter(i=>p.selected_ids.includes(i.id));
        if(p.kind!=='compare'&&!p.scout.area)throw new HttpError('Add a town, region, or destination.');
        if(p.kind!=='compare'&&p.scout.category==='flight'&&!p.scout.origin)throw new HttpError('Add the city or airport you are flying from.');
        if(p.scout.category!=='flight')delete p.scout.origin;
        if(p.scout.category!=='food')delete p.scout.near;
        if(p.scout.category==='food'&&p.kind==='research')p.dining={area:p.scout.area,...(p.scout.near?{near:p.scout.near}:{})};
      }
      if(p.kind==='extract'&&selected.length!==1)throw new HttpError('Choose one saved idea to fill in.');
      if(p.kind==='compare'&&(selected.length<2||selected.length>4||new Set(selected.map(i=>i.category)).size!==1))throw new HttpError('Choose two to four ideas of the same type to compare.');
      if(p.kind==='similar'&&!selected.length)throw new HttpError('Choose at least one idea for inspiration.');
      if(p.parent_id&&!row<Job>('SELECT id FROM ai_jobs WHERE id=? AND trip_id=?',p.parent_id,p.trip_id))throw new HttpError('Research context was not found.');
      if(p.dining&&(p.kind!=='research'||p.planning))throw new HttpError('Use a restaurant request for places to eat.');
      if(p.dining?.day_id&&!state.days.some(d=>d.id===p.dining!.day_id))throw new HttpError('Choose a day from this trip.');
      if(p.dining?.idea_id&&!state.ideas.some(i=>i.id===p.dining!.idea_id))throw new HttpError('Choose an idea from this trip.');
      if(p.planning){
        if(p.kind!=='day')throw new HttpError('Day planning needs a day request.');
        if(p.planning.day_id&&!state.days.some(d=>d.id===p.planning!.day_id))throw new HttpError('Choose a day from this trip.');
        if(p.planning.draft){
          if(!p.parent_id)throw new HttpError('Choose the draft to refine.');
          const parent=planningJob(p.parent_id);if(parent.trip_id!==p.trip_id||parent.planning.day_id!==p.planning.day_id)throw new HttpError('Choose a draft for this day.');
          validateDraft(parent,p.planning.draft,false);
        }
      }
      const captureKey=JSON.stringify(p.capture||null);
      const duplicate=!p.planning&&!p.dining&&row<{id:string}>('SELECT id FROM ai_jobs WHERE trip_id=? AND kind=? AND brief=? AND selected_ids=? AND status IN (\'queued\',\'researching\') AND COALESCE(json_extract(context,\'$.travelStyle.version\'),0)=? AND COALESCE(json_extract(context,\'$.capture\'),\'null\')=? AND (?=\'null\' OR user_id=?) AND COALESCE(json_extract(context,\'$.scout\'),\'null\')=?',p.trip_id,p.kind,p.brief,JSON.stringify(p.selected_ids),state.travelStyle.version,captureKey,captureKey,user.id,JSON.stringify(p.scout||null));if(duplicate)return {jobId:duplicate.id};
      const jobId=randomUUID();
      const context={scout:p.scout,capture:p.capture,travelStyle:state.travelStyle,trip:state.trip,people:state.people.map(({id,name})=>({id,name})),...scoutContext(state),parent:p.parent_id?{...state.jobs.find(j=>j.id===p.parent_id),candidates:state.candidates.filter(c=>c.job_id===p.parent_id&&!passedCandidateIdea(c,state.ideas))}:null,...(p.planning?{planning:{...p.planning,draft:undefined,version:1},refiningDraft:p.planning.draft}:{} )};
      db().prepare('INSERT INTO ai_jobs (id,trip_id,user_id,kind,brief,selected_ids,parent_id,trip_revision,context,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,\'queued\',?,?)').run(jobId,p.trip_id,user.id,p.kind,p.brief,JSON.stringify(p.selected_ids),p.parent_id||null,state.trip!.revision,JSON.stringify({...context,...(p.dining?{dining:p.dining,previousRestaurants:state.candidates.filter(c=>c.category==='food').slice(-60).map(c=>({title:c.title,location:c.location}))}:{})}),now(),now());return {jobId};
    }
    case 'cancelJob':{
      const p=parse(z.object({id}),v);ownedEntity('ai_jobs',p.id);db().prepare("UPDATE ai_jobs SET status='cancelled',updated_at=? WHERE id=? AND status IN ('queued','researching')").run(now(),p.id);return {};
    }
    case 'retryJob':{
      const p=parse(z.object({id}),v);const j=row<{trip_id:string;kind:string;selected_ids:string;context:string}>('SELECT trip_id,kind,selected_ids,context FROM ai_jobs WHERE id=? AND status IN (\'failed\',\'cancelled\')',p.id);if(!j)throw new HttpError('This request cannot be retried.');
      const state=appState(user,j.trip_id),context=JSON.parse(j.context);let selectedIds=JSON.parse(j.selected_ids) as string[];selectedIds.forEach(requireActiveIdea);
      if(context.scout){
        selectedIds=scoutSelection(state.ideas,context.scout.category,selectedIds);
        const selected=state.ideas.filter(i=>selectedIds.includes(i.id));
        if(j.kind==='compare'&&(selected.length<2||selected.length>4||new Set(selected.map(i=>i.category)).size!==1))throw new HttpError('Choose two to four ideas of the same type to compare.');
      }
      if(context.dining?.idea_id)requireActiveIdea(context.dining.idea_id);
      db().prepare("UPDATE ai_jobs SET status='queued',error='',claimed_at=NULL,trip_revision=?,selected_ids=?,context=?,updated_at=? WHERE id=?").run(state.trip!.revision,JSON.stringify(selectedIds),JSON.stringify({...context,travelStyle:state.travelStyle,trip:state.trip,people:state.people.map(({id,name})=>({id,name})),...scoutContext(state)}),now(),p.id);return {};
    }
    case 'candidateStatus':{
      const p=parse(z.object({id,status:z.enum(['pending','dismissed'])}),v);ownedEntity('ai_candidates',p.id);db().prepare("UPDATE ai_candidates SET status=? WHERE id=? AND status!='accepted'").run(p.status,p.id);return {};
    }
    case 'acceptCandidate':{
      const p=parse(z.object({id,title:text(160).min(1).optional(),category:category.optional(),url:url.optional(),location:text(200).optional(),note:text(8000).optional(),details:z.record(z.string(),z.union([z.string().max(2000),z.number().finite(),z.null()])).optional(),target_revision:z.number().int().optional(),same_subject:z.boolean().optional(),confirm_changes:z.boolean().optional(),booked:z.boolean().optional(),day_id:id.optional(),new_day:z.object({title:text(120),date:date.default(null)}).optional(),timing:text(120).optional(),reaction:z.object({response:z.literal('love').nullable()}).optional(),priority:z.boolean().optional()}),v);
      if(p.day_id&&p.new_day)throw new HttpError('Choose an existing day or create one.');
      if(p.timing!==undefined&&!p.day_id&&!p.new_day)throw new HttpError('Choose a day for this time.');
      if(p.day_id){const candidate=row<Candidate>('SELECT * FROM ai_candidates WHERE id=?',p.id),day=row<Day>('SELECT * FROM trip_days WHERE id=?',p.day_id);if(!candidate||!day||day.trip_id!==candidate.trip_id)throw new HttpError('Choose a day from this trip.');}
      const result=acceptCandidate(user,p.id,p);
      const ideaId=String(result.ideaId);let dayId=p.day_id;
      if(p.day_id||p.new_day){const prior=row<DayItem>('SELECT * FROM day_items WHERE idea_id=?',ideaId);if(prior&&(p.new_day||prior.day_id!==p.day_id))throw new HttpError('This idea already has a day. Open it to move it.',409);if(!prior){if(getIdea(ideaId).booked)throw new HttpError('Open this booked idea to review its day.');const scheduled=mutateCore(user,{action:'schedule',data:{idea_id:ideaId,day_id:p.day_id||null,new_day:p.new_day,timing:p.timing,expected:null}});dayId=String(scheduled.dayId);}}
      if(p.reaction)mutateCore(user,{action:'reaction',data:{idea_id:ideaId,response:p.reaction.response}});
      if(p.priority!==undefined)mutateCore(user,{action:'priority',data:{idea_id:ideaId,enabled:p.priority}});
      return {...result,...(dayId?{dayId}:{})};
    }
    case 'saveDayDraft':{
      const p=parse(z.object({job_id:id,version:z.number().int(),draft:dayDraftSchema}),v),job=planningJob(p.job_id);
      if(job.planning.applied_day_id)throw new HttpError('This draft is already in your plan. Edit the day there.',409);
      if(job.planning.version!==p.version)throw new HttpError('This draft changed. Close and reopen it to see the latest version.',409);
      validateDraft(job,p.draft,false);job.planning.draft=p.draft;job.planning.version++;savePlanning(job);return {version:job.planning.version};
    }
    case 'dismissDayDraft':{
      const p=parse(z.object({job_id:id,dismissed:z.boolean()}),v),job=planningJob(p.job_id,false);
      job.planning.dismissed=p.dismissed;savePlanning(job);return {};
    }
    case 'applyDayDraft':{
      const p=parse(z.object({job_id:id,version:z.number().int(),draft:dayDraftSchema,confirm_revision:z.number().int().optional()}),v),job=planningJob(p.job_id);
      if(job.planning.applied_day_id)return {dayId:job.planning.applied_day_id};
      if(job.planning.version!==p.version)throw new HttpError('This draft changed. Close and reopen it to see the latest version.',409);
      const current=appState(user,job.trip_id);
      if(planChanged(JSON.parse(job.context),{...current,ideas:current.ideas.filter(i=>!isPassed(i))},job.planning.day_id)&&p.confirm_revision!==current.trip!.revision)throw new HttpError('The plan changed. Compare this draft with the current day, then save the reviewed changes.',409);
      const resolved=validateDraft(job,p.draft);
      const days=rows<Day>('SELECT * FROM trip_days WHERE trip_id=? ORDER BY position,id',job.trip_id);
      let dayId=job.planning.day_id;
      if(!dayId){dayId=randomUUID();const n=row<{n:number}>('SELECT COALESCE(MAX(position),0)+1 n FROM trip_days WHERE trip_id=?',job.trip_id)!.n;db().prepare('INSERT INTO trip_days VALUES (?,?,?,?,?)').run(dayId,job.trip_id,p.draft.title,p.draft.date,n);}
      else db().prepare('UPDATE trip_days SET title=?,date=? WHERE id=?').run(p.draft.title,p.draft.date,dayId);
      saveDayOrder(positionDatedDay(days,{id:dayId,trip_id:job.trip_id,title:p.draft.title,date:p.draft.date,position:days.length+1}));
      const previous=rows<DayItem>('SELECT * FROM day_items WHERE day_id=?',dayId);
      db().prepare("DELETE FROM day_items WHERE day_id=? AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=day_items.idea_id AND r.response='pass')").run(dayId);
      resolved.forEach(({stop,ideaId},index)=>{
        if(!ideaId)ideaId=String(acceptCandidate(user,stop.candidate_id!,{title:stop.title,same_subject:stop.same_subject}).ideaId);
        else if(stop.candidate_id)acceptCandidate(user,stop.candidate_id!,{});
        const old=previous.find(item=>item.idea_id===ideaId);
        db().prepare('INSERT INTO day_items VALUES (?,?,?,?,?)').run(old?.id||randomUUID(),dayId,ideaId,stop.timing,index+1);
      });
      job.planning.draft=p.draft;job.planning.applied_day_id=dayId;job.planning.version++;savePlanning(job);changed(job.trip_id);return {dayId};
    }
    case 'applyDay':{
      const p=parse(z.object({job_id:id,day_id:id,revision:z.number().int(),candidate_ids:z.array(id).min(1).max(4)}),v);
      return db().transaction(()=>{
        const job=row<Job & {context:string}>('SELECT * FROM ai_jobs WHERE id=?',p.job_id);if(!job||job.kind!=='day'||job.status!=='ready')throw new HttpError('Choose a completed day proposal.');
        const trip=getTrip(job.trip_id);if(trip.revision!==p.revision)throw new HttpError('The trip changed while you were reviewing it. Reopen the proposal to see the latest plan.',409);
        if(trip.revision!==job.trip_revision&&planChanged(JSON.parse(job.context),appState(user,trip.id),p.day_id))throw new HttpError('The trip changed since this proposal. Review the current day or save these ideas individually.',409);
        const day=row<Day>('SELECT * FROM trip_days WHERE id=? AND trip_id=?',p.day_id,trip.id);if(!day)throw new HttpError('Choose a day from this trip.');
        for(const cid of p.candidate_ids){const c=row<Candidate>('SELECT * FROM ai_candidates WHERE id=? AND job_id=?',cid,job.id);if(!c)throw new HttpError('Selected stops must come from this proposal.');}
        const n=row<{n:number}>('SELECT COALESCE(MAX(position),0) n FROM day_items WHERE day_id=?',day.id)!.n;
        let added=0;
        for(const cid of [...new Set(p.candidate_ids)]){
          const result=acceptCandidate(user,cid,{});const ideaId=String(result.ideaId);const idea=getIdea(ideaId);
          if(idea.booked||row<DayItem>('SELECT id FROM day_items WHERE idea_id=?',ideaId))throw new HttpError('A selected stop is already scheduled or booked. Save it individually and review its existing place in the plan.',409);
          db().prepare('INSERT INTO day_items VALUES (?,?,?,?,?)').run(randomUUID(),day.id,ideaId,'',n+(++added));
        }changed(trip.id);return {added};
      })();
    }
    default:throw new HttpError('Unknown action.');
  }
}
function acceptCandidate(user:Person,candidateId:string,edit:{title?:string;category?:Idea['category'];url?:string;location?:string;note?:string;details?:Details;target_revision?:number;same_subject?:boolean;confirm_changes?:boolean;booked?:boolean}):Record<string,unknown>{
  const c=row<Candidate & {details:string;sources:string}>('SELECT * FROM ai_candidates WHERE id=?',candidateId);if(!c)throw new HttpError('Suggestion not found.',404);getTrip(c.trip_id);
  for(const ideaId of [c.idea_id,c.existing_idea_id,c.target_idea_id])if(ideaId)requireActiveIdea(ideaId);
  if(c.status==='accepted')return {ideaId:c.idea_id};
  if(c.status==='dismissed')throw new HttpError('Undo dismissal before adding this idea.');
  const originalDetails=JSON.parse(c.details) as Details;
  const editedSubject={title:edit.title??c.title,category:edit.category??c.category,url:edit.url??c.url,location:edit.location??c.location};
  const subjectEdited=!c.target_idea_id&&!c.existing_idea_id&&suggestionSubjectEdited(c,editedSubject);
  if(subjectEdited&&edit.same_subject===undefined)throw new HttpError('Confirm whether this is still the same place.');
  const differentSubject=subjectEdited&&edit.same_subject===false;
  if(differentSubject)edit={...edit,details:differentSubjectDetails({...c,details:originalDetails},edit.details),url:edit.url===undefined||edit.url===c.url?'':edit.url,note:edit.note===undefined||edit.note===c.reason?'':edit.note};
  const tips=Boolean(c.target_idea_id&&c.category==='food'&&hasRestaurantTips(originalDetails));
  const activityUpdate=Boolean(c.target_idea_id&&supportsActivityTips(c.category)&&originalDetails._activityTipsVersion==='1');
  const candidateDetails=tips?restaurantTipsOnly(edit.details||originalDetails):{...edit.details||originalDetails};
  if(c.target_idea_id)for(const key of Object.keys(candidateDetails))if(key.startsWith('_'))delete candidateDetails[key];
  if(tips&&!restaurantTipFields(candidateDetails).length)throw new HttpError('There are no tips to save. Ask Scout again.');delete candidateDetails.planTime;delete candidateDetails.beforeBookedIdeaId;
  const title=edit.title||c.title,details=normalizeDetails({...candidateDetails,...(differentSubject?{_candidateSubjectChanged:'1'}:tips?{_restaurantTipsVersion:'1',_restaurantTipsCheckedAt:c.evidence_date,_restaurantTipsNotes:c.gaps||''}:{evidenceDate:c.evidence_date,...(activityUpdate?{_activityTipsVersion:'1',evidenceNotes:c.gaps||''}:c.gaps?{evidenceNotes:c.gaps}:{})})});let ideaId:string;
  const reference=c as typeof c & {existing_idea_id:string|null;target_revision:number|null};
  if(reference.existing_idea_id){
    const existing=getIdea(reference.existing_idea_id);if(existing.trip_id!==c.trip_id)throw new HttpError('This idea belongs to a different trip.');
    ideaId=existing.id;
  }else if(c.target_idea_id){
    const target=getIdea(c.target_idea_id);if(target.trip_id!==c.trip_id)throw new HttpError('Suggestion and idea belong to different trips.');
    if(edit.target_revision!==target.revision)throw new HttpError('This idea changed while you were reviewing it. Reopen the details to see the latest version.',409);
    const job=row<{context:string}>('SELECT context FROM ai_jobs WHERE id=?',c.job_id);
    const base=job?JSON.parse(job.context).ideas?.find((i:Idea)=>i.id===target.id) as Idea|undefined:undefined;
    const latest={...target,details:JSON.parse(target.details as unknown as string)};
    if(base){
      if(suggestionSubjectEdited(base,latest)||base.booked!==latest.booked)throw new HttpError('The place or its booking changed since this preview. Keep the current idea and discard these old suggested details.',409);
      if(!sameValue(proposalIdea(base),proposalIdea(latest))&&!edit.confirm_changes)throw new HttpError('Saved details changed. Review them before saving.',409,'DETAILS_CHANGED');
    }else if(reference.target_revision!==target.revision)throw new HttpError('The original idea changed since this preview and has no comparison snapshot. Keep its current details.',409);
    ideaId=target.id;const previous=JSON.parse(target.details as unknown as string) as Details;
    if(tips)for(const [key] of restaurantTipFields(previous))delete previous[key];
    if(activityUpdate)for(const [key] of activityTipFields(previous))delete previous[key];
    const merged={...previous,...details};
    if(mapIdentityChanged({...target,details:previous},{...target,title,details:merged}))clearMapMatch(merged);
    db().prepare('UPDATE ideas SET title=?,details=?,sources=?,enriched=1,revision=revision+1,updated_at=? WHERE id=?').run(title,JSON.stringify(merged),c.sources,now(),ideaId);
  }else{
    const job=row<{kind:string;selected_ids:string;context:string}>('SELECT kind,selected_ids,context FROM ai_jobs WHERE id=?',c.job_id);
    const capture=job?JSON.parse(job.context).capture as Idea|undefined:undefined;
    const original=job?.kind==='extract'?getIdea(JSON.parse(job.selected_ids)[0]):null;
    if(mapIdentityChanged({...c,details:originalDetails},{title,category:edit.category??c.category,url:edit.url??c.url,location:edit.location??c.location,details}))clearMapMatch(details);
    ideaId=randomUUID();db().prepare('INSERT INTO ideas (id,trip_id,title,category,url,location,note,details,sources,contributor_id,origin,enriched,candidate_id,booked,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(ideaId,c.trip_id,title,edit.category??c.category,edit.url??c.url,edit.location??c.location,edit.note??(original?'':capture?.note||c.reason),JSON.stringify(details),differentSubject?'[]':c.sources,original?.contributor_id||user.id,original||capture?'human':'ai',!differentSubject&&(original||capture)?1:0,c.id,edit.booked?1:0,now(),now());
  }
  db().prepare("UPDATE ai_candidates SET status='accepted',idea_id=? WHERE id=?").run(ideaId,c.id);attachCandidatePhoto(c.id,ideaId);changed(c.trip_id);return {ideaId};
}

function scheduleTransport(user:Person,ideaId:string,flight:Pick<FlightLeg,'departure'|'destination'>,expected:{day_id:string;timing:string}|null){
  if(!validLocalTime(flight.departure))throw new HttpError('Add a departure date and local time to update this journey in Plan.');
  const idea=getIdea(ideaId),date=flight.departure.slice(0,10);
  let day=row<Day>('SELECT * FROM trip_days WHERE trip_id=? AND date=? ORDER BY position,id LIMIT 1',idea.trip_id,date);
  if(!day){
    const dayId=String(mutateCore(user,{action:'addDay',data:{trip_id:idea.trip_id,title:`Travel to ${flight.destination}`.slice(0,120),date}}).dayId);
    day=row<Day>('SELECT * FROM trip_days WHERE id=?',dayId)!;
  }
  mutateCore(user,{action:'schedule',data:{idea_id:ideaId,day_id:day.id,timing:flight.departure.slice(11,16),expected}});
}

const dayDraftSchema=z.object({title:text(120),date,stops:z.array(z.object({same_subject:z.boolean().optional(),idea_id:id.optional(),candidate_id:id.optional(),title:text(160).min(1),timing:text(120)}).refine(s=>Boolean(s.idea_id)!==Boolean(s.candidate_id),'Choose an idea or a suggestion.')).max(40)});
type PlanJob=Job & {context:string;planning:Planning};
function planningJob(jobId:string,ready=true):PlanJob{
 const job=row<Job & {context:string}>('SELECT * FROM ai_jobs WHERE id=?',jobId);
 const planning=job&&JSON.parse(job.context).planning as Planning|undefined;
 if(!job||job.kind!=='day'||!planning||(ready&&job.status!=='ready'))throw new HttpError('Choose a completed day draft.');
 getTrip(job.trip_id);return {...job,planning};
}
function savePlanning(job:PlanJob){db().prepare('UPDATE ai_jobs SET context=?,updated_at=? WHERE id=?').run(JSON.stringify({...JSON.parse(job.context),planning:job.planning}),now(),job.id);}
function validateDraft(job:PlanJob,draft:DayDraft,checkSchedule=true){
 const seen=new Set<string>();
 const resolved=draft.stops.map(stop=>{
   const c=stop.candidate_id?row<Candidate>('SELECT * FROM ai_candidates WHERE id=? AND job_id=?',stop.candidate_id,job.id):undefined;
   if(stop.candidate_id&&(!c||c.status==='dismissed'||c.target_idea_id))throw new HttpError('Choose stops from this draft.');
   const ideaId=stop.idea_id||c?.existing_idea_id||c?.idea_id;
   const key=ideaId||stop.candidate_id!;if(seen.has(key))throw new HttpError('Each stop can appear only once in a day.');seen.add(key);
   if(ideaId){
     requireActiveIdea(ideaId);const idea=getIdea(ideaId);if(idea.trip_id!==job.trip_id)throw new HttpError('Choose ideas from this trip.');
     const scheduled=row<DayItem>('SELECT * FROM day_items WHERE idea_id=?',ideaId);
     if(checkSchedule&&scheduled&&scheduled.day_id!==job.planning.day_id)throw new HttpError('A stop is already on another day. Move it in Plan before asking Scout to use it.',409);
     if(checkSchedule&&idea.booked&&(!scheduled||scheduled.day_id!==job.planning.day_id||scheduled.timing!==stop.timing))throw new HttpError('Keep booked stops at their saved day and time.',409);
   }
   return {stop,ideaId};
 });
 if(checkSchedule&&job.planning.day_id){
   const day=row<Day>('SELECT * FROM trip_days WHERE id=? AND trip_id=?',job.planning.day_id,job.trip_id);if(!day)throw new HttpError('This day was not found.',404);
   const booked=rows<DayItem>("SELECT di.* FROM day_items di JOIN ideas i ON i.id=di.idea_id WHERE day_id=? AND i.booked=1 AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=i.id AND r.response='pass') ORDER BY di.position,di.id",day.id);
   if(booked.length&&(draft.date!==day.date||booked.some(b=>!resolved.some(r=>r.ideaId===b.idea_id))))throw new HttpError('Keep booked stops at their saved day and time.',409);
   const kept=resolved.filter(r=>booked.some(b=>b.idea_id===r.ideaId)).map(r=>r.ideaId);
   if(kept.some((id,index)=>id!==booked[index].idea_id))throw new HttpError('Keep booked stops in their saved order.',409);
 }
 return resolved;
}

function ownedEntity(table:'ai_jobs'|'ai_candidates',id:string){const entity=row<{trip_id:string}>(`SELECT trip_id FROM ${table} WHERE id=?`,id);if(!entity)throw new HttpError('This item was not found.',404);getTrip(entity.trip_id);}
