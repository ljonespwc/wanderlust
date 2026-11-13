import {test} from 'node:test';
import assert from 'node:assert/strict';
import {messageWorker} from '../src/components/Notifications';

test('notification reply, timeout, and send failure all release the message ports',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 for(const outcome of ['reply','timeout','failure']){
  let closed=0;
  const channel={port1:{onmessage:null as null|(()=>void),close(){closed++;}},port2:{close(){closed++;}}};
  const mock=t.mock.method(globalThis,'MessageChannel',function(){return channel;} as unknown as typeof MessageChannel);
  const worker={postMessage(){if(outcome==='failure')throw new Error('worker stopped');}} as unknown as ServiceWorker;
  const done=messageWorker(worker,{type:'owner',id:'fixture'});
  if(outcome==='reply')channel.port1.onmessage!();
  if(outcome==='timeout')t.mock.timers.tick(2000);
  if(outcome==='failure')await assert.rejects(done,/worker stopped/);else await done;
  assert.equal(closed,2);assert.equal(channel.port1.onmessage,null);
  t.mock.timers.tick(2000);assert.equal(closed,2,'completion must clear the timer');mock.mock.restore();
 }
 await messageWorker(null,{});
});
