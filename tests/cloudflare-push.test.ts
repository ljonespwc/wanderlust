import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createECDH,createHash,randomBytes,randomUUID,createPublicKey,verify} from 'node:crypto';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import Database from 'better-sqlite3';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {generateVAPIDKeys} from 'web-push';
import {databaseExport} from '../scripts/export-cloudflare';
const ece=createRequire(import.meta.url)('http_ece') as {decrypt(data:Buffer,options:unknown):Buffer};

test('Cloudflare notification queues preserve privacy, eligibility and delivery leases',async t=>{
  const bundle=await build({entryPoints:['tests/fixtures/cloudflare-push-worker.ts'],bundle:true,write:false,metafile:true,banner:{js:"import {createRequire as builtinRequire} from 'node:module';const require=builtinRequire('/');"},format:'esm',platform:'node',target:'es2022',conditions:['workerd'],external:['node:*'],plugins:[{name:'cloudflare-push',setup(build){
    build.onResolve({filter:/^@\/lib\/(auth-database|sql|app-state-reader|uploads|image-tools|public-fetch|push-key|background-dispatch)$/},args=>({path:path.resolve(`src/lib/cloudflare/${args.path.slice('@/lib/'.length)}.ts`)}));
    build.onResolve({filter:/^@google\/genai$/},()=>({path:fileURLToPath(import.meta.resolve('@google/genai/web'))}));
    build.onResolve({filter:/^cheerio$/},()=>({path:path.resolve('node_modules/cheerio/dist/browser/index.js')}));
  }}]});
  assert.ok(!Object.values(bundle.metafile.outputs).some(output=>Object.entries(output.inputs).some(([name,input])=>input.bytesInOutput>0&&(name==='src/lib/db.ts'||name.includes('better-sqlite3')))));
  const signing=generateVAPIDKeys(),receiver=createECDH('prime256v1');receiver.generateKeys();const auth=randomBytes(16),p256dh=receiver.getPublicKey().toString('base64url');
  const pub=Buffer.from(signing.publicKey,'base64url'),verifyKey=createPublicKey({key:{kty:'EC',crv:'P-256',x:pub.subarray(1,33).toString('base64url'),y:pub.subarray(33).toString('base64url')},format:'jwk'});
  let requests=0,status=201,holdNext=false,entered=()=>{},release=()=>{},held=Promise.resolve();let groupEntered=()=>{},releaseGroup=()=>{},heldGroup=Promise.resolve();const payloads:{body:string;owner:string;tag:string;url:string}[]=[],topics:string[]=[];
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-11-14',compatibilityFlags:['nodejs_compat','global_fetch_strictly_public'],script:bundle.outputFiles[0].text,d1Databases:['DB'],queueProducers:{PUSH_QUEUE:'fixture-push'},queueConsumers:{'fixture-push':{maxBatchSize:1,maxBatchTimeout:0,maxRetries:3,retryDelay:60}},bindings:{WANDERLUST_JOBS_ENABLED:'false',WANDERLUST_PUSH_ENABLED:'true',WANDERLUST_PUSH_PUBLIC_KEY:signing.publicKey,WANDERLUST_PUSH_PRIVATE_KEY:signing.privateKey,WANDERLUST_PUSH_SUBJECT:'mailto:fixture@example.test'},outboundService:async request=>{
    if(new URL(request.url).hostname==='fixture-barrier.invalid'){groupEntered();await heldGroup;return new Response('released');}
    assert.equal(new URL(request.url).hostname,'fcm.googleapis.com');assert.equal(request.method,'POST');assert.equal(request.headers.get('content-encoding'),'aes128gcm');requests++;
    const token=/t=([^, ]+)/.exec(request.headers.get('authorization')||'')?.[1];assert.ok(token);const [header,claims,sig]=token.split('.');assert.equal(JSON.parse(Buffer.from(claims,'base64url').toString()).aud,'https://fcm.googleapis.com');assert.ok(verify('sha256',Buffer.from(header+'.'+claims),{key:verifyKey,dsaEncoding:'ieee-p1363'},Buffer.from(sig,'base64url')));
    const body=ece.decrypt(Buffer.from(await request.arrayBuffer()),{version:'aes128gcm',privateKey:receiver,authSecret:auth.toString('base64url')});payloads.push(JSON.parse(body.toString()));topics.push(request.headers.get('topic')||'');
    if(holdNext){holdNext=false;entered();await held;}
    return new Response(null,{status});
  }}));
  try{
    const local=new Database(':memory:');let statements:string[];try{for(const name of (await fs.readdir('migrations/cloudflare')).filter(n=>n.endsWith('.sql')).sort())local.exec(await fs.readFile('migrations/cloudflare/'+name,'utf8'));statements=databaseExport(local).statements;}finally{local.close();}
    const db=await runtime.getD1Database('DB');await db.batch(statements.map(sql=>db.prepare(sql)));const now=Date.now();
    await db.batch([db.prepare("INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES('push-owner','Private Person','push@example.test',1,1,1)"),db.prepare("INSERT INTO session(id,userId,token,expiresAt,createdAt,updatedAt) VALUES('push-session','push-owner','synthetic-session',?,1,1)").bind(now+86400000),db.prepare("INSERT INTO trips(id,title,created_at,updated_at) VALUES('push-trip','Private Place','now','now')"),db.prepare("INSERT INTO trip_members VALUES('push-trip','push-owner','owner')"),db.prepare("INSERT INTO companion_preferences(user_id,quiet_start,quiet_end,categories) VALUES('push-owner','00:00','00:00','[\"ideas\",\"priorities\",\"scout\"]')")]);
    const endpoint='https://fcm.googleapis.com/synthetic-notification';
    const device=async(id='device',cutoff=0)=>db.prepare('INSERT INTO push_subscriptions(id,user_id,session_id,endpoint,p256dh,auth,created_at,start_activity_id) VALUES(?,?,?,?,?,?,?,?)').bind(id,'push-owner','push-session',endpoint+'/'+id,p256dh,auth.toString('base64url'),now,cutoff).run();
    const event=async(kind='idea')=>{const r=await db.prepare("INSERT INTO activity(trip_id,recipient_id,kind,entity_id,title,created_at,updated_at) VALUES('push-trip','push-owner',?,'secret-id','Private booking detail',?,?) RETURNING id").bind(kind,now-120000,now-120000).first<{id:number}>();return r!.id;};
    const post=(url:string,body:unknown={})=>runtime.dispatchFetch('https://push.test'+url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const ok=async(url:string,body:unknown={})=>{const r=await post(url,body);assert.equal(r.status,200,await r.text());};
    const gate=(body:Record<string,string>)=>ok('/gate',body),worker=await runtime.getWorker();
    const deliveries=async()=>(await db.prepare('SELECT * FROM push_deliveries ORDER BY rowid').all<{id:string;attempts:number;done:number;outcome:string;available_at:number;activity_ids:string}>()).results;
    const send=(id:string)=>worker.queue('fixture-push',[{id:randomUUID(),timestamp:new Date(),attempts:1,body:{id}}]);
    const clear=async()=>{await db.batch([db.prepare('DELETE FROM push_deliveries'),db.prepare('DELETE FROM activity'),db.prepare('DELETE FROM push_subscriptions')]);status=201;};
    const pauseProvider=()=>{holdNext=true;const started=new Promise<void>(resolve=>{entered=resolve;});held=new Promise(resolve=>{release=resolve;});return started;};
    await t.test('concurrent grouping and duplicate queue delivery encrypt one private, grouped alert',async()=>{
      await device();await event();await event();await Promise.all([ok('/group'),ok('/group')]);const jobs=await deliveries();assert.equal(jobs.length,1);assert.equal(JSON.parse(jobs[0].activity_ids).length,2);
      const before=requests;await Promise.all([send(jobs[0].id),send(jobs[0].id)]);assert.equal(requests,before+1);assert.equal((await deliveries())[0].outcome,'sent');assert.equal((await deliveries())[0].attempts,1);
      assert.match(payloads.at(-1)!.body,/few things/);assert.equal(payloads.at(-1)!.owner,'push-owner');assert.ok(!JSON.stringify(payloads.at(-1)).includes('Private'));await clear();
    });
    await t.test('read, muted, revoked and historical events do not send; quiet hours remain pending',async()=>{
      const historical=await event();await device('device',historical);await ok('/group');assert.equal((await deliveries()).length,0);
      const read=await event();await db.prepare('UPDATE activity SET read_at=? WHERE id=?').bind(now,read).run();await ok('/group');assert.equal((await deliveries()).length,0);
      await db.prepare("UPDATE companion_preferences SET quiet_start='00:00',quiet_end='23:59',timezone='UTC' WHERE user_id='push-owner'").run();const quiet=await event();await ok('/group',{stamp:Date.UTC(2027,0,1,12)});assert.equal(await db.prepare('SELECT push_done FROM activity WHERE id=?').bind(quiet).first('push_done'),0);
      await db.prepare("UPDATE companion_preferences SET muted_trips='[\"push-trip\"]' WHERE user_id='push-owner'").run();await ok('/group');assert.equal(await db.prepare('SELECT push_done FROM activity WHERE id=?').bind(quiet).first('push_done'),1);
      await db.prepare("UPDATE companion_preferences SET muted_trips='[]',quiet_end='00:00' WHERE user_id='push-owner'").run();await event();await db.prepare("DELETE FROM trip_members WHERE trip_id='push-trip'").run();await ok('/group');assert.equal((await deliveries()).length,0);await db.prepare("INSERT INTO trip_members VALUES('push-trip','push-owner','owner')").run();await clear();
    });
    await t.test('a concurrent preference change prevents stale grouping and late failure rolls back consumption',async()=>{
      await device();const id=await event();const started=new Promise<void>(resolve=>{groupEntered=resolve;});heldGroup=new Promise(resolve=>{releaseGroup=resolve;});await gate({TEST_PAUSE:'1'});const grouping=post('/group');await started;await db.prepare("UPDATE companion_preferences SET muted_trips='[\"push-trip\"]' WHERE user_id='push-owner'").run();releaseGroup();const grouped=await grouping;assert.equal(grouped.status,200,await grouped.text());assert.equal((await deliveries()).length,0);assert.equal(await db.prepare('SELECT push_done FROM activity WHERE id=?').bind(id).first('push_done'),0);
      await db.prepare("UPDATE companion_preferences SET muted_trips='[]' WHERE user_id='push-owner'").run();await db.exec("CREATE TRIGGER reject_group BEFORE UPDATE OF push_done ON activity BEGIN SELECT RAISE(ABORT,'synthetic group failure'); END");try{assert.equal((await post('/group')).status,500);assert.equal((await deliveries()).length,0);}finally{await db.exec('DROP TRIGGER reject_group');}await clear();
    });
    await t.test('delivery rechecks read versions, membership and session expiry',async()=>{
      await device();const id=await event();await ok('/group');let job=(await deliveries())[0];await db.prepare('UPDATE activity SET read_at=? WHERE id=?').bind(now,id).run();const before=requests;await send(job.id);assert.equal((await deliveries())[0].outcome,'skipped');assert.equal(requests,before);await clear();
      await device();await event();await ok('/group');job=(await deliveries())[0];await db.prepare("DELETE FROM trip_members WHERE trip_id='push-trip'").run();await send(job.id);assert.equal(requests,before);await db.prepare("INSERT INTO trip_members VALUES('push-trip','push-owner','owner')").run();await clear();
      await device();await event();await ok('/group');job=(await deliveries())[0];await db.prepare("UPDATE session SET expiresAt=1 WHERE id='push-session'").run();await send(job.id);assert.equal((await deliveries()).length,0);assert.equal(requests,before);await db.prepare("UPDATE session SET expiresAt=? WHERE id='push-session'").bind(now+86400000).run();await clear();
    });
    await t.test('temporary errors use persisted backoff and stable topics; permanent removal deletes only its device',async()=>{
      await device();await event();await ok('/group');const job=(await deliveries())[0];status=429;const before=requests;await send(job.id);assert.equal((await deliveries())[0].outcome,'retry:429');await send(job.id);assert.equal(requests,before+1);
      await db.prepare('UPDATE push_deliveries SET available_at=0 WHERE id=?').bind(job.id).run();status=201;await send(job.id);assert.equal(requests,before+2);assert.equal(topics.at(-1),topics.at(-2));assert.equal((await deliveries())[0].outcome,'sent');await clear();
      await device();await event();await ok('/group');const failing=(await deliveries())[0];status=503;for(let i=0;i<5;i++){await db.prepare('UPDATE push_deliveries SET available_at=0 WHERE id=?').bind(failing.id).run();await send(failing.id);}assert.equal((await deliveries())[0].outcome,'failed');assert.equal((await deliveries())[0].attempts,5);await clear();
      await device();await device('other-device');await event();await ok('/group');status=410;await send((await deliveries())[0].id);assert.equal(await db.prepare('SELECT count(*) n FROM push_subscriptions').first('n'),1);await clear();
    });
    await t.test('expired leases recover; late completions cannot overwrite newer delivery attempts',async()=>{
      await device();await event();await ok('/group');const job=(await deliveries())[0],started=pauseProvider(),old=send(job.id);await started;const before=requests;await send(job.id);assert.equal(requests,before);
      await db.prepare('UPDATE push_deliveries SET available_at=0 WHERE id=?').bind(job.id).run();await send(job.id);assert.equal((await deliveries())[0].attempts,2);assert.equal((await deliveries())[0].outcome,'sent');release();await old;assert.equal((await deliveries())[0].attempts,2);assert.equal((await deliveries())[0].outcome,'sent');assert.equal(topics.at(-1),topics.at(-2));await clear();
    });
    await t.test('a lost sent-state response does not resend a completed alert',async()=>{
      await device();await event();await ok('/group');const job=(await deliveries())[0];await gate({TEST_LOST_SENT:'1'});const before=requests;await send(job.id);await send(job.id);assert.equal(requests,before+1);assert.equal((await deliveries())[0].outcome,'sent');await clear();
    });
    await t.test('the test-notification API dispatches after committing and completes without a Mac',async()=>{
      const target=endpoint+'/api-test',id=createHash('sha256').update(target).digest('hex');
      await db.prepare('INSERT INTO push_subscriptions(id,user_id,session_id,endpoint,p256dh,auth,created_at) VALUES(?,?,?,?,?,?,?)').bind(id,'push-owner','push-session',target,p256dh,auth.toString('base64url'),now).run();
      const response=await post('/test',{endpoint:target});assert.equal(response.status,200,await response.clone().text());
      for(let i=0;i<80&&(await deliveries())[0]?.outcome!=='sent';i++)await delay(50);
      assert.equal((await deliveries())[0].outcome,'sent');assert.match(payloads.at(-1)!.body,/updates are on/);await clear();
    });
    await t.test('scheduled dispatch works without Scout and respects the delivery gate and write freeze',async()=>{
      await device();await event();await gate({WANDERLUST_PUSH_ENABLED:'false'});await worker.scheduled();assert.equal((await deliveries()).length,0);await gate({WANDERLUST_PUSH_ENABLED:'true'});await db.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();await worker.scheduled();assert.equal((await deliveries()).length,0);await db.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();await worker.scheduled();
      for(let i=0;i<80&&(await deliveries())[0]?.outcome!=='sent';i++)await delay(50);assert.equal((await deliveries())[0].outcome,'sent');assert.equal(await db.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);await clear();
    });
  }finally{release();releaseGroup();await runtime.dispose();}
});
