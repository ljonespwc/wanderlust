import {getCloudflareContext} from '@opennextjs/cloudflare';
import type {Queue} from '@cloudflare/workers-types';
import {pendingDayNames} from '../day-name-jobs';
export function dayNamesQueued(){
  const {env,ctx}=getCloudflareContext(),bindings=env as unknown as {SCOUT_QUEUE?:Queue<{id:string;kind?:'day-name'}>;WANDERLUST_JOBS_ENABLED?:string};
  if(bindings.WANDERLUST_JOBS_ENABLED!=='true'||!bindings.SCOUT_QUEUE)return;
  ctx.waitUntil((async()=>{
    const jobs=await pendingDayNames(Date.now()+6000);
    if(jobs.length)await bindings.SCOUT_QUEUE!.sendBatch(jobs.map(job=>({body:{id:job.id,kind:'day-name' as const},delaySeconds:Math.max(1,Math.ceil((job.due_at-Date.now())/1000))})));
  })().catch(()=>{console.error('Day naming deferred to scheduled recovery.');}));
}
export function researchQueued(jobId:string){
  const {env,ctx}=getCloudflareContext(),bindings=env as unknown as {SCOUT_QUEUE?:Queue<{id:string}>;WANDERLUST_JOBS_ENABLED?:string};
  if(bindings.WANDERLUST_JOBS_ENABLED!=='true'||!bindings.SCOUT_QUEUE)return;
  // D1 is the durable source of pending work. A failed send is recovered by
  // the scheduled dispatcher; it must not turn a saved job into a false error.
  ctx.waitUntil(bindings.SCOUT_QUEUE.send({id:jobId}).catch(()=>{console.error('Scout dispatch deferred to scheduled recovery.');}));
}
export function notificationQueued(id:string){
  const {env,ctx}=getCloudflareContext(),bindings=env as unknown as {PUSH_QUEUE?:Queue<{id:string}>;WANDERLUST_PUSH_ENABLED?:string};
  if(bindings.WANDERLUST_PUSH_ENABLED!=='true'||!bindings.PUSH_QUEUE)return;
  ctx.waitUntil(bindings.PUSH_QUEUE.send({id}).catch(()=>{console.error('Notification dispatch deferred to scheduled recovery.');}));
}
