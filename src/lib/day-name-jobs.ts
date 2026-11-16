import {all,commit,readBatch} from '@/lib/sql';
import {query,hasUncertainWrite} from './sql-types';
import {writableGuard} from './sql-access';
import {HttpError} from './errors';
import {dayName} from './day-order';
import {nameFingerprint,dayNamingContext,type NamingIdea} from './day-naming';
import {generateDayName,cleanDayName,dayNameModel} from './day-name-ai';
import type {Day} from './types';

type Work={day_id:string;version:number;claimed_at:number};
const lease=(w:Work)=>query("SELECT 1 FROM day_name_work WHERE day_id=? AND version=? AND status='running' AND claimed_at=?",w.day_id,w.version,w.claimed_at);
const stale=(error:unknown)=>error instanceof HttpError&&error.code==='DAY_NAME_CHANGED';
const leaseGuard=(w:Work)=>({query:lease(w),error:new HttpError('The day changed.',409,'DAY_NAME_CHANGED')});
export const pendingDayNames=(through=Date.now())=>all<{id:string;due_at:number}>(query("SELECT w.day_id id,w.due_at FROM day_name_work w JOIN trip_days d ON d.id=w.day_id JOIN trips t ON t.id=d.trip_id WHERE w.status='pending' AND w.due_at<=? AND t.archived=0 ORDER BY w.due_at,w.day_id LIMIT 50",through));

export async function processDayName(id:string,run:typeof generateDayName=generateDayName){
  const now=Date.now();
  const [claimed]=await commit([query("UPDATE day_name_work SET status='running',claimed_at=? WHERE day_id=? AND status='pending' AND due_at<=? AND EXISTS(SELECT 1 FROM trip_days d JOIN trips t ON t.id=d.trip_id WHERE d.id=day_id AND t.archived=0) RETURNING *",now,id,now)],[writableGuard()]);
  const work=claimed[0] as Work|undefined;if(!work)return;
  let attemptedFingerprint:string|undefined;
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20_000);
  try{
    const [days,rows,cached]=await readBatch([
      query('SELECT d.*,t.destination trip_destination FROM trip_days d JOIN trips t ON t.id=d.trip_id WHERE d.trip_id=(SELECT trip_id FROM trip_days WHERE id=?) ORDER BY d.position,d.id',id),
      query("SELECT i.id,i.title,i.category,i.location,i.details,di.day_id FROM ideas i JOIN day_items di ON di.idea_id=i.id JOIN trip_days d ON d.id=di.day_id WHERE d.trip_id=(SELECT trip_id FROM trip_days WHERE id=?) AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=i.id AND r.response='pass') ORDER BY i.id",id),
      query('SELECT fingerprint FROM day_name_cache WHERE day_id=?',id)
    ]);
    const tripDays=days as (Day&{trip_destination:string})[],day=tripDays.find(d=>d.id===id);
    const planned=rows as (NamingIdea&{day_id:string})[],ideas=planned.filter(i=>i.day_id===id);
    const context=dayNamingContext(id,tripDays,planned.map(i=>({day_id:i.day_id,idea_id:i.id})),planned,day?.trip_destination);
    const fingerprint=nameFingerprint(ideas,context);
    if(day&&!dayName(day)&&(ideas.length>1||ideas.some(i=>i.category==='flight'))&&!(cached as {fingerprint:string}[]).some(c=>c.fingerprint===fingerprint)){
      const [current]=await readBatch([lease(work)]);
      if(!current.length)return;
      attemptedFingerprint=fingerprint;
      const result=await run(ideas,controller.signal,context),title=cleanDayName(result.title);
      if(controller.signal.aborted)throw new Error('Naming timed out.');
      await commit([
        query('INSERT INTO day_name_cache(day_id,fingerprint,title,model,usage,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(day_id,fingerprint) DO NOTHING',id,fingerprint,title,result.model,JSON.stringify(result.usage),Date.now()),
        query("UPDATE day_name_work SET status='done' WHERE day_id=?",id)
      ],[writableGuard(),leaseGuard(work)]);
    }else await commit([query("UPDATE day_name_work SET status='done' WHERE day_id=?",id)],[writableGuard(),leaseGuard(work)]);
  }catch(error){
    if(stale(error))return;
    if(hasUncertainWrite(error)||(error instanceof HttpError&&error.status===503))throw error;
    // Keep the current-ideas fallback. Never loop paid retries on a failed name.
    try{await commit([
      // Remember this failed input too, so Undo never silently retries it.
      ...(attemptedFingerprint?[query("INSERT INTO day_name_cache(day_id,fingerprint,title,model,usage,created_at) VALUES(?,?,'',?,'{}',?) ON CONFLICT(day_id,fingerprint) DO NOTHING",id,attemptedFingerprint,dayNameModel(),Date.now())]:[]),
      query("UPDATE day_name_work SET status='done' WHERE day_id=?",id)
    ],[writableGuard(),leaseGuard(work)]);}catch(failed){if(!stale(failed))throw failed;}
  }finally{clearTimeout(timeout);controller.abort();}
}
export async function recoverDayNames(){
  // A lost response may have been billed. Recover the UI, not another paid call.
  await commit([query("UPDATE day_name_work SET status='done' WHERE status='running' AND claimed_at<?",Date.now()-60_000)],[writableGuard()]);
}
