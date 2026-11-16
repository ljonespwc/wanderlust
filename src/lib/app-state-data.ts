import {query,type Statement} from './sql-types';
import {HttpError} from './errors';
import {avatarFilename} from './avatar-values';
import {placesReady,mapsReady} from './places-config';
import {readPreferences,activityPageSql,unreadActivitySql} from './companion-view';
import {isPassed,type Activity} from './companion-types';
import {emptyTravelStyle} from './travel-style';
import {photoAttemptFresh,type PhotoAttempt} from './photo-attempt';
import {planChanged} from './proposal-conflicts';
import {withDayNames,type CachedDayName} from './day-naming';
import type {AppState,Candidate,Day,DayItem,Idea,Job,Media,Person,Reaction,Trip,Comment,Planning} from './types';

// Both databases execute this read set as one consistent snapshot. Every trip
// content query includes membership; an arbitrary trip ID never fetches its data.
export function appStateQueries(userId:string,tripId?:string):Record<string,Statement>{
  const scope='(SELECT trip_id FROM trip_members WHERE trip_id=? AND user_id=?)';
  const q=(sql:string)=>query(sql,tripId!,userId);
  const queries:Record<string,Statement>={
    people:tripId?q(`SELECT u.id,u.name,u.image FROM user u JOIN trip_members m ON m.user_id=u.id WHERE m.trip_id=${scope} ORDER BY u.name`):query('SELECT id,name,image FROM user WHERE id=? OR (profile_group IS NOT NULL AND profile_group=(SELECT profile_group FROM user WHERE id=?)) ORDER BY name',userId,userId),
    trips:query(`SELECT t.*, (SELECT count(*) FROM ideas i WHERE i.trip_id=t.id AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=i.id AND r.response='pass')) idea_count FROM trips t JOIN trip_members tm ON tm.trip_id=t.id WHERE tm.user_id=? ORDER BY archived, created_at DESC`,userId),
    style:tripId?query(`SELECT value FROM app_settings WHERE key=? AND EXISTS(SELECT 1 FROM trip_members WHERE trip_id=? AND user_id=?)`,'travel-style:trip:'+tripId,tripId,userId):query("SELECT value FROM app_settings WHERE key=CASE WHEN (SELECT profile_group FROM user WHERE id=?)='original-household' THEN 'shared-travel-style' ELSE ? END",userId,'travel-style:user:'+userId),
    preferences:query('SELECT * FROM companion_preferences WHERE user_id=?',userId),
    activity:query(activityPageSql,userId,Number.MAX_SAFE_INTEGER),
    unread:query(unreadActivitySql,userId)
  };
  if(tripId)Object.assign(queries,{
    trip:query('SELECT t.*,m.role _memberRole FROM trips t JOIN trip_members m ON m.trip_id=t.id WHERE t.id=? AND m.user_id=?',tripId,userId),
    media:q(`SELECT id,idea_id,alt,source_url FROM media WHERE trip_id=${scope}`),
    reactions:q(`SELECT r.* FROM reactions r JOIN ideas i ON r.idea_id=i.id WHERE i.trip_id=${scope}`),
    ideas:q(`SELECT * FROM ideas WHERE trip_id=${scope} ORDER BY created_at DESC`),
    comments:q(`SELECT c.* FROM comments c JOIN ideas i ON i.id=c.idea_id WHERE i.trip_id=${scope} ORDER BY c.created_at`),
    days:q(`SELECT * FROM trip_days WHERE trip_id=${scope} ORDER BY position,id`),
    dayNames:q(`SELECT n.day_id,n.fingerprint,n.title FROM day_name_cache n JOIN trip_days d ON d.id=n.day_id WHERE d.trip_id=${scope}`),
    dayItems:q(`SELECT di.* FROM day_items di JOIN trip_days d ON d.id=di.day_id WHERE d.trip_id=${scope} AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=di.idea_id AND r.response='pass') ORDER BY di.position,di.id`),
    jobs:q(`SELECT id,trip_id,kind,brief,status,summary,error,trip_revision,created_at,selected_ids,sources,context FROM ai_jobs WHERE trip_id=${scope} ORDER BY created_at DESC`),
    candidates:q(`SELECT c.*,CASE WHEN p.candidate_id IS NOT NULL THEN json_object('media_id',p.media_id,'attempted_at',p.attempted_at,'status',p.status,'source_url',p.source_url,'attempts',p.attempts) END photo_attempt FROM ai_candidates c LEFT JOIN candidate_photos p ON p.candidate_id=c.id WHERE c.trip_id=${scope} ORDER BY c.rowid`)
  });
  return queries;
}

export function assembleAppState(user:Person,tripId:string|undefined,data:Record<string,unknown[]>):AppState{
  const rows=<T>(name:string)=>(data[name]||[]) as T[];
  const selected=rows<Trip & {_memberRole:string}>('trip')[0];
  if(tripId&&!selected)throw new HttpError('This trip was not found.',404);
  const trip=selected?Object.fromEntries(Object.entries(selected).filter(([key])=>key!=='_memberRole')) as unknown as Trip:null;
  const people=rows<Person>('people').map(p=>({...p,image:avatarFilename(p.image)?p.image:null}));
  const style=rows<{value:string}>('style')[0],activity=rows<Activity>('activity');
  const state:AppState={travelStyle:style?JSON.parse(style.value):emptyTravelStyle(),canShare:selected?._memberRole==='owner',user:people.find(p=>p.id===user.id)||user,people,trips:rows<Trip>('trips'),trip,ideas:[],comments:[],days:[],dayItems:[],jobs:[],candidates:[],aiReady:Boolean(process.env.GEMINI_API_KEY),placesReady:placesReady(),mapsReady:mapsReady(),companion:{activity:activity.slice(0,200),activityMore:activity.length>200,unread:rows<{n:number}>('unread')[0].n,preferences:readPreferences(rows<Record<string,string>>('preferences')[0])}};
  if(!trip)return state;
  const media=rows<Media>('media'),reactions=rows<Reaction>('reactions');
  state.ideas=rows<Idea & {details:string;sources:string}>('ideas').map(i=>{const details=JSON.parse(i.details);return {...i,details,sources:JSON.parse(i.sources),media:media.filter(m=>m.idea_id===i.id).sort((a,b)=>Number(b.id===details._photoId)-Number(a.id===details._photoId)),reactions:reactions.filter(r=>r.idea_id===i.id)};});
  state.comments=rows<Comment>('comments');state.dayItems=rows<DayItem>('dayItems');state.days=withDayNames(rows<Day>('days'),state.dayItems,state.ideas.filter(i=>!isPassed(i)),rows<CachedDayName>('dayNames'),trip.destination);
  const planState={...state,ideas:state.ideas.filter(i=>!isPassed(i))};
  state.jobs=rows<Job & {selected_ids:string;context:string}>('jobs').map(({context,...j})=>{
    const saved=JSON.parse(context),planning=saved.planning as Planning|undefined;
    const checkPlan=j.kind==='day'&&j.status==='ready'&&planning&&!planning.applied_day_id&&!planning.dismissed&&j.trip_revision!==trip.revision;
    return {...j,selected_ids:JSON.parse(j.selected_ids),sources:JSON.parse(j.sources as unknown as string),planning,plan_conflict:Boolean(checkPlan&&planChanged(saved,planState,planning!.day_id)),dining:saved.dining,capture:saved.capture,scout:saved.scout};
  });
  state.candidates=rows<Candidate & {details:string;sources:string;photo_attempt:string|null}>('candidates').map(({photo_attempt,...c})=>{const attempt=photo_attempt?JSON.parse(photo_attempt) as PhotoAttempt:undefined;return {...c,details:JSON.parse(c.details),sources:JSON.parse(c.sources),photo_checked:photoAttemptFresh(attempt,c.url),photo:media.find(m=>m.id===attempt?.media_id)||null};});
  return state;
}
