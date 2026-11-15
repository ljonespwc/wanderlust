import {appStateQueries,assembleAppState} from './app-state-data';
import {query,type WriteGuard} from './sql-types';
import {writableGuard,memberGuard} from './sql-access';
import {HttpError} from './errors';
import {isPassed} from './companion-types';
import type {DayState,StoredIdea} from './day-plan';
import type {AppState,Candidate,DayItem,Job,Person,Reaction} from './types';

export type StoredJob=Omit<Job,'selected_ids'|'sources'>&{selected_ids:string;sources:string;context:string;user_id:string;updated_at:string;claimed_at:string|null;attempt:number};
export type StoredCandidate=Omit<Candidate,'details'|'sources'>&{details:string;sources:string;target_revision:number|null};
export type ScoutState=DayState&{app:AppState;jobs:StoredJob[];candidates:StoredCandidate[];style:string|null};
export const scoutChanged=()=>new HttpError('The research or plan changed while you were saving. Please try again.',409,'SCOUT_CHANGED');

export function scoutTripQuery(user:Person,p:{trip_id?:string;job_id?:string;id?:string;action:string}){
  const lookup=p.trip_id?query('SELECT id FROM trips WHERE id=?',p.trip_id):p.action==='candidateStatus'||p.action==='acceptCandidate'?query('SELECT trip_id FROM ai_candidates WHERE id=?',p.id!):query('SELECT trip_id FROM ai_jobs WHERE id=?',p.job_id||p.id!);
  return query(`SELECT t.id FROM trips t WHERE t.id=(${lookup.sql}) AND EXISTS(SELECT 1 FROM trip_members WHERE trip_id=t.id AND user_id=?)`,...lookup.values,user.id);
}
export function scoutQueries(user:Person,tripId:string){
  const queries=appStateQueries(user.id,tripId),scope='(SELECT trip_id FROM trip_members WHERE trip_id=? AND user_id=?)';
  return {...queries,
    rawJobs:query(`SELECT * FROM ai_jobs WHERE trip_id=${scope} ORDER BY rowid`,tripId,user.id),
    rawItems:query(`SELECT di.* FROM day_items di JOIN trip_days d ON d.id=di.day_id WHERE d.trip_id=${scope} ORDER BY di.rowid`,tripId,user.id)
  };
}
export function scoutSnapshot(user:Person,tripId:string,rows:unknown[][]):ScoutState{
  const data=Object.fromEntries(Object.keys(scoutQueries(user,tripId)).map((key,index)=>[key,rows[index]])),app=assembleAppState(user,tripId,data);
  return {app,trip:app.trip!,days:app.days,items:data.rawItems as DayItem[],ideas:data.ideas as StoredIdea[],reactions:data.reactions as Reaction[],jobs:data.rawJobs as StoredJob[],candidates:data.candidates as StoredCandidate[],style:(data.style[0] as {value:string}|undefined)?.value??null};
}
export function scoutGuards(user:Person,state:ScoutState):WriteGuard[]{
  const id=state.trip.id,error=scoutChanged();
  return [writableGuard(),memberGuard(user.id,id),
    {query:query('SELECT 1 FROM trips WHERE id=? AND revision=?',id,state.trip.revision),error},
    {query:query('SELECT 1 WHERE (SELECT value FROM app_settings WHERE key=?) IS ?','travel-style:trip:'+id,state.style),error},
    {query:query('SELECT 1 WHERE (SELECT json_group_array(json_array(id,name)) FROM (SELECT u.id,u.name FROM user u JOIN trip_members m ON m.user_id=u.id WHERE m.trip_id=? ORDER BY u.id))=?',id,JSON.stringify([...state.app.people].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(p=>[p.id,p.name]))),error},
    // Candidate content is immutable after generation; acceptance/dismissal
    // change these fields without necessarily changing the trip revision.
    {query:query('SELECT 1 WHERE (SELECT json_group_array(json_array(id,status,idea_id)) FROM (SELECT id,status,idea_id FROM ai_candidates WHERE trip_id=? ORDER BY rowid))=?',id,JSON.stringify(state.candidates.map(c=>[c.id,c.status,c.idea_id]))),error}
  ];
}
export function jobGuard(job:StoredJob):WriteGuard{
  return {query:query('SELECT 1 FROM ai_jobs WHERE id=? AND status=? AND context=? AND selected_ids=? AND trip_revision=? AND updated_at=? AND attempt=?',job.id,job.status,job.context,job.selected_ids,job.trip_revision,job.updated_at,job.attempt),error:scoutChanged()};
}
export function activeScoutIdea(state:ScoutState,id:string){if(state.reactions.some(r=>r.idea_id===id&&r.response==='pass'))throw new HttpError('This idea was passed. Bring it back from Passed in Ideas first.',409);}
export function scoutIdea(state:ScoutState,id:string){const idea=state.ideas.find(i=>i.id===id);if(!idea)throw new HttpError('This idea was not found.',404);return idea;}
export function scoutContext(state:AppState){return {ideas:state.ideas.filter(i=>!isPassed(i)),days:state.days,dayItems:state.dayItems,dismissed:[...state.candidates.filter(c=>c.status==='dismissed'),...state.ideas.filter(isPassed)].map(({title,url})=>({title,url}))};}
