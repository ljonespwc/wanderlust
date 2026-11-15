import {getCloudflareContext} from '@opennextjs/cloudflare';
import type {Queue} from '@cloudflare/workers-types';
export function researchQueued(jobId:string){
  const {env,ctx}=getCloudflareContext(),bindings=env as unknown as {SCOUT_QUEUE?:Queue<{id:string}>;WANDERLUST_JOBS_ENABLED?:string};
  if(bindings.WANDERLUST_JOBS_ENABLED!=='true'||!bindings.SCOUT_QUEUE)return;
  // D1 is the durable source of pending work. A failed send is recovered by
  // the scheduled dispatcher; it must not turn a saved job into a false error.
  ctx.waitUntil(bindings.SCOUT_QUEUE.send({id:jobId}).catch(()=>{console.error('Scout dispatch deferred to scheduled recovery.');}));
}
