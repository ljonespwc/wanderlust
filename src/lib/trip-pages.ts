import {randomBytes} from 'node:crypto';
import {z} from 'zod';
import {db,now} from './db';
import {requireOwner} from './access';
import {checkWritable} from './accounts';
import {HttpError} from './errors';
import {validDate,validLocalTime} from './bookings';
import {emptyTripPageOptions,projectTripPage,pagePhotos,pageCount,type PageIdea,type PagePhoto,type TripPageSource,type TripPageOptions} from './trip-page-view';
import {isTransportCategory,type Person,type Category} from './types';

const ids=z.array(z.string().min(1).max(80)).max(2000).transform(a=>[...new Set(a)]);
export const pageOptionsSchema=z.object({mode:z.enum(['plan','highlights']),showDates:z.boolean(),showPhotos:z.boolean().default(false),includeStays:z.boolean(),includeFlights:z.boolean(),excludedIdeas:ids,excludedDays:ids,selectedIdeas:ids,sharedBy:z.string().trim().max(120).default(''),intro:z.string().trim().max(500),captions:z.record(z.string().min(1).max(80),z.string().trim().max(300)).refine(v=>Object.keys(v).length<=2000).default({})}).strict();
type PageRow={trip_id:string;token:string;enabled:number;options:string;version:number;updated_at:string};
type RawIdea={id:string;title:string;category:Category;location:string;details:string;booked:number};
function range(start:unknown,end:unknown){
 if(typeof start!=='string'||!validDate(start))return '';
 const format=new Intl.DateTimeFormat('en',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}),from=new Date(start+'T12:00:00Z');
 return typeof end==='string'&&validDate(end)&&end>=start?format.formatRange(from,new Date(end+'T12:00:00Z')):format.format(from);
}
function sourceOrigin(value:string){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.origin:'';}catch{return '';}}
// A public page gets an explicit, small field list. It never receives appState,
// notes, comments, raw details, prices, confirmations, users or Scout context.
export function tripPageSource(tripId:string):TripPageSource{
 const trip=db().prepare('SELECT title,destination,start_date,end_date,cover_id,archived FROM trips WHERE id=?').get(tripId) as {title:string;destination:string;start_date:string|null;end_date:string|null;cover_id:string|null;archived:number}|undefined;
 if(!trip||trip.archived)throw new HttpError('This trip page is unavailable.',404);
 const photos=db().prepare('SELECT id,idea_id,source_url FROM media WHERE trip_id=? ORDER BY rowid').all(tripId) as {id:string;idea_id:string|null;source_url:string}[];
 const photo=(row:typeof photos[number]|undefined,d:Record<string,unknown>={}):PagePhoto|null=>row?{id:row.id,credit:typeof d.photoCredit==='string'?d.photoCredit.slice(0,300):'',source:sourceOrigin(row.source_url),license:row.id===d._photoLicenseMediaId&&typeof d._photoLicenseUrl==='string'&&/^https:\/\/creativecommons\.org\/licenses\/[a-z0-9./-]+$/i.test(d._photoLicenseUrl)?d._photoLicenseUrl:''}:null;
 const days=db().prepare('SELECT id,title,date FROM trip_days WHERE trip_id=? ORDER BY position,id').all(tripId) as {id:string;title:string;date:string|null}[];
 const items=db().prepare('SELECT di.day_id,di.idea_id FROM day_items di JOIN trip_days d ON d.id=di.day_id WHERE d.trip_id=? ORDER BY di.position,di.id').all(tripId) as {day_id:string;idea_id:string}[];
 const raw=db().prepare("SELECT id,title,category,location,details,booked FROM ideas i WHERE trip_id=? AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=i.id AND r.response='pass') ORDER BY created_at,id").all(tripId) as RawIdea[];
 const ideas:PageIdea[]=raw.filter(i=>items.some(item=>item.idea_id===i.id)||(i.category==='stay'&&i.booked)).map(i=>{
  const d=JSON.parse(i.details) as Record<string,unknown>;
  const numericFact=(key:string,unit:string)=>typeof d[key]==='number'||typeof d[key]==='string'&&/^\d+(?:\.\d+)?(?:\s*(?:km|m|mi|ft|hours?|hrs?|minutes?|mins?))?$/.test(d[key] as string)?`${d[key]}${typeof d[key]==='number'?` ${unit}`:''}`:'';
  const facts=i.category==='hike'?[numericFact('distance','km'),numericFact('duration','hours')].filter(Boolean):[];
  return {id:i.id,title:i.title,category:i.category,location:i.category==='stay'||isTransportCategory(i.category)?'':i.location,photo:photo(photos.find(p=>p.idea_id===i.id&&p.id===d._photoId)||photos.find(p=>p.idea_id===i.id),d),facts,dates:i.category==='stay'?range(d.checkInDate,d.checkOutDate):'',...(i.category==='flight'?{flight:{origin:/^[A-Z]{3}$/.test(String(d.origin))?String(d.origin):'',destination:/^[A-Z]{3}$/.test(String(d.destination))?String(d.destination):'',number:/^[A-Z0-9 ]{2,12}$/i.test(String(d.flightNumber))?String(d.flightNumber):'',departure:validLocalTime(String(d.departure))?String(d.departure):'',arrival:validLocalTime(String(d.arrival))?String(d.arrival):''}}:{}),...(i.category==='train'?{train:{origin:String(d.origin||'').slice(0,120),destination:String(d.destination||'').slice(0,120),number:String(d.trainNumber||'').slice(0,120),departure:validLocalTime(String(d.departure))?String(d.departure):'',arrival:validLocalTime(String(d.arrival))?String(d.arrival):''}}:{})};
 });
 return {title:trip.title,destination:trip.destination,dates:range(trip.start_date,trip.end_date),cover:photo(photos.find(p=>p.id===trip.cover_id&&!p.idea_id)),ideas,days:days.map(d=>({...d,items:items.filter(i=>i.day_id===d.id&&ideas.some(idea=>idea.id===i.idea_id)).map(i=>i.idea_id)}))};
}
function row(tripId:string){return db().prepare('SELECT * FROM trip_pages WHERE trip_id=?').get(tripId) as PageRow|undefined;}
function savedOptions(value:string):TripPageOptions{return {...emptyTripPageOptions(),includeFlights:false,...JSON.parse(value)};}
function ownerResult(tripId:string,user:Person){const saved=row(tripId);return {version:saved?.version||0,enabled:Boolean(saved?.enabled),url:saved?.enabled?`${process.env.BETTER_AUTH_URL||'http://localhost:3226'}/trip/${saved.token}`:'',options:saved?savedOptions(saved.options):{...emptyTripPageOptions(),sharedBy:user.name.trim().slice(0,120)},source:tripPageSource(tripId)};}
export function tripPageSettings(user:Person,tripId:string){requireOwner(user,tripId);return ownerResult(tripId,user);}
export function changeTripPage(user:Person,tripId:string,version:number,action:'save'|'disable'|'replace',input?:unknown){
 requireOwner(user,tripId);
 return db().transaction(()=>{
  checkWritable();const prior=row(tripId);if((prior?.version||0)!==version)throw new HttpError('Sharing changed in another window. Load the latest settings before saving.',409);
  if(action!=='save'){
   if(!prior?.enabled)throw new HttpError('This trip page is not shared.');
   db().prepare('UPDATE trip_pages SET enabled=?,token=?,version=version+1,updated_at=? WHERE trip_id=?').run(action==='disable'?0:1,action==='replace'?randomBytes(32).toString('base64url'):prior.token,now(),tripId);
  }else{
   const parsed=pageOptionsSchema.safeParse(input);if(!parsed.success)throw new HttpError('Check the sharing choices and try again.');
   const options=parsed.data,source=tripPageSource(tripId);
   // References from an earlier plan can be retained, but never reference another trip.
   const ideaIds=new Set((db().prepare('SELECT id FROM ideas WHERE trip_id=?').all(tripId) as {id:string}[]).map(i=>i.id));
   const dayIds=new Set(source.days.map(d=>d.id));
   options.selectedIdeas=options.selectedIdeas.filter(id=>ideaIds.has(id));options.excludedIdeas=options.excludedIdeas.filter(id=>ideaIds.has(id));options.excludedDays=options.excludedDays.filter(id=>dayIds.has(id));
   options.captions=Object.fromEntries(Object.entries(options.captions).filter(([id,caption])=>ideaIds.has(id)&&caption));
   if(!pageCount(projectTripPage(source,options)))throw new HttpError('Choose at least one thing to share from your plan.');
   const token=prior?.enabled?prior.token:randomBytes(32).toString('base64url');
   db().prepare('INSERT INTO trip_pages(trip_id,token,enabled,options,version,updated_at) VALUES(?,?,1,?,?,?) ON CONFLICT(trip_id) DO UPDATE SET token=excluded.token,enabled=1,options=excluded.options,version=excluded.version,updated_at=excluded.updated_at').run(tripId,token,JSON.stringify(options),version+1,now());
  }
  return ownerResult(tripId,user);
 })();
}
export function publicTripPage(token:string){
 if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw new HttpError('This trip page is unavailable.',404);
 const saved=db().prepare('SELECT trip_id,options FROM trip_pages WHERE token=? AND enabled=1').get(token) as {trip_id:string;options:string}|undefined;
 if(!saved)throw new HttpError('This trip page is unavailable.',404);
 return projectTripPage(tripPageSource(saved.trip_id),savedOptions(saved.options));
}
export function publicTripPhoto(token:string,id:string){
 if(!pagePhotos(publicTripPage(token)).some(p=>p.id===id))throw new HttpError('Photo not found.',404);
 const media=db().prepare('SELECT filename,thumbnail FROM media WHERE id=?').get(id) as {filename:string;thumbnail:string}|undefined;
 if(!media)throw new HttpError('Photo not found.',404);return media;
}
