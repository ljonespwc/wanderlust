import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import Database from 'better-sqlite3';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {databaseExport} from '../scripts/export-cloudflare';

test('Scout runs independently in queue events with durable D1 leases and scheduled recovery',async t=>{
  const bundle=await build({entryPoints:['tests/fixtures/cloudflare-jobs-worker.ts'],bundle:true,write:false,metafile:true,banner:{js:"import {createRequire as builtinRequire} from 'node:module';const require=builtinRequire('/');"},format:'esm',platform:'node',target:'es2022',conditions:['workerd'],external:['node:*'],plugins:[{name:'cloudflare-jobs',setup(build){
    build.onResolve({filter:/^@\/lib\/(auth-database|sql|app-state-reader|uploads|image-tools|public-fetch|push-key|background-dispatch)$/},args=>({path:path.resolve(`src/lib/cloudflare/${args.path.slice('@/lib/'.length)}.ts`)}));
    build.onResolve({filter:/^@google\/genai$/},()=>({path:fileURLToPath(import.meta.resolve('@google/genai/web'))}));
    build.onResolve({filter:/^cheerio$/},()=>({path:path.resolve('node_modules/cheerio/dist/browser/index.js')}));
  }}]});
  assert.ok(!Object.values(bundle.metafile.outputs).some(output=>Object.entries(output.inputs).some(([name,input])=>input.bytesInOutput>0&&(name==='src/lib/db.ts'||name.includes('better-sqlite3')))));
  let calls=0,holdNext=false,entered=()=>{},release=()=>{},held=Promise.resolve(),failNext=0,stayMode=false;
  const stayPrompts:string[]=[];
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-11-14',compatibilityFlags:['nodejs_compat','global_fetch_strictly_public'],script:bundle.outputFiles[0].text,d1Databases:['DB'],r2Buckets:['UPLOADS'],queueProducers:{SCOUT_QUEUE:'scout'},queueConsumers:{scout:{maxBatchSize:1,maxBatchTimeout:0,maxRetries:3,retryDelay:60}},bindings:{WANDERLUST_JOBS_ENABLED:'true',GEMINI_API_KEY:'synthetic-never-sent'},outboundService:async request=>{
    if(new URL(request.url).hostname==='example.com')return new Response(stayMode?`<html><title>${new URL(request.url).pathname==='/cedar'?'Cedar Hotel Tokyo - Official Website':'Best hotels in Tokyo'}</title><body><main>${'Cedar Hotel Tokyo has a pool and a restaurant near the station. '.repeat(8)}</main></body></html>`:'<html><title>River walk</title><body><main>'+('A synthetic riverside walking route in Porto with an official visitor page. '.repeat(8))+'</main></body></html>',{headers:{'Content-Type':'text/html'}});
    assert.equal(new URL(request.url).hostname,'generativelanguage.googleapis.com');assert.equal(request.headers.get('x-goog-api-key'),'synthetic-never-sent');calls++;
    if(holdNext){holdNext=false;entered();await held;}
    if(failNext){const status=failNext;failNext=0;return Response.json({error:{code:status,message:'Synthetic provider failure',status:'UNAVAILABLE'}},{status});}
    const body=await request.json() as {tools?:unknown;contents?:{parts?:{text?:string}[]}[];systemInstruction?:{parts?:{text?:string}[]};generationConfig?:{responseMimeType?:string;responseSchema?:{properties?:{title?:unknown}}}},format=body.generationConfig?.responseMimeType==='application/json';
    if(stayMode){
      const prompt=body.contents?.[0].parts?.[0].text||'';stayPrompts.push(prompt);
      const verification=prompt.includes('LODGING PROPERTY VERIFICATION:'),uri=verification?'https://example.com/cedar':'https://example.com/tokyo-guide';
      return Response.json({candidates:[{content:{role:'model',parts:[{text:format?JSON.stringify({summary:'A hotel to consider',candidates:[{title:'Cedar Hotel Tokyo',category:'stay',location:'Tokyo',reason:'A pool and restaurant near the station. Available for $200 per night.',sourceIndices:[0],details:[{key:'price',value:'200'},{key:'currency',value:'USD'},{key:'priceBasis',value:'per night'}],gaps:'',existingIdeaId:null}]}):'Cedar Hotel Tokyo is a named possibility with a pool and restaurant.'}]},...(!format?{groundingMetadata:{groundingChunks:[{web:{title:verification?'Cedar Hotel Tokyo':'Tokyo hotel guide',uri}}]}}:{})}]});
    }
    return Response.json({candidates:[{content:{role:'model',parts:[{text:format?JSON.stringify({summary:'Synthetic possibilities',candidates:[{title:'River walk',category:'activity',location:'Porto',reason:'Synthetic proposal',sourceIndices:[0],details:[],gaps:'',existingIdeaId:null}]}):'Synthetic research about a river walk.'}]},...(!format?{groundingMetadata:{groundingChunks:[{web:{title:'River walk',uri:'https://example.com/synthetic-walk'}}]}}:{})}]});
  }}));
  try{
    const local=new Database(':memory:');let statements:string[];try{for(const name of (await fs.readdir('migrations/cloudflare')).filter(n=>n.endsWith('.sql')).sort())local.exec(await fs.readFile('migrations/cloudflare/'+name,'utf8'));statements=databaseExport(local).statements;}finally{local.close();}
    const db=await runtime.getD1Database('DB');await db.batch(statements.map(sql=>db.prepare(sql)));
    await db.batch([db.prepare("INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES('jobs-owner','Fixture','jobs@example.test',1,1,1)"),db.prepare("INSERT INTO trips(id,title,created_at,updated_at) VALUES('jobs-trip','Fixture','now','now')"),db.prepare("INSERT INTO trip_members VALUES('jobs-trip','jobs-owner','owner')")]);
    const worker=await runtime.getWorker(),producer=await runtime.getQueueProducer<{id:string}>('SCOUT_QUEUE');
    const post=(body:unknown,url='/')=>runtime.dispatchFetch('https://jobs.test'+url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const gate=(body:Record<string,string>)=>post(body,'/gate');
    const create=async()=>{const r=await post({action:'createJob',data:{trip_id:'jobs-trip',kind:'research',brief:'Synthetic '+randomUUID(),scout:{category:'activity',area:'Porto'}}});assert.equal(r.status,200,await r.clone().text());return (await r.json() as {jobId:string}).jobId;};
    const job=(id:string)=>db.prepare('SELECT * FROM ai_jobs WHERE id=?').bind(id).first<{id:string;status:string;attempt:number;claimed_at:string;error:string;context:string}>();
    const until=async(id:string,status:string)=>{for(let attempt=0;attempt<80;attempt++){const row=await job(id);if(row?.status===status)return row;await delay(50);}assert.fail('Job did not become '+status+': '+JSON.stringify(await job(id)));};
    const deliver=(id:string)=>worker.queue('scout',[{id:randomUUID(),timestamp:new Date(),attempts:1,body:{id}}]);
    const stopAtProvider=()=>{holdNext=true;const started=new Promise<void>(resolve=>{entered=resolve;});held=new Promise(resolve=>{release=resolve;});return started;};
    await t.test('an HTTP response finishes while queued research continues; duplicate delivery saves one proposal',async()=>{
      const started=stopAtProvider(),before=calls,id=await create();await started;assert.equal((await job(id))!.status,'researching');
      await producer.sendBatch([{body:{id}},{body:{id}}]);release();await until(id,'ready');
      await deliver(id);assert.equal(calls,before+2);assert.equal((await job(id))!.attempt,1);
      assert.equal(await db.prepare('SELECT count(*) n FROM ai_candidates WHERE job_id=?').bind(id).first('n'),1);assert.equal(await db.prepare("SELECT count(*) n FROM activity WHERE entity_id=? AND kind='scout_ready'").bind(id).first('n'),1);
      assert.equal(await db.prepare('SELECT count(*) n FROM ideas').first('n'),0);
    });
    await t.test('scheduled dispatch recovers a failed post-commit queue submission',async()=>{
      await gate({TEST_DISPATCH_FAIL:'1'});const id=await create();assert.equal((await job(id))!.status,'queued');await gate({TEST_DISPATCH_FAIL:'0'});
      assert.equal((await worker.scheduled()).outcome,'ok');await until(id,'ready');assert.equal((await job(id))!.attempt,1);
    });
    await t.test('cancellation and a newer retry cannot be overwritten by an older completion',async()=>{
      await gate({TEST_DISPATCH_FAIL:'1'});const id=await create(),started=stopAtProvider(),older=deliver(id);await started;
      await post({action:'cancelJob',data:{id}});assert.equal((await job(id))!.status,'cancelled');
      await gate({TEST_DISPATCH_FAIL:'1'});await post({action:'retryJob',data:{id}});await gate({TEST_DISPATCH_FAIL:'0'});
      const newer=deliver(id);await until(id,'ready');await newer;const saved=(await db.prepare('SELECT id FROM ai_candidates WHERE job_id=?').bind(id).all()).results;
      release();await older;assert.equal((await job(id))!.status,'ready');assert.equal((await job(id))!.attempt,2);assert.deepEqual((await db.prepare('SELECT id FROM ai_candidates WHERE job_id=?').bind(id).all()).results,saved);
      assert.equal(await db.prepare("SELECT count(*) n FROM activity WHERE entity_id=? AND kind='scout_ready'").bind(id).first('n'),1);
    });
    await t.test('a lost committed result response never reruns AI or duplicates results',async()=>{
      await gate({TEST_LOST_RESULT:'1'});const before=calls,id=await create();await until(id,'ready');await gate({TEST_LOST_RESULT:'0'});await deliver(id);
      assert.equal(calls,before+2);assert.equal((await job(id))!.attempt,1);assert.equal(await db.prepare('SELECT count(*) n FROM ai_candidates WHERE job_id=?').bind(id).first('n'),1);
    });
    await t.test('expired leases fail once without an automatic paid retry, and paused writes remain untouched',async()=>{
      await gate({TEST_DISPATCH_FAIL:'1'});const id=await create();await gate({TEST_DISPATCH_FAIL:'0'});
      await db.prepare("UPDATE ai_jobs SET status='researching',claimed_at='2000-01-01T00:00:00.000Z',attempt=1 WHERE id=?").bind(id).run();const before=calls;
      await db.prepare("INSERT INTO app_settings VALUES('maintenance','1') ON CONFLICT(key) DO UPDATE SET value='1'").run();await worker.scheduled();assert.equal((await job(id))!.status,'researching');
      await db.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();await worker.scheduled();await worker.scheduled();assert.equal((await job(id))!.status,'failed');assert.equal(calls,before);
      assert.equal(await db.prepare("SELECT count(*) n FROM activity WHERE entity_id=? AND kind='scout_failed'").bind(id).first('n'),1);
    });
    await t.test('a late result-write failure rolls back all candidates and records one failed attempt',async()=>{
      await gate({TEST_DISPATCH_FAIL:'1'});const id=await create();await gate({TEST_DISPATCH_FAIL:'0'});
      await db.exec(`CREATE TRIGGER reject_ready_activity BEFORE INSERT ON activity WHEN NEW.entity_id='${id}' AND NEW.kind='scout_ready' BEGIN SELECT RAISE(ABORT,'synthetic result rollback'); END`);
      try{await deliver(id);assert.equal((await job(id))!.status,'failed');assert.equal(await db.prepare('SELECT count(*) n FROM ai_candidates WHERE job_id=?').bind(id).first('n'),0);assert.equal(await db.prepare("SELECT count(*) n FROM activity WHERE entity_id=? AND kind='scout_ready'").bind(id).first('n'),0);assert.equal(await db.prepare("SELECT count(*) n FROM activity WHERE entity_id=? AND kind='scout_failed'").bind(id).first('n'),1);}finally{await db.exec('DROP TRIGGER reject_ready_activity');}
    });
    await t.test('Tokyo hotel discovery follows guides to fetched property pages without saving ideas or quote claims',async()=>{
      stayMode=true;stayPrompts.length=0;const before=calls;
      try{
        const response=await post({action:'createJob',data:{trip_id:'jobs-trip',kind:'research',brief:'Find stays in Popular neighborhood of Tokyo. Nice hotel with lots of amenities. Great walking to very popular areas and to transit.',scout:{category:'stay',area:'Popular neighborhood of Tokyo'}}});
        const id=(await response.json() as {jobId:string}).jobId;await until(id,'ready');
        const results=(await db.prepare('SELECT title,url,reason,details FROM ai_candidates WHERE job_id=?').bind(id).all()).results;
        assert.equal(calls,before+3);assert.equal(stayPrompts.length,3);
        assert.match(stayPrompts[1],/LODGING PROPERTY VERIFICATION/);assert.match(stayPrompts[1],/Popular neighborhood of Tokyo/);
        assert.equal(results.length,1);assert.equal(results[0].title,'Cedar Hotel Tokyo');assert.equal(results[0].url,'https://example.com/cedar');
        assert.equal(results[0].reason,'A pool and restaurant near the station.');assert.deepEqual(JSON.parse(String(results[0].details)),{});
        assert.equal(await db.prepare('SELECT count(*) n FROM ideas').first('n'),0);
        const usage=JSON.parse(String(await db.prepare('SELECT usage FROM ai_jobs WHERE id=?').bind(id).first('usage')));assert.ok(usage.stayVerification);
      }finally{stayMode=false;}
    });
    await t.test('provider failures are bounded and revoked memberships prevent new research',async()=>{
      failNext=403;const id=await create();await until(id,'failed');assert.match((await job(id))!.error,/authenticate/);
      await gate({TEST_DISPATCH_FAIL:'1'});const removed=await create();await gate({TEST_DISPATCH_FAIL:'0'});await db.prepare("DELETE FROM trip_members WHERE trip_id='jobs-trip'").run();const before=calls;await deliver(removed);assert.equal((await job(removed))!.status,'cancelled');assert.equal(calls,before);
      assert.equal(await db.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('retired naming messages are acknowledged without model calls or new work',async()=>{
      const before=calls;
      await worker.queue('scout',[{id:randomUUID(),timestamp:new Date(),attempts:1,body:{id:'retired-day',kind:'day-name'}}]);
      assert.equal(calls,before);
      assert.equal(await db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='trigger' AND name LIKE 'day_name_%'").first('n'),0);
      assert.equal(await db.prepare('SELECT count(*) n FROM day_name_work').first('n'),0);
    });
  }finally{release();await runtime.dispose();}
});
