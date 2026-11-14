import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {createGoogleMapsLoader} from '../src/lib/google-maps-client';

function setup(t:TestContext){
 const originalWindow=Object.getOwnPropertyDescriptor(globalThis,'window'),originalDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
 const win:Record<string,any>={},scripts:any[]=[],libraries:string[]=[];let requests=0;
 const maps={importLibrary:async(name:string)=>{libraries.push(name);return {};}};
 Object.defineProperty(globalThis,'window',{value:win,configurable:true});
 Object.defineProperty(globalThis,'document',{value:{createElement:()=>({remove(){this.removed=true;},removed:false,onerror:null}),head:{appendChild(script:unknown){scripts.push(script);}}},configurable:true});
 t.mock.method(globalThis,'fetch',async()=>{requests++;return Response.json({key:'test-browser-key'});});
 t.after(()=>{if(originalWindow)Object.defineProperty(globalThis,'window',originalWindow);else Reflect.deleteProperty(globalThis,'window');if(originalDocument)Object.defineProperty(globalThis,'document',originalDocument);else Reflect.deleteProperty(globalThis,'document');});
 return {load:createGoogleMapsLoader(),win,scripts,maps,libraries,requests:()=>requests,ready(){win.google={maps};win.wanderlustGoogleReady();}};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('map and restaurant opened together share one config request and SDK',async t=>{
 const x=setup(t),map=x.load('trip','maps'),restaurant=x.load('trip','places');
 await settle();assert.equal(x.requests(),1);assert.equal(x.scripts.length,1);
 assert.equal(new URL(x.scripts[0].src).searchParams.get('v'),'weekly');
 x.ready();assert.equal(await map,x.maps);assert.equal(await restaurant,x.maps);
 assert.deepEqual(x.libraries.sort(),['maps','marker','places']);
 await x.load('trip','places');assert.equal(x.requests(),1);assert.equal(x.scripts.length,1);
});

test('restaurant first and map later reuse an already-loaded SDK',async t=>{
 const x=setup(t);x.win.google={maps:x.maps};
 await x.load('trip','places');await x.load('trip','maps');
 assert.equal(x.requests(),0);assert.equal(x.scripts.length,0);
 assert.deepEqual(x.libraries,['places','maps','marker']);
});

test('denied config does not load Google and permits an explicit retry',async t=>{
 const x=setup(t);let calls=0;
 t.mock.method(globalThis,'fetch',async()=>++calls===1?new Response(null,{status:403}):Response.json({key:'test-browser-key'}));
 await assert.rejects(x.load('trip','places'),/couldn’t load/);assert.equal(x.scripts.length,0);assert.equal(calls,1);
 const retry=x.load('trip','places');await settle();x.ready();await retry;assert.equal(calls,2);
});

test('script failure clears callbacks and permits one explicit reload',async t=>{
 const x=setup(t),first=x.load('trip','places');await settle();
 const late=x.win.wanderlustGoogleReady;x.scripts[0].onerror();
 await assert.rejects(first,/couldn’t load/);assert.equal(x.scripts[0].removed,true);assert.equal(x.win.wanderlustGoogleReady,undefined);
 late();assert.equal(x.scripts.length,1);
 const retry=x.load('trip','places');await settle();x.ready();await retry;assert.equal(x.scripts.length,2);
});

test('a hung SDK times out without retrying automatically',async t=>{
 const x=setup(t);t.mock.timers.enable({apis:['setTimeout']});
 const first=x.load('trip','places');await settle();
 const rejection=assert.rejects(first,/too long/);t.mock.timers.tick(20000);await rejection;
 assert.equal(x.scripts[0].removed,true);assert.equal(x.win.wanderlustGoogleReady,undefined);assert.equal(x.requests(),1);
});

test('library failure does not inject another SDK on retry',async t=>{
 const x=setup(t);let calls=0;x.win.google={maps:{importLibrary:async()=>{if(++calls===1)throw new Error('library unavailable');}}};
 await assert.rejects(x.load('trip','places'),/library unavailable/);await x.load('trip','places');
 assert.equal(calls,2);assert.equal(x.requests(),0);assert.equal(x.scripts.length,0);
});
