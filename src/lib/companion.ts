import {dayLabel} from './day-order';
import {isMember,requireTrip,tripPeople} from './access';
import { z } from 'zod';
import { db, maintenance } from './db';
import { HttpError } from './auth';
import { notificationCategories, type Preferences, type Guide, type Activity, type CompanionState } from './companion-types';
import type { Person } from './types';
const defaultGuide:Guide={mode:'new',step:0,reacted:false,added:false,reactionsSeen:false,starSeen:false,planSeen:false,scoutSeen:false,notificationsAsked:false,travelStyleAsked:false};
export function preferences(userId:string):Preferences{
 const r=db().prepare('SELECT * FROM companion_preferences WHERE user_id=?').get(userId) as Record<string,string>|undefined;
 return r?{timezone:r.timezone,quietStart:r.quiet_start,quietEnd:r.quiet_end,categories:JSON.parse(r.categories),mutedTrips:JSON.parse(r.muted_trips),dismissedCards:JSON.parse(r.dismissed_cards),guide:{...defaultGuide,...JSON.parse(r.guide)}}:{timezone:'America/Vancouver',quietStart:'22:00',quietEnd:'08:00',categories:['ideas','comments','priorities','plan'],mutedTrips:[],dismissedCards:{},guide:{...defaultGuide}};
}
function ensure(userId:string){db().prepare('INSERT OR IGNORE INTO companion_preferences(user_id) VALUES (?)').run(userId);}
export function updateGuide(userId:string,patch:Partial<Guide>){ensure(userId);db().prepare('UPDATE companion_preferences SET guide=? WHERE user_id=?').run(JSON.stringify({...preferences(userId).guide,...patch}),userId);}
export function activityPage(userId:string,before=Number.MAX_SAFE_INTEGER){
 const activity=db().prepare(`SELECT a.id,a.trip_id,t.title trip_title,a.actor_id,u.name actor_name,a.kind,a.entity_id,a.title,a.detail,a.created_at,a.updated_at,a.read_at,
 (SELECT id FROM media WHERE idea_id=a.entity_id LIMIT 1) media_id FROM activity a JOIN trips t ON t.id=a.trip_id LEFT JOIN user u ON u.id=a.actor_id
 WHERE a.recipient_id=? AND EXISTS(SELECT 1 FROM trip_members m WHERE m.trip_id=a.trip_id AND m.user_id=a.recipient_id) AND a.updated_at<? ORDER BY a.updated_at DESC,a.id DESC LIMIT 201`).all(userId,before) as Activity[];
 return {items:activity.slice(0,200),hasMore:activity.length>200};
}
export function companionState(userId:string):CompanionState{
 const page=activityPage(userId);
 return {activity:page.items,activityMore:page.hasMore,unread:(db().prepare('SELECT count(*) n FROM activity a WHERE recipient_id=? AND read_at IS NULL AND EXISTS(SELECT 1 FROM trip_members m WHERE m.trip_id=a.trip_id AND m.user_id=a.recipient_id)').get(userId) as {n:number}).n,preferences:preferences(userId)};
}
const time=z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
function parsed<T>(schema:z.ZodType<T>,data:unknown):T{const p=schema.safeParse(data);if(!p.success)throw new HttpError('Check these settings and try again.');return p.data;}
export const companionActions=new Set(['preferences','guide','readActivity','dismissActivity']);
export function companionMutate(user:Person,action:string,data:unknown){
 if(maintenance())throw new HttpError('A backup is in progress. Try again shortly.',503);
 return db().transaction(()=>{
 ensure(user.id);
 if(action==='preferences'){
  const p=parsed(z.object({timezone:z.string().max(100),quietStart:time,quietEnd:time,categories:z.array(z.enum(notificationCategories)).max(7),mutedTrips:z.array(z.string().max(80)).max(100)}),data);
  try{new Intl.DateTimeFormat('en',{timeZone:p.timezone})}catch{throw new HttpError('Choose a valid time zone.');}
  for(const id of p.mutedTrips)requireTrip(id,user);
  db().prepare('UPDATE companion_preferences SET timezone=?,quiet_start=?,quiet_end=?,categories=?,muted_trips=? WHERE user_id=?').run(p.timezone,p.quietStart,p.quietEnd,JSON.stringify([...new Set(p.categories)]),JSON.stringify(p.mutedTrips),user.id);
 }else if(action==='guide'){
  // Completion flags for contributions are written by successful mutations, never by opening forms.
  const p=parsed(z.object({mode:z.enum(['active','paused','done']).optional(),step:z.number().int().min(0).max(2).optional(),reactionsSeen:z.literal(true).optional(),starSeen:z.literal(true).optional(),planSeen:z.literal(true).optional(),scoutSeen:z.literal(true).optional(),notificationsAsked:z.literal(true).optional(),travelStyleAsked:z.literal(true).optional()}),data);updateGuide(user.id,p);
 }else if(action==='readActivity'){
  const p=parsed(z.object({items:z.array(z.object({id:z.number().int().positive(),version:z.number().int().nonnegative()})).max(200).optional(),through:z.number().int().nonnegative().optional()}),data);
  if(p.through!==undefined)db().prepare('UPDATE activity SET read_at=? WHERE recipient_id=? AND updated_at<=? AND read_at IS NULL').run(Date.now(),user.id,p.through);
  for(const item of p.items||[])db().prepare('UPDATE activity SET read_at=? WHERE id=? AND recipient_id=? AND updated_at<=?').run(Date.now(),item.id,user.id,item.version);
 }else if(action==='dismissActivity'){
  const p=parsed(z.object({tripId:z.string().min(1).max(80),through:z.number().int().nonnegative()}),data);
  requireTrip(p.tripId,user);const latest=(db().prepare('SELECT COALESCE(MAX(updated_at),0) n FROM activity WHERE trip_id=? AND recipient_id=?').get(p.tripId,user.id) as {n:number}).n;
  const cards=preferences(user.id).dismissedCards;cards[p.tripId]=Math.max(cards[p.tripId]||0,Math.min(p.through,latest));db().prepare('UPDATE companion_preferences SET dismissed_cards=? WHERE user_id=?').run(JSON.stringify(cards),user.id);
 }
 return {};
 })();
}
type Event={tripId:string;actorId:string|null;kind:string;entityId:string;title:string;detail?:string;recipientId?:string;baseline?:string;latest?:string};
export function recordActivity(e:Event){
 const recipients=e.recipientId?[{id:e.recipientId}]:tripPeople(e.tripId).filter(p=>p.id!==e.actorId);
 for(const recipient of recipients){
  if(!isMember(recipient.id,e.tripId))continue;
  const stamp=Math.max(Date.now(),((db().prepare('SELECT COALESCE(MAX(updated_at),0) n FROM activity').get() as {n:number}).n)+1);
  const previous=db().prepare('SELECT * FROM activity WHERE recipient_id=? AND actor_id IS ? AND trip_id=? AND entity_id=? AND created_at>? AND push_done=0 ORDER BY id DESC LIMIT 1').get(recipient.id,e.actorId,e.tripId,e.entityId,stamp-60_000) as {id:number;kind:string;baseline:string;read_at:number|null}|undefined;
  const reactionKinds=['reaction','must','both'];
  const merge=previous&&((reactionKinds.includes(previous.kind)&&reactionKinds.includes(e.kind))||(['idea','edit','photo'].includes(previous.kind)&&['edit','photo'].includes(e.kind)));
  if(merge){
   if(reactionKinds.includes(e.kind)&&previous.baseline===e.latest){db().prepare('DELETE FROM activity WHERE id=?').run(previous.id);continue;}
   db().prepare('UPDATE activity SET kind=?,title=?,detail=?,latest=?,updated_at=?,read_at=NULL WHERE id=?').run(previous.kind==='idea'?'idea':e.kind,e.title,e.detail||'',e.latest||'',stamp,previous.id);
  }else db().prepare('INSERT INTO activity(trip_id,actor_id,recipient_id,kind,entity_id,title,detail,baseline,latest,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(e.tripId,e.actorId,recipient.id,e.kind,e.entityId,e.title,e.detail||'',e.baseline||'',e.latest||'',stamp,stamp);
 }
}
// Snapshot only the affected trip, inside the mutation transaction.
type Row=Record<string,string|number|null>;
const contentTables=['trips','ideas','reactions','comments','trip_days','day_items'] as const;
export function captureContent(tripId?:string){
 const empty=():Record<typeof contentTables[number],Row[]>=>({trips:[],ideas:[],reactions:[],comments:[],trip_days:[],day_items:[]});
 if(!tripId)return empty();
 requireTrip(tripId);
 const queries={trips:'SELECT * FROM trips WHERE id=?',ideas:'SELECT * FROM ideas WHERE trip_id=?',
  reactions:'SELECT r.* FROM reactions r JOIN ideas i ON i.id=r.idea_id WHERE i.trip_id=?',
  comments:'SELECT c.* FROM comments c JOIN ideas i ON i.id=c.idea_id WHERE i.trip_id=?',
  trip_days:'SELECT * FROM trip_days WHERE trip_id=?',
  day_items:'SELECT di.* FROM day_items di JOIN trip_days d ON d.id=di.day_id WHERE d.trip_id=?'};
 return Object.fromEntries(contentTables.map(t=>[t,db().prepare(queries[t]).all(tripId)])) as ReturnType<typeof empty>;
}
export function recordContentChanges(user:Person,before:ReturnType<typeof captureContent>,after:ReturnType<typeof captureContent>,daySetupTripId?:string){
 const index=(rows:Row[],key='id')=>new Map(rows.map(row=>[row[key],row]));
 const oldTrips=index(before.trips),oldIdeas=index(before.ideas),ideas=index(after.ideas),oldComments=index(before.comments),oldDays=index(before.trip_days),oldItems=index(before.day_items,'idea_id'),newItems=index(after.day_items,'idea_id');
 const group=(rows:Row[])=>{const groups=new Map<Row['idea_id'],Row[]>();for(const row of rows){const group=groups.get(row.idea_id)||[];group.push(row);groups.set(row.idea_id,group);}return groups;};
 const oldReactions=group(before.reactions),newReactions=group(after.reactions);
 const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
 const fields=(r:Row,keys:string[])=>keys.map(k=>r[k]);
 const event=(tripId:unknown,kind:string,entityId:unknown,title:unknown,detail='')=>recordActivity({tripId:String(tripId),actorId:user.id,kind,entityId:String(entityId),title:String(title),detail});
 for(const t of after.trips){const old=oldTrips.get(t.id);if(!old||!equal(fields(old,['title','destination','description','start_date','end_date','archived']),fields(t,['title','destination','description','start_date','end_date','archived'])))event(t.id,'trip',t.id,t.title);}
 for(const i of after.ideas){
  const old=oldIdeas.get(i.id);
  if(!old){event(i.trip_id,'idea',i.id,i.title);updateGuide(user.id,{added:true});}
  else if(!equal(fields(old,['title','category','url','location','note','details','booked','sources']),fields(i,['title','category','url','location','note','details','booked','sources'])))event(i.trip_id,old.booked!==i.booked?'booking':'edit',i.id,i.title,old.booked!==i.booked?(i.booked?'recorded a booking for':'removed the booking from'):'');
 }
 for(const c of after.comments.filter(c=>!oldComments.has(c.id))){const i=ideas.get(c.idea_id)!;event(i.trip_id,'comment',i.id,i.title);}
 // Compare shared priority once per idea, alongside only the actor's response.
 for(const id of new Set([...before.reactions,...after.reactions].map(r=>r.idea_id))){
  const previous=oldReactions.get(id)||[],current=newReactions.get(id)||[];
  const baseline={response:previous.find(r=>r.user_id===user.id)?.response||null,must_do:previous.some(r=>r.must_do)?1:0};
  const latest={response:current.find(r=>r.user_id===user.id)?.response||null,must_do:current.some(r=>r.must_do)?1:0};
  if(equal(baseline,latest))continue;
  const i=ideas.get(id);if(!i)continue;
  const people=tripPeople(String(i.trip_id));
  const both=people.length===2&&people.every(p=>current.some(r=>r.user_id===p.id&&r.response==='love'));
  const wasBoth=people.length===2&&people.every(p=>previous.some(r=>r.user_id===p.id&&r.response==='love'));
  const priorityChanged=baseline.must_do!==latest.must_do;
  const kind=priorityChanged?'must':both&&!wasBoth?'both':'reaction';
  const detail=priorityChanged?(latest.must_do?'made a priority of':'removed priority from'):latest.response==='love'?'loves':latest.response==='interested'?'is interested in':latest.response==='pass'?'would pass on':'cleared a reaction to';
  recordActivity({tripId:String(i.trip_id),actorId:user.id,kind,entityId:String(i.id),title:String(i.title),detail,baseline:JSON.stringify(baseline),latest:JSON.stringify(latest)});
  if(priorityChanged&&latest.must_do)updateGuide(user.id,{starSeen:true});
  if(latest.response!==baseline.response&&latest.response)updateGuide(user.id,{reacted:true});
 }
 if(daySetupTripId){
  const added=after.trip_days.filter(d=>d.trip_id===daySetupTripId&&!oldDays.has(d.id));
  if(added.length)event(daySetupTripId,'day',added[0].id,`${added.length} ${added.length===1?'day':'days'}`,'set up');
 }
 for(const d of after.trip_days){if(d.trip_id===daySetupTripId)continue;const old=oldDays.get(d.id);if(!equal(old,d))event(d.trip_id,'day',d.id,dayLabel({title:String(d.title),date:d.date?String(d.date):null,position:Number(d.position)}),old?'updated':'added a day:');}
 const ids=new Set([...before.day_items,...after.day_items].map(x=>x.idea_id));
 for(const id of ids){const old=oldItems.get(id),next=newItems.get(id);if(equal(old,next))continue;const i=ideas.get(id)!;event(i.trip_id,'schedule',i.id,i.title,next?'changed the plan for':'unscheduled');}
}
