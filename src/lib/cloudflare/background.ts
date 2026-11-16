import type {MessageBatch,Queue} from '@cloudflare/workers-types';
import {withBackgroundBindings} from './bindings';
import {processResearch,recoverResearch,pendingResearch} from '../research-jobs';
import {first} from './sql';
import {writableGuard} from '../sql-access';
import {groupPendingPush,pendingPush,processPush} from '../push-delivery';
import {pushKey} from './push-key';
import {processDayName,pendingDayNames,recoverDayNames} from '../day-name-jobs';

export type BackgroundEnv=Record<string,unknown>&{SCOUT_QUEUE:Queue<{id:string;kind?:'day-name'}>;PUSH_QUEUE?:Queue<{id:string}>;WANDERLUST_JOBS_ENABLED?:string;WANDERLUST_PUSH_ENABLED?:string;GEMINI_API_KEY?:string};
export async function researchQueue(batch:MessageBatch<unknown>,env:BackgroundEnv){
  if(env.WANDERLUST_JOBS_ENABLED!=='true'||!env.GEMINI_API_KEY){batch.retryAll({delaySeconds:60});return;}
  await withBackgroundBindings(env,async()=>{
    for(const message of batch.messages){
      const body=message.body as {id?:unknown;kind?:unknown}|null;
      if(typeof body?.id!=='string'||!body.id||body.id.length>80){message.ack();continue;}
      try{if(body.kind==='day-name')await processDayName(body.id);else if(body.kind===undefined)await processResearch(body.id);message.ack();}
      catch{console.error('Scout processing deferred; its persisted state will be recovered.');message.retry({delaySeconds:60});}
    }
  });
}
export async function notificationQueue(batch:MessageBatch<unknown>,env:BackgroundEnv){
  if(env.WANDERLUST_PUSH_ENABLED!=='true'||!pushKey()){batch.retryAll({delaySeconds:60});return;}
  await withBackgroundBindings(env,async()=>{
    for(const message of batch.messages){
      const body=message.body as {id?:unknown}|null;
      if(typeof body?.id!=='string'||!body.id||body.id.length>160){message.ack();continue;}
      try{await processPush(body.id);message.ack();}
      catch{console.error('Notification processing deferred; its persisted state will be recovered.');message.retry({delaySeconds:60});}
    }
  });
}
export async function scheduledNotifications(env:BackgroundEnv){
  if(env.WANDERLUST_PUSH_ENABLED!=='true'||!env.PUSH_QUEUE||!pushKey())return;
  await withBackgroundBindings(env,async()=>{
    if(!await first(writableGuard().query))return;
    await groupPendingPush();
    const jobs=await pendingPush();
    if(jobs.length)await env.PUSH_QUEUE!.sendBatch(jobs.map(({id})=>({body:{id}})));
  });
}
export async function backgroundQueue(batch:MessageBatch<unknown>,env:BackgroundEnv){
  if(batch.queue.endsWith('-push'))await notificationQueue(batch,env);
  else await researchQueue(batch,env);
}
export async function scheduledBackground(env:BackgroundEnv){
  // Separate promises let notification recovery proceed if Scout dispatch fails.
  const results=await Promise.allSettled([scheduledResearch(env),scheduledNotifications(env)]);
  if(results.some(result=>result.status==='rejected'))throw new Error('Background dispatch needs another scheduled attempt.');
}
export async function scheduledResearch(env:BackgroundEnv){
  if(env.WANDERLUST_JOBS_ENABLED!=='true')return;
  await withBackgroundBindings(env,async()=>{
    if(!await first(writableGuard().query))return;
    await recoverResearch();
    await recoverDayNames();
    if(!env.GEMINI_API_KEY)return;
    const jobs=await pendingResearch();
    if(jobs.length)await env.SCOUT_QUEUE.sendBatch(jobs.map(({id})=>({body:{id}})));
    const names=await pendingDayNames();
    if(names.length)await env.SCOUT_QUEUE.sendBatch(names.map(({id})=>({body:{id,kind:'day-name' as const}})));
  });
}
