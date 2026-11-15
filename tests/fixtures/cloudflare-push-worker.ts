// Synthetic identities and failure controls. Never deploy this test fixture.
import {backgroundQueue,scheduledBackground,type BackgroundEnv} from '../../src/lib/cloudflare/background';
import {withBackgroundBindings} from '../../src/lib/cloudflare/bindings';
import {groupPendingPush,processPush} from '../../src/lib/push-delivery';
import {queueTestPush} from '../../src/lib/push-actions';
import type {ExecutionContext,MessageBatch,ScheduledController} from '@cloudflare/workers-types';
function bindings(env:BackgroundEnv):BackgroundEnv{
  const db=env.DB as {prepare(sql:string):any;batch(statements:any[]):Promise<unknown>},entries=new WeakMap<object,{raw:any;sql:string}>();
  const wrap=(raw:any,sql:string):any=>{const proxy=new Proxy(raw,{get(target,key){if(key==='bind')return (...values:unknown[])=>wrap(target.bind(...values),sql);const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});entries.set(proxy,{raw,sql});return proxy;};
  return {...env,DB:{prepare:(sql:string)=>wrap(db.prepare(sql),sql),batch:async(statements:object[])=>{
    const batch=statements.map(statement=>entries.get(statement)!);
    if(env.TEST_PAUSE==='1'&&batch.some(entry=>entry.sql.includes('INSERT INTO push_deliveries'))){env.TEST_PAUSE='0';await fetch('https://fixture-barrier.invalid/group');}
    const result=await db.batch(batch.map(entry=>entry.raw));
    if(env.TEST_LOST_SENT==='1'&&batch.some(entry=>entry.sql.includes("outcome='sent'"))){env.TEST_LOST_SENT='0';throw new Error('Synthetic lost sent response');}
    return result;
  }}};
}
export default {
  async fetch(request:Request,env:BackgroundEnv,ctx:ExecutionContext){
    const url=new URL(request.url);
    if(url.pathname==='/gate'){Object.assign(env,await request.json());return new Response('updated');}
    Reflect.set(globalThis,Symbol.for('__cloudflare-context__'),{env,ctx});
    return withBackgroundBindings(bindings(env),async()=>{
      const body=await request.json() as {id:string;stamp?:number;endpoint:string};
      if(url.pathname==='/group')await groupPendingPush(body.stamp);
      else if(url.pathname==='/send')await processPush(body.id,undefined,body.stamp);
      else if(url.pathname==='/test')return Response.json({id:await queueTestPush('push-owner','push-session',body.endpoint)});
      return new Response('ok');
    });
  },
  queue:(batch:MessageBatch<unknown>,env:BackgroundEnv)=>backgroundQueue(batch,bindings(env)),
  scheduled:(_event:ScheduledController,env:BackgroundEnv)=>scheduledBackground(bindings(env))
};
