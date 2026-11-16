import { randomUUID } from 'node:crypto';
import { recordActivity } from './lib/companion';
import { setTimeout as delay } from 'node:timers/promises';
import { db, now, maintenance } from './lib/db';
import { runResearch, safeAiError, type Work } from './lib/ai';
import {pendingDayNames,processDayName,recoverDayNames} from './lib/day-name-jobs';
let stopping=false;
process.on('SIGTERM',()=>{stopping=true;});process.on('SIGINT',()=>{stopping=true;});
while(maintenance()&&!stopping)await delay(500);
db().transaction(()=>{
 const interrupted=db().prepare("SELECT id,trip_id,user_id,context FROM ai_jobs WHERE status='researching'").all() as {id:string;trip_id:string;user_id:string;context:string}[];
 db().prepare("UPDATE ai_jobs SET status='failed',error='Research was interrupted by a server restart. Retry when you are ready.',updated_at=? WHERE status='researching'").run(now());
 for(const j of interrupted)recordActivity({tripId:j.trip_id,actorId:null,recipientId:j.user_id,kind:'scout_failed',entityId:j.id,title:'Your scout needs another try',detail:JSON.parse(j.context).planning?'plan':''});
})();
console.log('Wanderlust worker ready.');
// Naming stays independent of long research requests; neither blocks the other.
const naming=(async()=>{
  while(!stopping){
    if(!maintenance()&&process.env.GEMINI_API_KEY){
      try{
        await recoverDayNames();
        for(const job of (await pendingDayNames()).slice(0,2)){
          if(stopping)break;
          await processDayName(job.id);
        }
      }catch{console.error('Day naming deferred to recovery.');}
    }
    await delay(1500);
  }
})();
while(!stopping){
  if(maintenance()||!process.env.GEMINI_API_KEY){await delay(1500);continue;}
  const job=db().transaction(()=>{
    const j=db().prepare("SELECT * FROM ai_jobs WHERE status='queued' ORDER BY created_at LIMIT 1").get() as Work|undefined;
    if(!j)return undefined;
    db().prepare("UPDATE ai_jobs SET status='researching',claimed_at=?,updated_at=?,attempt=attempt+1 WHERE id=? AND status='queued'").run(now(),now(),j.id);return j;
  })();
  if(!job){await delay(1500);continue;}
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),180_000);
  const heartbeat=setInterval(()=>{
    const s=db().prepare('SELECT status FROM ai_jobs WHERE id=?').get(job.id) as {status:string};
    if(s.status!=='researching'||stopping)controller.abort();
    else if(!maintenance())db().prepare('UPDATE ai_jobs SET updated_at=? WHERE id=?').run(now(),job.id);
  },2000);
  try{
    let result:Awaited<ReturnType<typeof runResearch>>|undefined;
    for(let attempt=0;attempt<2;attempt++){
      try{result=await runResearch(job,controller.signal);break;}
      catch(e){const status=typeof e==='object'&&e!==null&&'status' in e?Number(e.status):0;if(attempt===0&&[500,502,503].includes(status)&&!controller.signal.aborted){await delay(1500);continue;}throw e;}
    }
    if(!result)throw new Error('No result');
    while(maintenance()&&!stopping)await delay(500);
    const ready=result;
    db().transaction(()=>{
      const current=db().prepare('SELECT status FROM ai_jobs WHERE id=?').get(job.id) as {status:string};if(current.status!=='researching'||controller.signal.aborted)return;
      const old=db().prepare('SELECT id FROM ai_candidates WHERE job_id=?').get(job.id);
      if(old)throw new Error('This request already has results.');
      const selected=JSON.parse(job.selected_ids) as string[];
      const context=JSON.parse(job.context) as {ideas:{id:string;revision:number}[]};
      ready.candidates.forEach((c,index)=>db().prepare('INSERT INTO ai_candidates (id,job_id,trip_id,title,category,url,location,reason,details,sources,gaps,target_idea_id,evidence_date,position,target_revision,existing_idea_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),job.id,job.trip_id,c.title,c.category,c.url,c.location,c.reason,JSON.stringify(c.details),JSON.stringify(c.sources),c.gaps,job.kind==='extract'&&ready.candidates.length===1?selected[0]:null,now(),index,job.kind==='extract'?context.ideas.find(i=>i.id===selected[0])?.revision||null:null,c.existingIdeaId));
      db().prepare("UPDATE ai_jobs SET status='ready',summary=?,sources=?,usage=?,error='',updated_at=? WHERE id=?").run(ready.summary,JSON.stringify(ready.sources),JSON.stringify(ready.usage),now(),job.id);
      recordActivity({tripId:job.trip_id,actorId:null,recipientId:job.user_id,kind:'scout_ready',entityId:job.id,title:'Your scout has new possibilities',detail:JSON.parse(job.context).planning?'plan':''});
    })();
    console.log(`Research ${job.id}: finished.`);
  }catch(e){while(maintenance()&&!stopping)await delay(500);db().transaction(()=>{const changed=db().prepare("UPDATE ai_jobs SET status='failed',error=?,updated_at=? WHERE id=? AND status='researching'").run(safeAiError(e),now(),job.id);if(changed.changes)recordActivity({tripId:job.trip_id,actorId:null,recipientId:job.user_id,kind:'scout_failed',entityId:job.id,title:'Your scout needs another try',detail:JSON.parse(job.context).planning?'plan':''});})();console.log(`Research ${job.id}: failed.`);}
  finally{clearTimeout(timeout);clearInterval(heartbeat);}
}
await naming;
