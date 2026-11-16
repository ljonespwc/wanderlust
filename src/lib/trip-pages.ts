import {randomBytes} from 'node:crypto';
import {z} from 'zod';
import {readBatch,commit} from '@/lib/sql';
import {query,type Statement} from './sql-types';
import {requireOwner,ownerGuard,writableGuard} from './sql-access';
import {HttpError} from './errors';
import {assembleTripPageSource,type TripPageRows} from './trip-page-source';
import {emptyTripPageOptions,projectTripPage,pagePhotos,pageCount,type TripPageOptions} from './trip-page-view';
import type {Person} from './types';

const ids=z.array(z.string().min(1).max(80)).max(2000).transform(a=>[...new Set(a)]);
export const pageOptionsSchema=z.object({mode:z.enum(['plan','highlights']),showDates:z.boolean(),showPhotos:z.boolean().default(false),includeStays:z.boolean(),includeFlights:z.boolean(),excludedIdeas:ids,excludedDays:ids,selectedIdeas:ids,sharedBy:z.string().trim().max(120).default(''),intro:z.string().trim().max(500),captions:z.record(z.string().min(1).max(80),z.string().trim().max(300)).refine(v=>Object.keys(v).length<=2000).default({})}).strict();
type PageRow={trip_id:string;token:string;enabled:number;options:string;version:number;updated_at:string};
type Snapshot=TripPageRows & {page?:PageRow;ideaIds:{id:string}[]};
const unavailable=()=>new HttpError('This trip page is unavailable.',404);
const ownerScope=(user:Person,tripId:string)=>query("SELECT trip_id FROM trip_members WHERE trip_id=? AND user_id=? AND role='owner'",tripId,user.id);
function publicScope(token:string){
  if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw unavailable();
  return query('SELECT trip_id FROM trip_pages WHERE token=? AND enabled=1',token);
}
async function snapshot(scope:Statement):Promise<Snapshot>{
  const q=(sql:string)=>query(sql,...scope.values),id=`(${scope.sql})`;
  const [trip,page,photos,days,items,ideas,ideaIds,dayNames]=await readBatch([
    q(`SELECT title,destination,start_date,end_date,cover_id,archived,revision FROM trips WHERE id=${id}`),
    q(`SELECT * FROM trip_pages WHERE trip_id=${id}`),
    q(`SELECT id,idea_id,source_url,filename,thumbnail FROM media WHERE trip_id=${id} ORDER BY rowid`),
    q(`SELECT id,title,date FROM trip_days WHERE trip_id=${id} ORDER BY position,id`),
    q(`SELECT di.day_id,di.idea_id FROM day_items di JOIN trip_days d ON d.id=di.day_id WHERE d.trip_id=${id} ORDER BY di.position,di.id`),
    q(`SELECT id,title,category,location,details,booked FROM ideas i WHERE trip_id=${id} AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=i.id AND r.response='pass') ORDER BY created_at,i.id`),
    q(`SELECT id FROM ideas WHERE trip_id=${id}`),
    q(`SELECT n.day_id,n.fingerprint,n.title FROM day_name_cache n JOIN trip_days d ON d.id=n.day_id WHERE d.trip_id=${id}`)
  ]);
  return {trip:trip[0] as Snapshot['trip'],page:page[0] as PageRow|undefined,photos:photos as Snapshot['photos'],days:days as Snapshot['days'],items:items as Snapshot['items'],ideas:ideas as Snapshot['ideas'],ideaIds:ideaIds as Snapshot['ideaIds'],dayNames:dayNames as Snapshot['dayNames']};
}
// Internal/operator helper. HTTP callers use the owner or live-token scopes.
export async function tripPageSource(tripId:string){return assembleTripPageSource(await snapshot(query('SELECT id FROM trips WHERE id=?',tripId)));}
function savedOptions(value:string):TripPageOptions{return {...emptyTripPageOptions(),includeFlights:false,...JSON.parse(value)};}
function ownerResult(state:Snapshot,user:Person){
  const saved=state.page;
  return {version:saved?.version||0,enabled:Boolean(saved?.enabled),url:saved?.enabled?`${process.env.BETTER_AUTH_URL||'http://localhost:3226'}/trip/${saved.token}`:'',options:saved?savedOptions(saved.options):{...emptyTripPageOptions(),sharedBy:user.name.trim().slice(0,120)},source:assembleTripPageSource(state)};
}
export async function tripPageSettings(user:Person,tripId:string){
  await requireOwner(user,tripId);return ownerResult(await snapshot(ownerScope(user,tripId)),user);
}
export async function changeTripPage(user:Person,tripId:string,version:number,action:'save'|'disable'|'replace',input?:unknown){
  await requireOwner(user,tripId);
  const state=await snapshot(ownerScope(user,tripId)),prior=state.page;
  if((prior?.version||0)!==version)throw new HttpError('Sharing changed in another window. Load the latest settings before saving.',409);
  const source=assembleTripPageSource(state),stamp=new Date().toISOString();
  let saved:PageRow;
  if(action!=='save'){
    if(!prior?.enabled)throw new HttpError('This trip page is not shared.');
    saved={...prior,enabled:action==='disable'?0:1,token:action==='replace'?randomBytes(32).toString('base64url'):prior.token,version:version+1,updated_at:stamp};
  }else{
    const parsed=pageOptionsSchema.safeParse(input);if(!parsed.success)throw new HttpError('Check the sharing choices and try again.');
    const options=parsed.data,ideaIds=new Set(state.ideaIds.map(i=>i.id)),dayIds=new Set(source.days.map(d=>d.id));
    // Retain valid older references, but never include another trip's IDs.
    options.selectedIdeas=options.selectedIdeas.filter(id=>ideaIds.has(id));options.excludedIdeas=options.excludedIdeas.filter(id=>ideaIds.has(id));options.excludedDays=options.excludedDays.filter(id=>dayIds.has(id));
    options.captions=Object.fromEntries(Object.entries(options.captions).filter(([id,caption])=>ideaIds.has(id)&&caption));
    if(!pageCount(projectTripPage(source,options)))throw new HttpError('Choose at least one thing to share from your plan.');
    saved={trip_id:tripId,token:prior?.enabled?prior.token:randomBytes(32).toString('base64url'),enabled:1,options:JSON.stringify(options),version:version+1,updated_at:stamp};
  }
  await commit([
    query('INSERT INTO trip_pages(trip_id,token,enabled,options,version,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(trip_id) DO UPDATE SET token=excluded.token,enabled=excluded.enabled,options=excluded.options,version=excluded.version,updated_at=excluded.updated_at',saved.trip_id,saved.token,saved.enabled,saved.options,saved.version,saved.updated_at)
  ],[writableGuard(),ownerGuard(user.id,tripId),{
    query:prior?query('SELECT 1 FROM trip_pages WHERE trip_id=? AND version=?',tripId,version):query('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM trip_pages WHERE trip_id=?)',tripId),
    error:new HttpError('Sharing changed in another window. Load the latest settings before saving.',409)
  },{
    query:query('SELECT 1 FROM trips WHERE id=? AND revision=? AND archived=0',tripId,state.trip!.revision),
    error:new HttpError('The trip changed while you were saving. Load the latest sharing settings and try again.',409)
  }]);
  return ownerResult({...state,page:saved},user);
}
export async function publicTripPage(token:string){
  const state=await snapshot(publicScope(token));if(!state.page)throw unavailable();
  return projectTripPage(assembleTripPageSource(state),savedOptions(state.page.options));
}
export async function publicTripPhoto(token:string,id:string){
  const state=await snapshot(publicScope(token));if(!state.page)throw unavailable();
  const page=projectTripPage(assembleTripPageSource(state),savedOptions(state.page.options));
  if(!pagePhotos(page).some(p=>p.id===id))throw new HttpError('Photo not found.',404);
  const media=state.photos.find(p=>p.id===id);if(!media)throw new HttpError('Photo not found.',404);
  return {filename:media.filename,thumbnail:media.thumbnail};
}
