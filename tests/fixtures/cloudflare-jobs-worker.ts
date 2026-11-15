// Isolated test harness. Never deploy: synthetic identities and failure switches.
import {researchQueue,scheduledResearch,type BackgroundEnv} from '../../src/lib/cloudflare/background';
import {mutateScoutJob} from '../../src/lib/scout-job-plan';
import type {ExecutionContext,MessageBatch,ScheduledController} from '@cloudflare/workers-types';
function testBindings(env:BackgroundEnv):BackgroundEnv{
  if(env.TEST_LOST_RESULT!=='1')return env;
  const db=env.DB as {prepare(sql:string):any;batch(statements:any[]):Promise<unknown>},entries=new WeakMap<object,{raw:any;sql:string}>();
  const wrap=(raw:any,sql:string):any=>{const proxy=new Proxy(raw,{get(target,key){if(key==='bind')return (...values:unknown[])=>wrap(target.bind(...values),sql);const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});entries.set(proxy,{raw,sql});return proxy;};
  return {...env,DB:{prepare:(sql:string)=>wrap(db.prepare(sql),sql),batch:async(statements:object[])=>{const batch=statements.map(statement=>entries.get(statement)!);const result=await db.batch(batch.map(entry=>entry.raw));if(batch.some(entry=>entry.sql.startsWith("UPDATE ai_jobs SET status='ready'")))throw new Error('Synthetic lost result response');return result;}}};
}
export default {
  async fetch(request:Request,env:BackgroundEnv,ctx:ExecutionContext){
    if(new URL(request.url).pathname==='/gate'){Object.assign(env,await request.json());return new Response('updated');}
    const contextEnv=env.TEST_DISPATCH_FAIL==='1'?{...env,SCOUT_QUEUE:{send:async()=>{throw new Error('Synthetic queue outage');}}}:env;
    Reflect.set(globalThis,Symbol.for('__cloudflare-context__'),{env:contextEnv,ctx});
    const body=await request.json() as {action:string;data:unknown};return Response.json(await mutateScoutJob({id:'jobs-owner',name:'Fixture'},body.action,body.data));
  },
  queue:async(batch:MessageBatch<unknown>,env:BackgroundEnv)=>researchQueue(batch,testBindings(env)),
  scheduled:async(_event:ScheduledController,env:BackgroundEnv)=>scheduledResearch(env)
};
