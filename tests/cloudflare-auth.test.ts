import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {databaseExport} from '../scripts/export-cloudflare';

test('actual passwordless auth and signup gates work in workerd with D1',async t=>{
  const bundle=await build({entryPoints:['tests/fixtures/cloudflare-auth-worker.ts'],bundle:true,write:false,metafile:true,format:'esm',platform:'node',target:'es2022',conditions:['workerd'],external:['node:*'],plugins:[{name:'cloudflare-auth',setup(build){
    build.onResolve({filter:/^@\/lib\/(auth-database|sql|app-state-reader)$/},args=>({path:path.resolve(`src/lib/cloudflare/${args.path.slice('@/lib/'.length)}.ts`)}));
  }}]});
  assert.ok(!Object.values(bundle.metafile.outputs).some(output=>Object.entries(output.inputs).some(([name,input])=>input.bytesInOutput>0&&(name.includes('node_modules/better-sqlite3/')||name==='src/lib/db.ts'))),'auth/sharing/data reads must not import the native database');
  const origin='https://wanderlust.test';
  const outbox:{to:string;subject:string;text:string}[]=[];let failDelivery=false,ip=1;
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-11-14',compatibilityFlags:['nodejs_compat'],script:bundle.outputFiles[0].text,d1Databases:['DB'],bindings:{
    BETTER_AUTH_SECRET:'isolated-workerd-auth-test-secret-not-for-live',BETTER_AUTH_URL:origin,WANDERLUST_ORIGINS:origin,
    WANDERLUST_EMAIL_ENABLED:'true',WANDERLUST_PUBLIC_SIGNUP:'true',CLOUDFLARE_ACCOUNT_ID:'test-account',CLOUDFLARE_EMAIL_TOKEN:'fake-never-sent',WANDERLUST_EMAIL_FROM:'Wanderlust <hello@wanderlust.test>'
  },outboundService:async request=>{
    assert.equal(request.url,'https://api.cloudflare.com/client/v4/accounts/test-account/email/sending/send');
    const mail=await request.json() as typeof outbox[number];outbox.push(mail);
    return Response.json({success:!failDelivery,result:failDelivery?null:{delivered:[mail.to],queued:[],permanent_bounces:[]}},{status:failDelivery?503:200});
  }}));
  try{
    const local=new Database(':memory:');let statements:string[];
    try{
      for(const name of (await fs.readdir('migrations/cloudflare')).filter(n=>n.endsWith('.sql')).sort())local.exec(await fs.readFile('migrations/cloudflare/'+name,'utf8'));
      statements=databaseExport(local).statements;
    }finally{local.close();}
    const cloud=await runtime.getD1Database('DB');
    await cloud.batch(statements.map(sql=>cloud.prepare(sql)));
    const call=(route:string,body:unknown,cookie='',requestOrigin=origin)=>runtime.dispatchFetch(origin+route,{method:'POST',headers:{Origin:requestOrigin,'Content-Type':'application/json','CF-Connecting-IP':`192.0.2.${ip++}`,'X-Forwarded-For':'203.0.113.1',Cookie:cookie},body:JSON.stringify(body)});
    const authCall=(route:string,body:unknown)=>call('/api/auth'+route,body);
    const token=()=>new URLSearchParams(new URL(outbox.at(-1)!.text.match(/Open Wanderlust: (\S+)/)![1]).hash.slice(1)).get('token')!;
    const code=()=>outbox.at(-1)!.subject.match(/^\d{6}/)![0];
    const gates=(values:Record<string,string>)=>call('/fixture/gates',values);
    const cookies=(response:{headers:{getSetCookie():string[]}})=>response.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
    const signIn=async(email:string)=>{
      assert.equal((await authCall('/sign-in/magic-link',{email})).status,200);
      const response=await call('/api/email-auth',{token:token()});assert.equal(response.status,200);
      return cookies(response);
    };
    await t.test('one-use magic links preserve an existing account and retire unverified credentials',async()=>{
      await cloud.batch([
        cloud.prepare("INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES('owner','Original','owner@example.test',0,1,1)"),
        cloud.prepare("INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES('old-account','owner','credential','owner','old-hash',1,1)"),
        cloud.prepare("INSERT INTO trips(id,title,created_at,updated_at) VALUES('original-trip','Preserved trip','now','now')"),
        cloud.prepare("INSERT INTO trip_members VALUES('original-trip','owner','owner')")
      ]);
      assert.equal((await authCall('/sign-in/magic-link',{email:'owner@example.test'})).status,200);
      const secret=token();
      assert.ok(!JSON.stringify((await cloud.prepare('SELECT * FROM verification').all()).results).includes(secret));
      assert.equal((await call('/api/email-auth',{token:secret},'','https://wrong.test')).status,403);
      const signedIn=await call('/api/email-auth',{token:secret});assert.equal(signedIn.status,200,await signedIn.clone().text());
      const cookie=signedIn.headers.get('set-cookie')!;assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);assert.match(cookie,/Max-Age=2592000/);
      assert.deepEqual(await cloud.prepare("SELECT id,emailVerified FROM user WHERE email='owner@example.test'").first(),{id:'owner',emailVerified:1});
      assert.equal(await cloud.prepare("SELECT count(*) n FROM trip_members WHERE user_id='owner' AND trip_id='original-trip'").first('n'),1);
      assert.equal(await cloud.prepare("SELECT count(*) n FROM account WHERE userId='owner' AND providerId='credential'").first('n'),0);
      assert.equal((await call('/api/email-auth',{token:secret})).status,400);
    });
    await t.test('codes verify a separate account and reject incorrect guesses and replay',async()=>{
      assert.equal((await authCall('/email-otp/send-verification-otp',{email:'guest@example.test',type:'sign-in'})).status,200);
      const otp=code();assert.equal((await authCall('/sign-in/email-otp',{email:'guest@example.test',otp:otp==='111111'?'222222':'111111'})).status,400);
      const result=await authCall('/sign-in/email-otp',{email:'guest@example.test',otp});assert.equal(result.status,200,await result.clone().text());
      assert.ok(result.headers.get('set-cookie'));
      const guest=await cloud.prepare("SELECT id,emailVerified FROM user WHERE email='guest@example.test'").first<{id:string;emailVerified:number}>();
      assert.equal(guest?.emailVerified,1);assert.notEqual(guest?.id,'owner');
      assert.equal(await cloud.prepare('SELECT count(*) n FROM trip_members WHERE user_id=?').bind(guest!.id).first('n'),0);
      assert.equal((await authCall('/sign-in/email-otp',{email:'guest@example.test',otp})).status,400);
    });
    await t.test('closed signup requires an existing account or a current owner-issued invitation',async()=>{
      await gates({WANDERLUST_PUBLIC_SIGNUP:'false'});
      const count=outbox.length;
      assert.equal((await authCall('/sign-in/magic-link',{email:'closed@example.test'})).status,403);assert.equal(outbox.length,count);
      await cloud.prepare("INSERT INTO trip_invitations(id,trip_id,email,invited_by,token_hash,expires_at,created_at) VALUES('invite','original-trip','invited@example.test','owner','test-hash','2999-01-01T00:00:00.000Z','now')").run();
      assert.equal((await authCall('/sign-in/magic-link',{email:'invited@example.test'})).status,200);
      await cloud.prepare("UPDATE trip_invitations SET revoked_at='now' WHERE id='invite'").run();
      assert.equal((await authCall('/sign-in/magic-link',{email:'invited@example.test'})).status,403);
      await cloud.prepare("UPDATE trip_invitations SET revoked_at=NULL,expires_at='2000-01-01T00:00:00.000Z' WHERE id='invite'").run();
      assert.equal((await authCall('/email-otp/send-verification-otp',{email:'invited@example.test',type:'sign-in'})).status,403);
      await cloud.prepare("UPDATE trip_invitations SET expires_at='2999-01-01T00:00:00.000Z',accepted_at='now' WHERE id='invite'").run();
      assert.equal((await authCall('/sign-in/magic-link',{email:'invited@example.test'})).status,403);
      await cloud.batch([cloud.prepare("UPDATE trip_invitations SET accepted_at=NULL WHERE id='invite'"),cloud.prepare("UPDATE trip_members SET role='editor' WHERE user_id='owner'")]);
      assert.equal((await authCall('/sign-in/magic-link',{email:'invited@example.test'})).status,403);
      assert.equal((await authCall('/sign-in/magic-link',{email:'owner@example.test'})).status,200);
    });
    await t.test('expiry, repeated guesses and concurrent confirmations remain safe on D1',async()=>{
      await gates({WANDERLUST_PUBLIC_SIGNUP:'true'});
      await authCall('/sign-in/magic-link',{email:'expired@example.test'});const expired=token();
      await cloud.prepare('UPDATE verification SET expiresAt=?').bind(Date.now()-1000).run();
      assert.equal((await call('/api/email-auth',{token:expired})).status,400);
      await authCall('/sign-in/magic-link',{email:'raced@example.test'});const raced=token();
      const results=await Promise.all([call('/api/email-auth',{token:raced}),call('/api/email-auth',{token:raced})]);
      assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
      assert.equal(await cloud.prepare("SELECT count(*) n FROM session WHERE userId=(SELECT id FROM user WHERE email='raced@example.test')").first('n'),1);
      await authCall('/email-otp/send-verification-otp',{email:'guesses@example.test',type:'sign-in'});const otp=code();
      for(let i=0;i<5;i++)assert.equal((await authCall('/sign-in/email-otp',{email:'guesses@example.test',otp:otp==='111111'?'222222':'111111'})).status,400);
      assert.notEqual((await authCall('/sign-in/email-otp',{email:'guesses@example.test',otp})).status,200);
      await authCall('/email-otp/send-verification-otp',{email:'expired-code@example.test',type:'sign-in'});const old=code();
      await cloud.prepare('UPDATE verification SET expiresAt=?').bind(Date.now()-1000).run();
      assert.notEqual((await authCall('/sign-in/email-otp',{email:'expired-code@example.test',otp:old})).status,200);
    });
    await t.test('inviting, joining and removing a verified collaborator are isolated and atomic on D1',async()=>{
      await cloud.prepare("UPDATE trip_members SET role='owner' WHERE user_id='owner'").run();
      const ownerCookie=await signIn('owner@example.test'),wrongCookie=await signIn('guest@example.test');
      await gates({WANDERLUST_PUBLIC_SIGNUP:'false'});
      const issued=await call('/api/sharing',{action:'invite',tripId:'original-trip',email:'collaborator@example.test'},ownerCookie);
      assert.equal(issued.status,200,await issued.clone().text());
      const body=await issued.json() as {url:string;emailed:boolean};assert.equal(body.emailed,true);
      const invitedToken=new URLSearchParams(new URL(body.url).hash.slice(1)).get('token')!;
      const info=await call('/api/join',{action:'info',token:invitedToken});assert.equal(info.status,200);
      assert.deepEqual(await info.json(),{title:'Preserved trip',inviter:'Original',email:'collaborator@example.test',existing:false});
      assert.equal((await call('/api/join',{action:'accept',token:invitedToken},wrongCookie)).status,403);
      const collaboratorCookie=await signIn('collaborator@example.test');
      const accepted=await Promise.all([call('/api/join',{action:'accept',token:invitedToken},collaboratorCookie),call('/api/join',{action:'accept',token:invitedToken},collaboratorCookie)]);
      assert.deepEqual(accepted.map(r=>r.status).sort(),[200,404]);
      const person=await cloud.prepare("SELECT id FROM user WHERE email='collaborator@example.test'").first<{id:string}>();
      assert.deepEqual((await cloud.prepare('SELECT trip_id,role FROM trip_members WHERE user_id=?').bind(person!.id).all()).results,[{trip_id:'original-trip',role:'editor'}]);
      assert.equal((await call('/api/sharing',{action:'invite',tripId:'original-trip',email:'another@example.test'},collaboratorCookie)).status,403);
      const state=await runtime.dispatchFetch(origin+'/api/sharing?trip=original-trip',{headers:{Cookie:collaboratorCookie}});
      assert.equal(state.status,200);const shared=await state.json() as {owner:boolean;invitations:unknown[]};assert.equal(shared.owner,false);assert.deepEqual(shared.invitations,[]);
      const tripState=await runtime.dispatchFetch(origin+'/api/data?trip=original-trip',{headers:{Cookie:collaboratorCookie}});
      assert.equal(tripState.status,200,await tripState.clone().text());assert.equal((await tripState.json() as {trip:{id:string}}).trip.id,'original-trip');
      assert.equal((await runtime.dispatchFetch(origin+'/api/data?trip=original-trip',{headers:{Cookie:wrongCookie}})).status,404);
      await cloud.batch([
        cloud.prepare("INSERT INTO activity(trip_id,actor_id,recipient_id,kind,entity_id,title,created_at,updated_at) VALUES('original-trip','owner',?,'trip','original-trip','Preserved trip',1,1)").bind(person!.id),
        cloud.prepare("INSERT INTO ai_jobs(id,trip_id,user_id,kind,brief,trip_revision,context,status,created_at,updated_at) VALUES('collaborator-job','original-trip',?,'research','Synthetic fixture',1,'{}','queued','now','now')").bind(person!.id)
      ]);
      assert.equal((await call('/api/sharing',{action:'remove',tripId:'original-trip',id:person!.id},ownerCookie)).status,200);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM trip_members WHERE user_id=?').bind(person!.id).first('n'),0);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM activity WHERE recipient_id=?').bind(person!.id).first('n'),0);
      assert.equal(await cloud.prepare("SELECT status FROM ai_jobs WHERE id='collaborator-job'").first('status'),'cancelled');
      assert.equal((await runtime.dispatchFetch(origin+'/api/sharing?trip=original-trip',{headers:{Cookie:collaboratorCookie}})).status,404);
      assert.equal((await runtime.dispatchFetch(origin+'/api/data?trip=original-trip',{headers:{Cookie:collaboratorCookie}})).status,404);
      assert.equal((await call('/api/sharing',{action:'remove',tripId:'original-trip',id:'owner'},ownerCookie)).status,400);
      await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();
      assert.equal((await call('/api/sharing',{action:'invite',tripId:'original-trip',email:'blocked@example.test'},ownerCookie)).status,503);
      assert.equal(await cloud.prepare("SELECT count(*) n FROM trip_invitations WHERE email='blocked@example.test'").first('n'),0);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
      await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();
    });
    await t.test('sign-in throttling uses Cloudflare client IP even when forwarded-for is forged',async()=>{
      await gates({WANDERLUST_PUBLIC_SIGNUP:'true'});
      const statuses:number[]=[];
      for(let attempt=0;attempt<4;attempt++){
        const response=await runtime.dispatchFetch(origin+'/api/auth/sign-in/magic-link',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'198.51.100.9','X-Forwarded-For':`203.0.113.${attempt+1}`},body:JSON.stringify({email:'rate-limit@example.test'})});
        statuses.push(response.status);
      }
      assert.deepEqual(statuses,[200,200,200,429]);
    });
    await t.test('mail failures and disabled mail reach the caller without false success',async()=>{
      failDelivery=true;
      assert.equal((await authCall('/sign-in/magic-link',{email:'guest@example.test'})).status,503);
      failDelivery=false;await gates({WANDERLUST_EMAIL_ENABLED:'false'});
      const count=outbox.length;
      assert.equal((await authCall('/email-otp/send-verification-otp',{email:'guest@example.test',type:'sign-in'})).status,503);
      assert.equal(outbox.length,count);
    });
  }finally{await runtime.dispose();}
});
