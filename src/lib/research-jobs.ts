import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {first,all,commit} from '@/lib/sql';
import {query,hasUncertainWrite,type WriteGuard} from './sql-types';
import {writableGuard,memberGuard} from './sql-access';
import {activityStatements} from './activity-plan';
import {runResearch,safeAiError,type Work} from './ai';
import {HttpError} from './errors';
import type {Idea} from './types';

export const researchLeaseMs=300_000;
type Lease=Work&{claimed_at:string};
const leaseQuery=(job:Lease)=>query("SELECT 1 FROM ai_jobs WHERE id=? AND status='researching' AND claimed_at=? AND attempt=?",job.id,job.claimed_at,job.attempt);
const leaseGuard=(job:Lease):WriteGuard=>({query:leaseQuery(job),error:new HttpError('This research attempt is no longer current.',409,'RESEARCH_LEASE_CHANGED')});
async function claimResearch(id:string){
  const stamp=new Date().toISOString();
  const [,rows]=await commit([
    query("UPDATE ai_jobs SET status='cancelled',updated_at=? WHERE id=? AND status='queued' AND NOT EXISTS(SELECT 1 FROM trip_members WHERE trip_id=ai_jobs.trip_id AND user_id=ai_jobs.user_id)",stamp,id),
    query("UPDATE ai_jobs SET status='researching',claimed_at=?,updated_at=?,attempt=attempt+1 WHERE id=? AND status='queued' AND EXISTS(SELECT 1 FROM trip_members WHERE trip_id=ai_jobs.trip_id AND user_id=ai_jobs.user_id) RETURNING *",stamp,stamp,id)
  ],[writableGuard()]);
  return rows[0] as Lease|undefined;
}
async function finishResearch(job:Lease,result:Awaited<ReturnType<typeof runResearch>>){
  const stamp=new Date().toISOString(),selected=JSON.parse(job.selected_ids) as string[],context=JSON.parse(job.context) as {ideas:Idea[];planning?:unknown};
  const statements=result.candidates.map((c,index)=>query('INSERT INTO ai_candidates(id,job_id,trip_id,title,category,url,location,reason,details,sources,gaps,target_idea_id,evidence_date,position,target_revision,existing_idea_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',randomUUID(),job.id,job.trip_id,c.title,c.category,c.url,c.location,c.reason,JSON.stringify(c.details),JSON.stringify(c.sources),c.gaps,job.kind==='extract'&&result.candidates.length===1?selected[0]:null,stamp,index,job.kind==='extract'?context.ideas.find(i=>i.id===selected[0])?.revision||null:null,c.existingIdeaId));
  statements.push(query("UPDATE ai_jobs SET status='ready',summary=?,sources=?,usage=?,error='',updated_at=? WHERE id=?",result.summary,JSON.stringify(result.sources),JSON.stringify(result.usage),stamp,job.id),
    ...activityStatements({tripId:job.trip_id,actorId:null,recipientId:job.user_id,kind:'scout_ready',entityId:job.id,title:'Your scout has new possibilities',detail:context.planning?'plan':''}));
  await commit(statements,[writableGuard(),leaseGuard(job),memberGuard(job.user_id,job.trip_id),{query:query('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ai_candidates WHERE job_id=?)',job.id),error:new HttpError('This request already has results.',409)}]);
}
async function failResearch(job:Lease,message:string){
  await commit([query("UPDATE ai_jobs SET status='failed',error=?,updated_at=? WHERE id=?",message,new Date().toISOString(),job.id),
    ...activityStatements({tripId:job.trip_id,actorId:null,recipientId:job.user_id,kind:'scout_failed',entityId:job.id,title:'Your scout needs another try',detail:JSON.parse(job.context).planning?'plan':''})
  ],[writableGuard(),leaseGuard(job)]);
}
const stale=(error:unknown)=>error instanceof HttpError&&error.code==='RESEARCH_LEASE_CHANGED';
export async function processResearch(id:string,run:typeof runResearch=runResearch){
  const job=await claimResearch(id);if(!job)return;
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),180_000);
  // A bounded cancellation check replaces the old process heartbeat. The
  // persisted lease remains valid longer than the entire research deadline.
  const watch=(async()=>{
    while(!controller.signal.aborted){
      await delay(2000,undefined,{signal:controller.signal});
      if(!await first(leaseQuery(job))||!await first(memberGuard(job.user_id,job.trip_id).query)||!await first(writableGuard().query))controller.abort();
    }
  })().catch(()=>{controller.abort();});
  try{
    let result:Awaited<ReturnType<typeof runResearch>>|undefined;
    for(let attempt=0;attempt<2;attempt++){
      try{result=await run(job,controller.signal);break;}
      catch(error){const status=typeof error==='object'&&error!==null&&'status' in error?Number(error.status):0;if(attempt===0&&[500,502,503].includes(status)&&!controller.signal.aborted){await delay(1500,undefined,{signal:controller.signal});continue;}throw error;}
    }
    if(controller.signal.aborted)throw new DOMException('Research stopped.','AbortError');
    if(!result)throw new Error('No research result.');
    await finishResearch(job,result);
  }catch(error){
    if(stale(error))return;
    // An unknown database outcome or a write freeze must not rerun a paid AI
    // request. The queue may retry delivery; the lease prevents a second run.
    if(hasUncertainWrite(error)||(error instanceof HttpError&&error.status===503))throw error;
    try{await failResearch(job,safeAiError(error));}catch(failed){if(!stale(failed))throw failed;}
  }finally{clearTimeout(timeout);controller.abort();await watch;}
}
export async function recoverResearch(stamp=Date.now()){
  const expired=await all<Lease>(query("SELECT * FROM ai_jobs WHERE status='researching' AND (claimed_at IS NULL OR claimed_at<=?) ORDER BY created_at LIMIT 50",new Date(stamp-researchLeaseMs).toISOString()));
  for(const job of expired){
    // A stale record with no claimed_at can exist in a legacy import.
    if(job.claimed_at===null){
      const [rows]=await commit([query("UPDATE ai_jobs SET claimed_at=? WHERE id=? AND status='researching' AND claimed_at IS NULL AND attempt=? RETURNING *",new Date(stamp-researchLeaseMs).toISOString(),job.id,job.attempt)],[writableGuard()]);
      if(!rows.length)continue;Object.assign(job,rows[0]);
    }
    try{await failResearch(job,'Research was interrupted before a result was saved. Retry when you are ready.');}catch(error){if(!stale(error))throw error;}
  }
}
export const pendingResearch=()=>all<{id:string}>(query("SELECT id FROM ai_jobs WHERE status='queued' ORDER BY created_at,id LIMIT 50"));
