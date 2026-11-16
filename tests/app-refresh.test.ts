import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAppRefresh} from '../src/lib/app-refresh';
import type {AppState} from '../src/lib/types';

function setup() {
 const calls:{url:string;signal:AbortSignal;resolve:(value:Response)=>void;reject:(error:Error)=>void}[]=[];
 const states:AppState[]=[],auth:boolean[]=[],connection:boolean[]=[];
 const fetcher=((url:RequestInfo|URL,init?:RequestInit)=>new Promise<Response>((resolve,reject)=>calls.push({url:String(url),signal:init!.signal!,resolve,reject}))) as typeof fetch;
 const loader=createAppRefresh({state:s=>states.push(s),signedIn:v=>auth.push(v),connectionLost:v=>connection.push(v)},fetcher);
 return {loader,calls,states,auth,connection};
}
const snapshot=(title='Portugal')=>Response.json({trip:{title}});

test('a removed trip clears its visible state instead of leaving private content on screen',async()=>{
 let unavailable=0;
 const loader=createAppRefresh({state:()=>assert.fail('No denied data should publish'),signedIn:()=>{},connectionLost:()=>{},unavailable:()=>{unavailable++;}},async()=>new Response(null,{status:404}));
 await loader.refresh('/api/data?trip=removed');assert.equal(unavailable,1);
});

test('unchanged polls retain the existing state object, but real updates publish',async()=>{
 const {loader,calls,states}=setup();
 for(const title of ['Portugal','Portugal','Palm Springs']){const done=loader.refresh('/api/data',true);calls.at(-1)!.resolve(snapshot(title));await done;}
 assert.equal(calls.length,3);assert.equal(states.length,2);assert.equal(states[1].trip!.title,'Palm Springs');
});

test('slow polls do not pile up and a manual refresh supersedes them',async()=>{
 const {loader,calls,states}=setup();const old=loader.refresh('/old',true);
 await loader.refresh('/old',true);assert.equal(calls.length,1);
 const fresh=loader.refresh('/new');assert.equal(calls[0].signal.aborted,true);
 calls[1].resolve(snapshot('New trip'));await fresh;
 calls[0].resolve(snapshot('Old trip'));await old;
 assert.deepEqual(states.map(s=>s.trip!.title),['New trip']);
});

test('late unauthorized and failed requests cannot replace the current session or connection',async()=>{
 for(const failure of ['401','network']){
  const {loader,calls,auth,connection}=setup();const old=loader.refresh('/old');const fresh=loader.refresh('/new');
  calls[1].resolve(snapshot());await fresh;
  if(failure==='401')calls[0].resolve(new Response(null,{status:401}));else calls[0].reject(new Error('offline'));
  await old;assert.deepEqual(auth,[true]);assert.deepEqual(connection,[false]);
 }
});

test('a superseded save refresh waits for the newer snapshot',async()=>{
 const {loader,calls,states}=setup();let finished=false;
 const first=loader.refresh('/api/data').then(()=>{finished=true;});
 const second=loader.refresh('/api/data');calls[0].reject(new Error('aborted'));
 await new Promise(resolve=>setImmediate(resolve));assert.equal(finished,false);
 calls[1].resolve(snapshot('Saved'));await Promise.all([first,second]);
 assert.equal(finished,true);assert.equal(states[0].trip!.title,'Saved');
});

test('cancel also ignores a late body, and the next mount can refresh',async()=>{
 const {loader,calls,states}=setup();let body!:(text:string)=>void;
 const old=loader.refresh('/api/data');const response=snapshot();response.text=()=>new Promise(resolve=>{body=resolve;});
 calls[0].resolve(response);await new Promise(resolve=>setImmediate(resolve));
 loader.cancel();body('{"trip":{"title":"Old"}}');await old;assert.equal(states.length,0);
 const next=loader.refresh('/api/data');calls[1].resolve(snapshot());await next;assert.equal(states.length,1);
});

test('session expiry suspends polling; login with identical data publishes again',async()=>{
 const {loader,calls,states,auth}=setup();let done=loader.refresh('/api/data');calls[0].resolve(snapshot());await done;
 done=loader.refresh('/api/data');calls[1].resolve(new Response(null,{status:401}));await done;
 await loader.refresh('/api/data',true);assert.equal(calls.length,2);assert.deepEqual(auth,[true,false]);
 done=loader.refresh('/api/data');calls[2].resolve(snapshot());await done;assert.equal(states.length,2);
});

test('sign-out cancels in-flight data and stops polls until explicit login refresh',async()=>{
 const {loader,calls,states,auth}=setup();const old=loader.refresh('/api/data');loader.signedOut();
 calls[0].resolve(snapshot());await old;await loader.refresh('/api/data',true);
 assert.equal(calls.length,1);assert.equal(states.length,0);assert.deepEqual(auth,[]);
 const login=loader.refresh('/api/data');calls[1].resolve(snapshot());await login;assert.equal(states.length,1);
});

test('network and invalid-JSON errors preserve data, then unchanged recovery clears the warning',async()=>{
 const {loader,calls,states,connection}=setup();
 const responses=[snapshot(),new Response('bad',{status:503}),new Response('not json'),snapshot()];
 for(const response of responses){const done=loader.refresh('/api/data');calls.at(-1)!.resolve(response);await done;}
 assert.equal(states.length,1);assert.deepEqual(connection,[false,true,true,false]);
});

test('a hung request times out and the next poll can retry',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const {loader,calls,connection}=setup();
 const done=loader.refresh('/api/data');calls[0].signal.addEventListener('abort',()=>calls[0].reject(new Error('timeout')));
 t.mock.timers.tick(20_000);await done;assert.equal(calls[0].signal.aborted,true);assert.deepEqual(connection,[true]);
 const retry=loader.refresh('/api/data',true);calls[1].resolve(snapshot());await retry;assert.deepEqual(connection,[true,false]);
});


test('pending plan saves pause polls and publishing the confirmed plan invalidates older reads',async()=>{
 const {loader,calls,states}=setup();const old=loader.refresh('/api/data',true),resume=loader.suspend();
 assert.equal(calls[0].signal.aborted,true);await loader.refresh('/api/data',true);assert.equal(calls.length,1);
 const saved={trip:{title:'Saved plan'}} as AppState;loader.publish(saved);
 calls[0].resolve(snapshot('Old plan'));await old;assert.deepEqual(states,[saved]);
 resume();resume();const poll=loader.refresh('/api/data',true);calls[1].resolve(snapshot('Newer plan'));assert.equal(await poll,true);assert.equal(states.at(-1)!.trip!.title,'Newer plan');
});
test('a failed reconciliation reports failure without replacing the pending plan',async()=>{
 const {loader,calls,states}=setup(),resume=loader.suspend();const pending={trip:{title:'Pending plan'}} as AppState;loader.publish(pending);
 const read=loader.refresh('/api/data');calls[0].reject(new Error('offline'));assert.equal(await read,false);assert.deepEqual(states,[pending]);resume();
});
