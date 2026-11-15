import type {MessageBatch,Queue} from '@cloudflare/workers-types';
import {withBackgroundBindings} from './bindings';
import {processResearch,recoverResearch,pendingResearch} from '../research-jobs';
import {first} from './sql';
import {writableGuard} from '../sql-access';

export type BackgroundEnv=Record<string,unknown>&{SCOUT_QUEUE:Queue<{id:string}>;WANDERLUST_JOBS_ENABLED?:string;GEMINI_API_KEY?:string};
export async function researchQueue(batch:MessageBatch<unknown>,env:BackgroundEnv){
  if(env.WANDERLUST_JOBS_ENABLED!=='true'||!env.GEMINI_API_KEY){batch.retryAll({delaySeconds:60});return;}
  await withBackgroundBindings(env,async()=>{
    for(const message of batch.messages){
      const body=message.body as {id?:unknown}|null;
      if(typeof body?.id!=='string'||!body.id||body.id.length>80){message.ack();continue;}
      try{await processResearch(body.id);message.ack();}
      catch{console.error('Scout processing deferred; its persisted state will be recovered.');message.retry({delaySeconds:60});}
    }
  });
}
export async function scheduledResearch(env:BackgroundEnv){
  if(env.WANDERLUST_JOBS_ENABLED!=='true')return;
  await withBackgroundBindings(env,async()=>{
    if(!await first(writableGuard().query))return;
    await recoverResearch();
    if(!env.GEMINI_API_KEY)return;
    const jobs=await pendingResearch();
    if(jobs.length)await env.SCOUT_QUEUE.sendBatch(jobs.map(({id})=>({body:{id}})));
  });
}
