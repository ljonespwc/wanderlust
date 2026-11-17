import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import Database from 'better-sqlite3';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {databaseExport} from '../scripts/export-cloudflare';
import {createHash,createECDH,randomBytes,randomUUID} from 'node:crypto';
import {hashPassword} from 'better-auth/crypto';
import {emptyTravelStyle,styleValues,type TravelStyle} from '../src/lib/travel-style';
import {emptyFlight,emptyTrain} from '../src/lib/bookings';

test('actual passwordless auth and signup gates work in workerd with D1',async t=>{
  const bundle=await build({entryPoints:['tests/fixtures/cloudflare-auth-worker.ts'],bundle:true,write:false,metafile:true,format:'esm',platform:'node',target:'es2022',conditions:['workerd'],external:['node:*'],plugins:[{name:'cloudflare-auth',setup(build){
    build.onResolve({filter:/^@\/lib\/(auth-database|sql|app-state-reader|uploads|image-tools|public-fetch|push-key|background-dispatch)$/},args=>({path:path.resolve(`src/lib/cloudflare/${args.path.slice('@/lib/'.length)}.ts`)}));
    build.onResolve({filter:/^@google\/genai$/},()=>({path:fileURLToPath(import.meta.resolve('@google/genai/web'))}));
    build.onResolve({filter:/^cheerio$/},()=>({path:path.resolve('node_modules/cheerio/dist/browser/index.js')}));
  }}]});
  assert.ok(!Object.values(bundle.metafile.outputs).some(output=>Object.entries(output.inputs).some(([name,input])=>input.bytesInOutput>0&&(name.includes('node_modules/better-sqlite3/')||name==='src/lib/db.ts'))),'auth/sharing/data reads must not import the native database');
  const origin='https://wanderlust.test';
  const outbox:{to:string;subject:string;text:string}[]=[];let failDelivery=false,ip=1;
  let photoReleased=Promise.resolve(),releasePhoto=()=>{},photoEntered=()=>{};
  const mapCalls:{url:string;mask:string|null}[]=[];
  let mapReleased=Promise.resolve(),releaseMap=()=>{},mapEntered=()=>{};
  const foundPlace={id:'ChIJwhaler12345',displayName:{text:'The Whaler on Kaanapali Beach'},formattedAddress:'2481 Kaanapali Pkwy, Lahaina, HI 96761, USA',location:{latitude:20.923,longitude:-156.694},types:['lodging']};
  let geminiCalls=0;
  let uploadReleased=Promise.resolve(),releaseUpload=()=>{},uploadEntered=()=>{};
  let candidateReleased=Promise.resolve(),releaseCandidate=()=>{},candidateEntered=()=>{},candidateCalls=0;
  let pushReleased=Promise.resolve(),releasePush=()=>{},pushEntered=()=>{};
  const pushPair=createECDH('prime256v1');pushPair.generateKeys();
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-11-14',compatibilityFlags:['nodejs_compat'],script:bundle.outputFiles[0].text,d1Databases:['DB'],r2Buckets:['UPLOADS'],bindings:{
    BETTER_AUTH_SECRET:'isolated-workerd-auth-test-secret-not-for-live',BETTER_AUTH_URL:origin,WANDERLUST_ORIGINS:origin,
    WANDERLUST_EMAIL_ENABLED:'true',WANDERLUST_PUBLIC_SIGNUP:'true',CLOUDFLARE_ACCOUNT_ID:'test-account',CLOUDFLARE_EMAIL_TOKEN:'fake-never-sent',WANDERLUST_EMAIL_FROM:'Wanderlust <hello@wanderlust.test>',GOOGLE_MAPS_SERVER_KEY:'fake-never-sent',GEMINI_API_KEY:'fake-never-sent',
    WANDERLUST_PUSH_PUBLIC_KEY:pushPair.getPublicKey().toString('base64url'),WANDERLUST_PUSH_PRIVATE_KEY:pushPair.getPrivateKey().toString('base64url'),WANDERLUST_PUSH_SUBJECT:origin
  },outboundService:async request=>{
    if(request.url==='https://fixture-hold.invalid/photo'){photoEntered();await photoReleased;return new Response('released');}
    if(request.url==='https://fixture-hold.invalid/upload'){uploadEntered();await uploadReleased;return new Response('released');}
    if(request.url==='https://fixture-hold.invalid/candidate'){candidateCalls++;candidateEntered();await candidateReleased;return new Response('released');}
    if(request.url==='https://fixture-hold.invalid/push'){pushEntered();await pushReleased;return new Response('released');}
    if(new URL(request.url).hostname==='generativelanguage.googleapis.com'){
      geminiCalls++;assert.equal(request.headers.get('x-goog-api-key'),'fake-never-sent');assert.ok(!request.url.includes('fake-never-sent'));
      const input=await request.json() as {generationConfig?:{responseSchema?:{properties?:{trains?:unknown}}};tools?:unknown[]};
      if(input.generationConfig?.responseSchema?.properties?.trains){
        assert.ok(!input.tools?.length,'confirmation import must not make web searches');
        return Response.json({candidates:[{content:{role:'model',parts:[{text:JSON.stringify({trains:[{operator:'JR Central',trainNumber:'Nozomi 225',origin:'Tokyo',destination:'Kyoto',departure:'2027-09-06T09:12',arrival:'2027-09-06T11:25',carriage:'6',seat:'8A',confirmation:'TEST123'}]})}]}}]});
      }
      return Response.json({candidates:[{content:{role:'model',parts:[{text:JSON.stringify({message:'Synthetic draft',flights:[{...emptyFlight(),flightNumber:'AC 123',origin:'YVR',destination:'LHR',departure:'2027-04-02T20:00',arrival:'2027-04-03T13:00'}]})}]}}]});
    }
    if(['places.googleapis.com','routes.googleapis.com'].includes(new URL(request.url).hostname)){
      mapCalls.push({url:request.url,mask:request.headers.get('X-Goog-FieldMask')});mapEntered();await mapReleased;
      if(request.url.includes(':searchText'))return Response.json({places:[foundPlace]});
      if(request.url.includes(':computeRoutes'))return Response.json({routes:[{polyline:{encodedPolyline:''},legs:[{duration:'120s',distanceMeters:100}]}]});
      if(request.url.includes('/media?'))return new Response('synthetic-google-photo',{headers:{'Content-Type':'image/webp'}});
      return Response.json({...foundPlace,photos:[{name:`places/${foundPlace.id}/photos/synthetic`,authorAttributions:[{displayName:'Fixture author'}]}]});
    }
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
    const call=(route:string,body:unknown,cookie='',requestOrigin=origin)=>runtime.dispatchFetch(origin+route,{method:'POST',headers:{Origin:requestOrigin,'Content-Type':'application/json','CF-Connecting-IP':`192.0.${Math.floor(ip/254)}.${(ip++%254)+1}`,'X-Forwarded-For':'203.0.113.1',Cookie:cookie},body:JSON.stringify(body)});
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
    const uploadMedia=async(tripId:string,ideaId:string|null,cookie:string)=>{
      const body=new FormData();body.set('trip_id',tripId);if(ideaId)body.set('idea_id',ideaId);body.set('make_cover','1');body.set('file',new File(['synthetic-image'],'trip.png',{type:'image/png'}));
      const request=new Request(origin+'/api/media',{method:'POST',headers:{Origin:origin,Cookie:cookie},body});
      return runtime.dispatchFetch(request.url,{method:'POST',headers:Object.fromEntries(request.headers),body:new Uint8Array(await request.arrayBuffer())});
    };
    await t.test('contact delivers through the Worker with atomic D1 limits and honest failures',async()=>{
      const body={name:'Visitor',email:'contact@example.test',message:'A useful question.',website:''};
      const responses=await Promise.all(Array.from({length:6},()=>call('/api/contact',body)));
      assert.equal(responses.filter(r=>r.status===200).length,3);
      assert.equal(responses.filter(r=>r.status===429).length,3);
      assert.equal(outbox.at(-1)!.to,'hello@wanderlust.day');
      assert.equal((await call('/api/contact',{...body,email:'bad'})).status,400);
      assert.equal((await call('/api/contact',body,'','https://wrong.test')).status,403);
      failDelivery=true;
      assert.equal((await call('/api/contact',{...body,email:'contact-failure@example.test'})).status,503);
      failDelivery=false;
    });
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
    await t.test('public pages and R2 photo URLs retain privacy, optimistic versions and revocation',async()=>{
      const ownerCookie=await signIn('owner@example.test'),guestCookie=await signIn('guest@example.test');
      await cloud.batch([
        cloud.prepare("INSERT INTO trip_members SELECT 'original-trip',id,'editor' FROM user WHERE email='guest@example.test'"),
        cloud.prepare("INSERT INTO trip_days VALUES('page-day','original-trip','A day','2027-01-02',1)"),
        cloud.prepare("INSERT INTO ideas(id,trip_id,title,category,note,details,contributor_id,created_at,updated_at) VALUES('page-walk','original-trip','A scenic walk','hike','SECRET-NOTE',?,'owner','now','now')").bind(JSON.stringify({distance:4,duration:2,confirmation:'SECRET-CONFIRMATION',price:'SECRET-PRICE'})),
        cloud.prepare("INSERT INTO ideas(id,trip_id,title,category,contributor_id,created_at,updated_at) VALUES('page-hidden','original-trip','SECRET-HIDDEN','food','owner','now','now')"),
        cloud.prepare("INSERT INTO day_items VALUES('page-item','page-day','page-walk','SECRET-TIME',1)"),
        cloud.prepare("INSERT INTO day_items VALUES('hidden-item','page-day','page-hidden','',2)"),
        cloud.prepare("INSERT INTO media(id,trip_id,idea_id,filename,thumbnail,mime,source_url,created_at) VALUES('visible-photo','original-trip','page-walk','visible.webp','visible-thumb.webp','image/webp','https://example.com/?secret=SECRET','now')"),
        cloud.prepare("INSERT INTO media(id,trip_id,idea_id,filename,thumbnail,mime,created_at) VALUES('hidden-photo','original-trip','page-hidden','hidden.webp','hidden-thumb.webp','image/webp','now')")
      ]);
      const uploads=await runtime.getR2Bucket('UPLOADS');await uploads.put('visible.webp','synthetic-private-image');await uploads.put('visible-thumb.webp','synthetic-thumb');
      const settings=()=>runtime.dispatchFetch(origin+'/api/trip-page?trip=original-trip',{headers:{Cookie:ownerCookie}});
      const initial=await (await settings()).json() as {version:number;options:Record<string,unknown>};
      assert.equal((await runtime.dispatchFetch(origin+'/api/trip-page?trip=original-trip',{headers:{Cookie:guestCookie}})).status,403);
      const options={...initial.options,showPhotos:true,excludedIdeas:['page-hidden'],intro:'Our trip'};
      const save=async(version:number,action:string,next?:unknown)=>call('/api/trip-page',{tripId:'original-trip',version,action,options:next},ownerCookie);
      const created=await save(0,'save',options);assert.equal(created.status,200,await created.clone().text());
      type Saved={version:number;url:string;options:Record<string,unknown>};
      const firstPage=await created.json() as Saved;
      const pageToken=(saved:Saved)=>new URL(saved.url).pathname.split('/').at(-1)!;
      const publicPage=(token:string)=>runtime.dispatchFetch(origin+'/fixture/public-page/'+token);
      const photo=(token:string,id='visible-photo')=>runtime.dispatchFetch(origin+`/api/trip-page/${token}/media/${id}?full=1`);
      const firstToken=pageToken(firstPage),projected=await publicPage(firstToken);assert.equal(projected.status,200);
      const text=await projected.text();assert.ok(text.includes('A scenic walk'));assert.ok(!text.includes('SECRET'));assert.ok(!text.includes('visible.webp'));
      assert.equal((await photo(firstToken,'hidden-photo')).status,404);
      const image=await photo(firstToken);assert.equal(image.status,200);assert.match(image.headers.get('cache-control')!,/no-store/);assert.equal(await image.text(),'synthetic-private-image');
      const raced=await Promise.all([save(firstPage.version,'save',{...options,intro:'First writer'}),save(firstPage.version,'save',{...options,intro:'Second writer'})]);
      assert.deepEqual(raced.map(r=>r.status).sort(),[200,409]);
      const current=await (await settings()).json() as Saved;
      const replaced=await save(current.version,'replace');assert.equal(replaced.status,200);const replacement=await replaced.json() as Saved,newToken=pageToken(replacement);assert.notEqual(newToken,firstToken);
      assert.equal((await publicPage(firstToken)).status,404);assert.equal((await photo(firstToken)).status,404);assert.equal((await photo(newToken)).status,200);
      const hidden=await save(replacement.version,'save',{...replacement.options,showPhotos:false});assert.equal(hidden.status,200);const noPhotos=await hidden.json() as Saved;
      assert.equal((await photo(newToken)).status,404);
      const enabled=await save(noPhotos.version,'save',{...noPhotos.options,showPhotos:true});assert.equal(enabled.status,200);const withPhotos=await enabled.json() as Saved;
      const entered=new Promise<void>(resolve=>{photoEntered=resolve;});photoReleased=new Promise<void>(resolve=>{releasePhoto=resolve;});
      await call('/fixture/photo-gate',{hold:true});const inFlight=photo(newToken);
      let timeout:ReturnType<typeof setTimeout>|undefined;
      try{
        await Promise.race([entered,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Photo read did not reach the I/O boundary.')),5000);})]);
        const stopped=await save(withPhotos.version,'disable');assert.equal(stopped.status,200);
      }finally{clearTimeout(timeout);releasePhoto();await call('/fixture/photo-gate',{hold:false});}
      assert.equal((await inFlight).status,404,'revocation during R2 I/O must not return the already-read bytes');
      assert.equal((await publicPage(newToken)).status,404);assert.equal((await photo(newToken)).status,404);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('private media and avatars enforce current membership, household and object visibility',async()=>{
      const ownerCookie=await signIn('owner@example.test'),guestCookie=await signIn('guest@example.test'),otherCookie=await signIn('collaborator@example.test');
      const get=(route:string,cookie=guestCookie)=>runtime.dispatchFetch(origin+route,{headers:{Cookie:cookie}});
      const imageId='00000000-0000-4000-8000-000000000001',avatarPath='/api/avatar/'+imageId;
      const uploads=await runtime.getR2Bucket('UPLOADS');await uploads.put('avatar-'+imageId+'.webp','synthetic-avatar');
      await cloud.prepare("UPDATE user SET image=? WHERE id='owner'").bind(avatarPath).run();
      assert.equal((await get('/api/media/visible-photo','')).status,401);
      assert.equal((await get('/api/media/visible-photo',otherCookie)).status,404);
      const thumb=await get('/api/media/visible-photo');assert.equal(thumb.status,200);assert.equal(await thumb.text(),'synthetic-thumb');assert.match(thumb.headers.get('cache-control')!,/no-store/);assert.equal(thumb.headers.get('vary'),'Cookie');
      assert.equal(await (await get('/api/media/visible-photo?full=1')).text(),'synthetic-private-image');
      assert.equal((await get(avatarPath)).status,200);assert.equal((await get(avatarPath,otherCookie)).status,404);
      async function revokeDuringRead(route:string,revoke:()=>Promise<unknown>){
        const entered=new Promise<void>(resolve=>{photoEntered=resolve;});photoReleased=new Promise<void>(resolve=>{releasePhoto=resolve;});
        await call('/fixture/photo-gate',{hold:true});const inFlight=get(route);let timeout:ReturnType<typeof setTimeout>|undefined;
        try{await Promise.race([entered,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('No object read.')),5000);})]);await revoke();}
        finally{clearTimeout(timeout);releasePhoto();await call('/fixture/photo-gate',{hold:false});}
        assert.equal((await inFlight).status,404);
      }
      const guest=await cloud.prepare("SELECT id FROM user WHERE email='guest@example.test'").first<{id:string}>();
      await revokeDuringRead('/api/media/visible-photo',()=>call('/api/sharing',{action:'remove',tripId:'original-trip',id:guest!.id},ownerCookie));
      assert.equal((await get(avatarPath)).status,404);assert.equal((await get('/api/media/visible-photo')).status,404);
      await cloud.prepare("UPDATE user SET profile_group='fixture-household' WHERE id='owner' OR email='guest@example.test'").run();
      assert.equal((await get(avatarPath)).status,200,'household visibility does not require a trip');
      await revokeDuringRead(avatarPath,()=>cloud.prepare("UPDATE user SET image=NULL WHERE id='owner'").run());
      await cloud.prepare('UPDATE user SET profile_group=NULL').run();await uploads.delete('avatar-'+imageId+'.webp');
    });
    await t.test('avatar replacement and removal commit atomically and clean up only superseded R2 objects',async()=>{
      const cookie=await signIn('owner@example.test'),uploads=await runtime.getR2Bucket('UPLOADS');
      const current=()=>cloud.prepare("SELECT image FROM user WHERE id='owner'").first<string|null>('image');
      const names=async()=>(await uploads.list()).objects.map(o=>o.key).filter(key=>key.startsWith('avatar-')).sort();
      const filename=(image:string)=>'avatar-'+image.split('/').at(-1)+'.webp';
      const save=async()=>{const body=new FormData();body.set('file',new File(['synthetic-image'],'avatar.png',{type:'image/png'}));body.set('user_id','someone-else');const request=new Request(origin+'/api/avatar',{method:'POST',headers:{Origin:origin,Cookie:cookie},body});return runtime.dispatchFetch(request.url,{method:'POST',headers:Object.fromEntries(request.headers),body:new Uint8Array(await request.arrayBuffer())});};
      const saved=await save();assert.equal(saved.status,200,await saved.clone().text());const firstImage=(await saved.json() as {image:string}).image;
      assert.equal(await current(),firstImage);assert.deepEqual(await names(),[filename(firstImage)]);
      const concurrent=await Promise.all([save(),save()]);assert.deepEqual(concurrent.map(r=>r.status),[200,200]);
      const lastImage=await current();assert.ok(lastImage);assert.deepEqual(await names(),[filename(lastImage)]);
      await cloud.exec("CREATE TRIGGER fail_avatar BEFORE UPDATE OF image ON user BEGIN SELECT RAISE(ABORT,'synthetic avatar failure'); END");
      assert.equal((await save()).status,500);assert.equal(await current(),lastImage);assert.deepEqual(await names(),[filename(lastImage)]);
      await cloud.exec('DROP TRIGGER fail_avatar');
      await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();
      assert.equal((await save()).status,503);
      const remove=()=>runtime.dispatchFetch(origin+'/api/avatar',{method:'DELETE',headers:{Origin:origin,Cookie:cookie}});
      assert.equal((await remove()).status,503);assert.equal(await current(),lastImage);
      await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();
      assert.equal((await remove()).status,200);assert.equal(await current(),null);assert.deepEqual(await names(),[]);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('a lost D1 commit response never deletes an avatar that the database saved',async()=>{
      const cookie=await signIn('owner@example.test'),uploads=await runtime.getR2Bucket('UPLOADS');
      await gates({TEST_AVATAR_RESPONSE_LOST:'1'});
      const body=new FormData();body.set('file',new File(['synthetic-image'],'avatar.png',{type:'image/png'}));
      const request=new Request(origin+'/api/avatar',{method:'POST',headers:{Origin:origin,Cookie:cookie},body});
      const response=await runtime.dispatchFetch(request.url,{method:'POST',headers:Object.fromEntries(request.headers),body:new Uint8Array(await request.arrayBuffer())});
      assert.equal(response.status,500);
      const image=await cloud.prepare("SELECT image FROM user WHERE id='owner'").first<string>('image');assert.ok(image);
      const filename='avatar-'+image.split('/').at(-1)+'.webp';assert.ok(await uploads.head(filename),'uncertain response must preserve the potentially committed object');
      assert.equal((await runtime.dispatchFetch(origin+image,{headers:{Cookie:cookie}})).status,200);
      await gates({TEST_AVATAR_RESPONSE_LOST:'0'});
      assert.equal((await runtime.dispatchFetch(origin+'/api/avatar',{method:'DELETE',headers:{Origin:origin,Cookie:cookie}})).status,200);assert.equal(await uploads.head(filename),null);
    });
    await t.test('companion settings and activity preserve personal state, cutoffs and concurrent merges',async()=>{
      const cookie=await signIn('owner@example.test'),guestCookie=await signIn('guest@example.test');
      const act=(action:string,data:unknown,session=cookie)=>call('/fixture/companion',{action,data},session);
      const state=async(session=cookie)=>(await (await runtime.dispatchFetch(origin+'/api/data',{headers:{Cookie:session}})).json()) as {companion:{preferences:{guide:Record<string,unknown>;dismissedCards:Record<string,number>;mutedTrips:string[]};unread:number}};
      const patches=await Promise.all([act('guide',{mode:'active',reactionsSeen:true,added:true,reacted:true}),act('guide',{planSeen:true,scoutSeen:true})]);assert.deepEqual(patches.map(r=>r.status),[200,200]);
      const guide=(await state()).companion.preferences.guide;assert.equal(guide.mode,'active');assert.equal(guide.reactionsSeen,true);assert.equal(guide.planSeen,true);assert.equal(guide.scoutSeen,true);assert.equal(guide.added,false);assert.equal(guide.reacted,false);
      assert.equal((await state(guestCookie)).companion.preferences.guide.planSeen,false);
      const prefs={timezone:'America/Vancouver',quietStart:'22:00',quietEnd:'08:00',categories:['ideas','ideas','plan'],mutedTrips:['original-trip']};
      assert.equal((await act('preferences',prefs)).status,200);assert.deepEqual((await state()).companion.preferences.mutedTrips,['original-trip']);
      assert.equal((await act('preferences',{...prefs,mutedTrips:['original-trip','missing']})).status,404);assert.deepEqual((await state()).companion.preferences.mutedTrips,['original-trip']);
      assert.equal((await act('preferences',prefs,guestCookie)).status,404);assert.equal((await act('preferences',{...prefs,timezone:'invalid-timezone'})).status,400);
      await cloud.batch([
        cloud.prepare("INSERT INTO trips(id,title,created_at,updated_at) VALUES('quoted.\"trip','Other fixture','now','now')"),
        cloud.prepare("INSERT INTO trip_members VALUES('quoted.\"trip','owner','owner')"),
        ...Array.from({length:205},(_,index)=>cloud.prepare("INSERT INTO activity(trip_id,actor_id,recipient_id,kind,entity_id,title,created_at,updated_at) VALUES('original-trip',NULL,'owner','comment',?,'Fixture',?,?)").bind('fixture-'+index,index+1,index+1)),
        cloud.prepare("INSERT INTO activity(trip_id,actor_id,recipient_id,kind,entity_id,title,created_at,updated_at) VALUES('quoted.\"trip',NULL,'owner','comment','second','Fixture',500,500)")
      ]);
      const page=await runtime.dispatchFetch(origin+'/api/activity',{headers:{Cookie:cookie}});assert.equal(page.status,200);assert.match(page.headers.get('cache-control')!,/no-store/);
      const first=await page.json() as {items:{id:number;updated_at:number}[];hasMore:boolean};assert.equal(first.items.length,200);assert.equal(first.hasMore,true);
      const older=await runtime.dispatchFetch(origin+'/api/activity?before='+first.items.at(-1)!.updated_at,{headers:{Cookie:cookie}});const rest=await older.json() as {items:unknown[];hasMore:boolean};assert.equal(rest.items.length,6);assert.equal(rest.hasMore,false);
      const id=first.items[0].id;assert.equal((await act('readActivity',{items:[{id,version:500}]},guestCookie)).status,200);assert.equal(await cloud.prepare('SELECT read_at FROM activity WHERE id=?').bind(id).first('read_at'),null);
      await cloud.prepare('UPDATE activity SET updated_at=501 WHERE id=?').bind(id).run();
      assert.equal((await act('readActivity',{through:205,items:[{id,version:500}]})).status,200);assert.equal((await state()).companion.unread,1);
      const dismiss=await Promise.all([act('dismissActivity',{tripId:'original-trip',through:999}),act('dismissActivity',{tripId:'quoted.\"trip',through:500})]);assert.deepEqual(dismiss.map(r=>r.status),[200,200]);
      assert.deepEqual((await state()).companion.preferences.dismissedCards,{'original-trip':205,'quoted.\"trip':500});
      await act('dismissActivity',{tripId:'original-trip',through:10});assert.equal((await state()).companion.preferences.dismissedCards['original-trip'],205);
      await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();assert.equal((await act('guide',{mode:'done'})).status,503);assert.equal((await state()).companion.preferences.guide.mode,'active');
      await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('travel style keeps personal, household and trip scopes with atomic version and activity writes',async()=>{
      const cookie=await signIn('owner@example.test'),guestCookie=await signIn('guest@example.test');
      const save=(values:unknown,session=cookie)=>call('/fixture/companion',{action:'saveTravelStyle',data:values},session);
      const values={...styleValues(emptyTravelStyle()),version:0,dietary:'Synthetic preference'};
      const personal=await save(values);assert.equal(personal.status,200,await personal.clone().text());assert.equal(await cloud.prepare("SELECT count(*) n FROM app_settings WHERE key='travel-style:user:owner'").first('n'),1);
      assert.equal(await cloud.prepare("SELECT count(*) n FROM app_settings WHERE key='shared-travel-style'").first('n'),0);
      await cloud.prepare("UPDATE user SET profile_group='original-household' WHERE id='owner' OR email='guest@example.test'").run();
      assert.equal((await save({...values,dietary:'Household fixture'})).status,200);
      assert.equal((await save(values,guestCookie)).status,409);
      const trip={...values,trip_id:'original-trip'};
      assert.equal((await save(trip,guestCookie)).status,404);
      await cloud.prepare("INSERT INTO trip_members SELECT 'original-trip',id,'editor' FROM user WHERE email='guest@example.test'").run();
      const raced=await Promise.all([save(trip),save({...trip,dietary:'Other writer'})]);assert.deepEqual(raced.map(r=>r.status).sort(),[200,409]);
      const row=await cloud.prepare("SELECT value FROM app_settings WHERE key='travel-style:trip:original-trip'").first<string>('value'),current=JSON.parse(row!) as TravelStyle;
      assert.equal(current.version,1);assert.equal(await cloud.prepare("SELECT count(*) n FROM activity WHERE kind='travel_style'").first('n'),1);
      assert.equal((await save({...styleValues(current),version:current.version,trip_id:'original-trip'})).status,200);assert.equal(await cloud.prepare("SELECT count(*) n FROM activity WHERE kind='travel_style'").first('n'),1);
      await cloud.exec("CREATE TRIGGER fail_style_event BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'synthetic style event failure'); END");
      assert.equal((await save({...trip,version:1,dietary:'Must roll back'})).status,500);
      assert.equal(await cloud.prepare("SELECT value FROM app_settings WHERE key='travel-style:trip:original-trip'").first('value'),row);
      await cloud.exec('DROP TRIGGER fail_style_event');
      await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();assert.equal((await save({...trip,version:1})).status,503);
      await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
      await cloud.prepare('UPDATE user SET profile_group=NULL').run();
    });
    await t.test('an invited collaborator creates independent trips while existing household ownership is preserved',async()=>{
      const ownerCookie=await signIn('owner@example.test'),guestCookie=await signIn('guest@example.test');
      const act=(action:string,data:unknown,cookie=guestCookie)=>call('/fixture/companion',{action,data},cookie);
      const guest=await cloud.prepare("SELECT id FROM user WHERE email='guest@example.test'").first<{id:string}>();
      const personal={...styleValues(emptyTravelStyle()),version:0,dietary:'Guest personal fixture'};
      assert.equal((await act('saveTravelStyle',personal)).status,200);
      const created=await act('createTrip',{title:'Guest independent trip',destination:'Synthetic destination'});assert.equal(created.status,200,await created.clone().text());const {tripId}=await created.json() as {tripId:string};
      assert.deepEqual((await cloud.prepare('SELECT user_id,role FROM trip_members WHERE trip_id=?').bind(tripId).all()).results,[{user_id:guest!.id,role:'owner'}]);
      const inherited=await cloud.prepare('SELECT value FROM app_settings WHERE key=?').bind('travel-style:trip:'+tripId).first<string>('value');assert.equal(JSON.parse(inherited!).dietary,personal.dietary);
      assert.equal((await runtime.dispatchFetch(origin+'/api/data?trip='+tripId,{headers:{Cookie:ownerCookie}})).status,404);
      assert.equal((await runtime.dispatchFetch(origin+'/api/data?trip='+tripId,{headers:{Cookie:guestCookie}})).status,200);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM activity WHERE trip_id=?').bind(tripId).first('n'),0);
      assert.equal((await act('createTrip',{title:'Invalid dates',start_date:'2027-02-02',end_date:'2027-01-01'})).status,400);
      await cloud.prepare("UPDATE user SET profile_group='original-household' WHERE id='owner' OR email='collaborator@example.test'").run();
      const household=await act('createTrip',{title:'Household fixture'},ownerCookie);assert.equal(household.status,200);const householdId=(await household.json() as {tripId:string}).tripId;
      assert.equal(await cloud.prepare('SELECT count(*) n FROM trip_members WHERE trip_id=?').bind(householdId).first('n'),2);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM activity WHERE trip_id=?').bind(householdId).first('n'),1);
      const inheritedHousehold=await cloud.prepare('SELECT value FROM app_settings WHERE key=?').bind('travel-style:trip:'+householdId).first<string>('value');assert.equal(JSON.parse(inheritedHousehold!).dietary,'Household fixture');
      const count=await cloud.prepare('SELECT count(*) n FROM trips').first('n');
      await cloud.exec("CREATE TRIGGER fail_created_trip_event BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'synthetic creation event failure'); END");
      assert.equal((await act('createTrip',{title:'Must roll back'},ownerCookie)).status,500);assert.equal(await cloud.prepare('SELECT count(*) n FROM trips').first('n'),count);
      assert.equal(await cloud.prepare("SELECT count(*) n FROM app_settings WHERE key LIKE 'travel-style:trip:%' AND substr(key,19) NOT IN (SELECT id FROM trips)").first('n'),0);
      await cloud.exec('DROP TRIGGER fail_created_trip_event');
      await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();assert.equal((await act('createTrip',{title:'Blocked'})).status,503);assert.equal(await cloud.prepare('SELECT count(*) n FROM trips').first('n'),count);
      await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();await cloud.prepare('UPDATE user SET profile_group=NULL').run();
    });
    await t.test('trip edits atomically reject stale versions and revoked members without orphan activity',async()=>{
      const ownerCookie=await signIn('owner@example.test'),guestCookie=await signIn('guest@example.test');
      const act=(action:string,data:unknown,cookie=ownerCookie)=>call('/fixture/companion',{action,data},cookie);
      const created=await act('createTrip',{title:'Edit fixture'});assert.equal(created.status,200);const {tripId}=await created.json() as {tripId:string};
      await cloud.prepare("INSERT INTO trip_members SELECT ?,id,'editor' FROM user WHERE email='guest@example.test'").bind(tripId).run();
      const input={id:tripId,revision:1,title:'First edit',destination:'Fixture',description:'',start_date:null,end_date:null,archived:false};
      const raced=await Promise.all([act('editTrip',input),act('editTrip',{...input,title:'Other edit'},guestCookie)]);assert.deepEqual(raced.map(r=>r.status).sort(),[200,409]);
      const current=()=>cloud.prepare('SELECT title,destination,description,start_date,end_date,archived,revision FROM trips WHERE id=?').bind(tripId).first<Record<string,string|number|null>>();
      const eventCount=()=>cloud.prepare('SELECT count(*) n FROM activity WHERE trip_id=?').bind(tripId).first('n');
      let trip=await current();assert.equal(trip!.revision,2);assert.equal(await eventCount(),1);
      assert.equal((await act('editTrip',{...trip,id:tripId,archived:false})).status,200);trip=await current();assert.equal(trip!.revision,3);assert.equal(await eventCount(),1,'identical fields do not invent activity');
      await cloud.exec("CREATE TRIGGER fail_trip_update BEFORE UPDATE ON trips BEGIN SELECT RAISE(ABORT,'synthetic trip update failure'); END");
      assert.equal((await act('editTrip',{...trip,id:tripId,archived:false,title:'Must roll back'})).status,500);assert.deepEqual(await current(),trip);assert.equal(await eventCount(),1);
      await cloud.exec('DROP TRIGGER fail_trip_update');
      await cloud.prepare("DELETE FROM trip_members WHERE trip_id=? AND user_id=(SELECT id FROM user WHERE email='guest@example.test')").bind(tripId).run();
      assert.equal((await act('editTrip',{...trip,id:tripId,archived:false,title:'Revoked'},guestCookie)).status,404);assert.deepEqual(await current(),trip);
      await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();assert.equal((await act('editTrip',{...trip,id:tripId,archived:true})).status,503);assert.deepEqual(await current(),trip);
      await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();assert.equal((await act('editTrip',{...trip,id:tripId,archived:true})).status,200);assert.equal((await current())!.archived,1);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('idea retry receipts admit one creation with its revision, guide and activity effects',async()=>{
      const ownerCookie=await signIn('owner@example.test'),guestCookie=await signIn('guest@example.test');
      const act=(action:string,data:unknown,cookie=ownerCookie)=>call('/fixture/companion',{action,data},cookie);
      const created=await act('createTrip',{title:'Idea fixture'});assert.equal(created.status,200);const {tripId}=await created.json() as {tripId:string};
      await cloud.prepare("INSERT INTO trip_members SELECT ?,id,'editor' FROM user WHERE email='guest@example.test'").bind(tripId).run();
      const values={trip_id:tripId,entry_id:randomUUID(),title:'A real saved idea',category:'activity',details:{price:'12.50',currency:'CAD'}};
      const raced=await Promise.all([act('createIdea',values),act('createIdea',values)]);assert.deepEqual(raced.map(r=>r.status),[200,200]);
      const bodies=await Promise.all(raced.map(r=>r.json()));assert.deepEqual(bodies[0],bodies[1]);
      const ideaId=(bodies[0] as {ideaId:string}).ideaId;
      assert.equal(await cloud.prepare('SELECT count(*) n FROM ideas WHERE trip_id=?').bind(tripId).first('n'),1);
      assert.equal(await cloud.prepare('SELECT revision FROM trips WHERE id=?').bind(tripId).first('revision'),2);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM activity WHERE trip_id=?').bind(tripId).first('n'),1);
      const details=JSON.parse((await cloud.prepare('SELECT details FROM ideas WHERE id=?').bind(ideaId).first<string>('details'))!);assert.equal(details.amount_minor,1250);assert.equal(details.currency_digits,2);assert.equal(details.price,undefined);
      assert.equal(await cloud.prepare("SELECT json_extract(guide,'$.added') n FROM companion_preferences WHERE user_id='owner'").first('n'),1);
      const replay=await act('createIdea',{...values,title:'Retry must not overwrite',details:{price:'invalid'}});assert.equal(replay.status,200);assert.deepEqual(await replay.json(),bodies[0]);
      assert.equal(await cloud.prepare('SELECT title FROM ideas WHERE id=?').bind(ideaId).first('title'),values.title);
      await cloud.prepare("DELETE FROM trip_members WHERE trip_id=? AND user_id=(SELECT id FROM user WHERE email='guest@example.test')").bind(tripId).run();
      assert.equal((await act('createIdea',values,guestCookie)).status,404);
      const rejectedEntry=randomUUID(),revision=await cloud.prepare('SELECT revision FROM trips WHERE id=?').bind(tripId).first('revision');
      await cloud.exec("CREATE TRIGGER fail_idea_guide BEFORE UPDATE ON companion_preferences BEGIN SELECT RAISE(ABORT,'synthetic idea guide failure'); END");
      assert.equal((await act('createIdea',{...values,entry_id:rejectedEntry})).status,500);
      assert.equal(await cloud.prepare('SELECT revision FROM trips WHERE id=?').bind(tripId).first('revision'),revision);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM ideas WHERE trip_id=?').bind(tripId).first('n'),1);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM creation_receipts WHERE entry_id=?').bind(rejectedEntry).first('n'),0);
      await cloud.exec('DROP TRIGGER fail_idea_guide');
      await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();assert.equal((await act('createIdea',values)).status,503);
      await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('reactions, shared priorities and comments preserve concurrent contributions and transactional activity',async()=>{
      const ownerCookie=await signIn('owner@example.test'),guestCookie=await signIn('guest@example.test');
      const act=(action:string,data:unknown,cookie=ownerCookie)=>call('/fixture/companion',{action,data},cookie);
      const created=await act('createTrip',{title:'Feedback fixture'});assert.equal(created.status,200);const {tripId}=await created.json() as {tripId:string};
      await cloud.prepare("INSERT INTO trip_members SELECT ?,id,'editor' FROM user WHERE email='guest@example.test'").bind(tripId).run();
      const saved=await act('createIdea',{trip_id:tripId,title:'Feedback idea',category:'activity'});assert.equal(saved.status,200);const {ideaId}=await saved.json() as {ideaId:string};
      await cloud.prepare('DELETE FROM activity WHERE trip_id=?').bind(tripId).run();
      const reaction=(response:string|null,cookie=ownerCookie)=>act('reaction',{idea_id:ideaId,response},cookie);
      const races=await Promise.all([reaction('love'),reaction('love',guestCookie)]);assert.deepEqual(races.map(r=>r.status),[200,200]);
      assert.equal(await cloud.prepare("SELECT count(*) n FROM reactions WHERE idea_id=? AND response='love'").bind(ideaId).first('n'),2);
      assert.equal(await cloud.prepare("SELECT count(*) n FROM activity WHERE trip_id=? AND kind='both'").bind(tripId).first('n'),1);
      assert.equal((await act('priority',{idea_id:ideaId,enabled:true})).status,200);
      const revision=()=>cloud.prepare('SELECT revision FROM trips WHERE id=?').bind(tripId).first('revision');
      const stable=await revision();assert.equal((await act('priority',{idea_id:ideaId,enabled:true},guestCookie)).status,200);assert.equal(await revision(),stable);
      assert.equal((await reaction('pass',guestCookie)).status,200);
      assert.equal((await act('priority',{idea_id:ideaId,enabled:true})).status,409);
      assert.equal(await cloud.prepare('SELECT SUM(must_do) n FROM reactions WHERE idea_id=?').bind(ideaId).first('n'),1);
      assert.equal((await act('priority',{idea_id:ideaId,enabled:false},guestCookie)).status,200);
      assert.equal(await cloud.prepare('SELECT SUM(must_do) n FROM reactions WHERE idea_id=?').bind(ideaId).first('n'),0);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM ideas WHERE id=?').bind(ideaId).first('n'),1,'passing retains the saved idea');
      await reaction(null);await reaction(null,guestCookie);await cloud.prepare('DELETE FROM activity WHERE trip_id=?').bind(tripId).run();
      await reaction('love');await reaction(null);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM activity WHERE trip_id=?').bind(tripId).first('n'),0,'Undo removes only the coalesced reaction event');
      const comments=await Promise.all([act('comment',{idea_id:ideaId,body:'First comment'}),act('comment',{idea_id:ideaId,body:'Second comment'},guestCookie)]);assert.deepEqual(comments.map(r=>r.status),[200,200]);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM comments WHERE idea_id=?').bind(ideaId).first('n'),2);
      assert.equal(await cloud.prepare("SELECT count(*) n FROM activity WHERE trip_id=? AND kind='comment'").bind(tripId).first('n'),2);
      const beforeFailure=await revision();await cloud.exec("CREATE TRIGGER fail_feedback_event BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'synthetic feedback event failure'); END");
      assert.equal((await act('comment',{idea_id:ideaId,body:'Must roll back'})).status,500);assert.equal(await revision(),beforeFailure);assert.equal(await cloud.prepare('SELECT count(*) n FROM comments WHERE idea_id=?').bind(ideaId).first('n'),2);
      await cloud.exec('DROP TRIGGER fail_feedback_event');
      await cloud.prepare("DELETE FROM trip_members WHERE trip_id=? AND user_id=(SELECT id FROM user WHERE email='guest@example.test')").bind(tripId).run();assert.equal((await reaction('love',guestCookie)).status,404);
      await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();assert.equal((await reaction('love')).status,503);
      await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('D1 calendar setup, date cascades and Undo retain booked travel and saved ideas',async()=>{
      const ownerCookie=await signIn('owner@example.test');
      const act=(action:string,data:unknown)=>call('/fixture/companion',{action,data},ownerCookie);
      const created=await act('createTrip',{title:'Calendar fixture',start_date:'2027-01-01',end_date:'2027-01-05'});
      assert.equal(created.status,200);const {tripId}=await created.json() as {tripId:string};
      await cloud.prepare("INSERT INTO trip_members SELECT ?,id,'editor' FROM user WHERE email='guest@example.test'").bind(tripId).run();
      const setup={trip_id:tripId,start_date:'2027-01-01',end_date:'2027-01-05'};
      const raced=await Promise.all([act('createTripDays',setup),act('createTripDays',setup)]);assert.deepEqual(raced.map(r=>r.status),[200,200]);
      assert.equal(await cloud.prepare("SELECT count(*) n FROM activity WHERE trip_id=? AND kind='day'").bind(tripId).first('n'),1);
      type CalendarDay={id:string;title:string;date:string;position:number};
      const days=async()=>(await cloud.prepare('SELECT id,title,date,position FROM trip_days WHERE trip_id=? ORDER BY position,id').bind(tripId).all<CalendarDay>()).results;
      const revision=()=>cloud.prepare('SELECT revision FROM trips WHERE id=?').bind(tripId).first<number>('revision');
      const original=await days();assert.equal(original.length,5);assert.equal(await revision(),2);
      const add={trip_id:tripId,entry_id:randomUUID(),title:'Extra day',date:'2027-01-07'};
      const retries=await Promise.all([act('addDay',add),act('addDay',add)]);assert.deepEqual(retries.map(r=>r.status),[200,200]);
      assert.deepEqual(await retries[0].json(),await retries[1].json());assert.equal((await days()).length,6);
      const idea=async(title:string,category:string,booked=false)=>{const r=await act('createIdea',{trip_id:tripId,title,category,booked});assert.equal(r.status,200,await r.clone().text());return (await r.json() as {ideaId:string}).ideaId;};
      const flight=await idea('Booked flight','flight',true),walk=await idea('Flexible walk','activity');
      assert.equal((await act('schedule',{idea_id:flight,day_id:original[2].id,timing:'09:00'})).status,200);
      assert.equal((await act('schedule',{idea_id:walk,day_id:original[0].id,timing:'Afternoon'})).status,200);
      await act('reaction',{idea_id:walk,response:'love'});await act('comment',{idea_id:walk,body:'Keep this saved note'});
      const before=await days(),ids=before.map(day=>day.id),requested=[...ids.slice(1,4),ids[0],...ids.slice(4)];
      const moved=await act('reorderDays',{trip_id:tripId,revision:await revision(),day_ids:requested,cascade:true,moved_id:ids[0]});
      assert.equal(moved.status,200,await moved.clone().text());const after=await days();
      assert.deepEqual(after.map(day=>day.date),before.map(day=>day.date));assert.deepEqual(after[2],before[2]);
      assert.equal(after[3].id,ids[0]);assert.equal(after[3].date,'2027-01-04');
      assert.equal(await cloud.prepare('SELECT day_id FROM day_items WHERE idea_id=?').bind(flight).first('day_id'),ids[2]);
      const undoRevision=await revision(),undo={trip_id:tripId,revision:undoRevision,day_ids:ids,restore:before};
      assert.equal((await act('reorderDays',undo)).status,200);assert.deepEqual(await days(),before);
      assert.equal((await act('reorderDays',undo)).status,409);
      assert.equal((await act('reorderDays',{trip_id:tripId,revision:await revision(),day_ids:requested,cascade:true,moved_id:ids[2]})).status,400);
      assert.equal((await act('schedule',{idea_id:walk,day_id:null,expected:{day_id:ids[0],timing:'Afternoon'}})).status,200);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM ideas WHERE id=?').bind(walk).first('n'),1);
      assert.equal((await act('schedule',{idea_id:walk,day_id:ids[0],timing:'Later',expected:null})).status,200);
      const count=(await days()).length;
      assert.equal((await act('schedule',{idea_id:walk,day_id:null,expected:null,new_day:{title:'Must not exist',date:'2027-01-08'}})).status,409);
      assert.equal((await days()).length,count);
      assert.equal((await act('deleteDay',{id:ids[0],revision:await revision()})).status,200);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM day_items WHERE idea_id=?').bind(walk).first('n'),0);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM ideas WHERE id=?').bind(walk).first('n'),1);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM reactions WHERE idea_id=?').bind(walk).first('n'),1);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM comments WHERE idea_id=?').bind(walk).first('n'),1);
      assert.equal(await cloud.prepare('SELECT booked FROM ideas WHERE id=?').bind(flight).first('booked'),1);
    });
    await t.test('D1 retains unscheduled notes atomically and restores them through authenticated scheduling',async()=>{
      const cookie=await signIn('owner@example.test'),act=(action:string,data:unknown)=>call('/fixture/companion',{action,data},cookie);
      const created=await act('createTrip',{title:'Stop note fixture'}),{tripId}=await created.json() as {tripId:string};
      const saved=await act('createIdea',{trip_id:tripId,title:'Naples fixture',category:'food'}),{ideaId}=await saved.json() as {ideaId:string};
      const added=await act('addDay',{trip_id:tripId,title:'Disneyland'}),{dayId}=await added.json() as {dayId:string};
      const snapshot=async()=>{
        const response=await runtime.dispatchFetch(origin+'/api/data?trip='+tripId,{headers:{Cookie:cookie}});assert.equal(response.status,200);
        return await response.json() as import('../src/lib/types').AppState;
      };
      assert.equal((await act('schedule',{idea_id:ideaId,day_id:dayId,timing:'a dinner idea'})).status,200);
      const before=await snapshot();
      await cloud.exec("CREATE TRIGGER fail_note_removal BEFORE DELETE ON day_items BEGIN SELECT RAISE(ABORT,'synthetic placement failure'); END");
      assert.equal((await act('schedule',{idea_id:ideaId,day_id:null})).status,500);
      const failed=await snapshot();assert.deepEqual(failed.dayItems,before.dayItems);assert.deepEqual(failed.ideas,before.ideas);assert.equal(failed.trip!.revision,before.trip!.revision);
      await cloud.exec('DROP TRIGGER fail_note_removal');
      const removed=await act('schedule',{idea_id:ideaId,day_id:null,placement:{before_id:null,revision:before.trip!.revision}});assert.equal(removed.status,200);
      const patch=await removed.json() as {plan:{unscheduledTimings:Record<string,string>}};
      assert.equal(patch.plan.unscheduledTimings[ideaId],'a dinner idea');assert.equal((await snapshot()).ideas[0].unscheduled_timing,'a dinner idea');
      assert.equal((await act('schedule',{idea_id:ideaId,day_id:dayId})).status,200);
      assert.equal((await snapshot()).dayItems[0].timing,'a dinner idea');assert.equal((await snapshot()).ideas[0].unscheduled_timing,'');
      assert.equal((await act('schedule',{idea_id:ideaId,day_id:dayId,timing:''})).status,200);
      assert.equal((await act('schedule',{idea_id:ideaId,day_id:null})).status,200);assert.equal((await act('schedule',{idea_id:ideaId,day_id:dayId})).status,200);
      assert.equal((await snapshot()).dayItems[0].timing,'');
    });
    await t.test('D1 day writes roll back placements, receipts, revisions and activity together',async()=>{
      const ownerCookie=await signIn('owner@example.test'),guestCookie=await signIn('guest@example.test');
      const act=(action:string,data:unknown,cookie=ownerCookie)=>call('/fixture/companion',{action,data},cookie);
      const created=await act('createTrip',{title:'Calendar rollback fixture'});assert.equal(created.status,200);const {tripId}=await created.json() as {tripId:string};
      await cloud.prepare("INSERT INTO trip_members SELECT ?,id,'editor' FROM user WHERE email='guest@example.test'").bind(tripId).run();
      const saved=await act('createIdea',{trip_id:tripId,title:'Keep this idea',category:'activity'});const {ideaId}=await saved.json() as {ideaId:string};
      const state=async()=>Promise.all([
        cloud.prepare('SELECT revision FROM trips WHERE id=?').bind(tripId).first('revision'),
        cloud.prepare('SELECT count(*) n FROM trip_days WHERE trip_id=?').bind(tripId).first('n'),
        cloud.prepare('SELECT count(*) n FROM day_items WHERE idea_id=?').bind(ideaId).first('n'),
        cloud.prepare('SELECT count(*) n FROM activity WHERE trip_id=?').bind(tripId).first('n'),
        cloud.prepare('SELECT count(*) n FROM creation_receipts WHERE trip_id=?').bind(tripId).first('n')
      ]);
      const before=await state(),add={trip_id:tripId,entry_id:randomUUID(),title:'Must roll back',date:'2027-01-01'};
      await cloud.exec("CREATE TRIGGER fail_day_event BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'synthetic day event failure'); END");
      assert.equal((await act('addDay',add)).status,500);assert.deepEqual(await state(),before);
      assert.equal((await act('schedule',{idea_id:ideaId,day_id:null,new_day:{title:'Must roll back',date:'2027-01-01'}})).status,500);assert.deepEqual(await state(),before);
      await cloud.exec('DROP TRIGGER fail_day_event');
      await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();assert.equal((await act('addDay',add)).status,503);assert.deepEqual(await state(),before);
      await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();
      await cloud.prepare("DELETE FROM trip_members WHERE trip_id=? AND user_id=(SELECT id FROM user WHERE email='guest@example.test')").bind(tripId).run();
      assert.equal((await act('addDay',add,guestCookie)).status,404);assert.deepEqual(await state(),before);
      assert.equal((await act('addDay',add)).status,200);assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('D1 flight and train saves preserve atomic bookings, duplicate retries and placement conflicts',async()=>{
      const cookie=await signIn('owner@example.test'),act=(action:string,data:unknown)=>call('/fixture/companion',{action,data},cookie);
      const created=await act('createTrip',{title:'Transport fixture'});assert.equal(created.status,200);const {tripId}=await created.json() as {tripId:string};
      await cloud.prepare("INSERT INTO trip_members SELECT ?,id,'editor' FROM user WHERE email='guest@example.test'").bind(tripId).run();
      const flight={...emptyFlight(),flightNumber:'AC 123',origin:'YVR',destination:'LHR',departure:'2027-04-02T20:00',arrival:'2027-04-03T13:00',confirmation:'PRIVATE-FLIGHT'};
      const payload={trip_id:tripId,entry_id:randomUUID(),booked:true,add_to_plan:true,flights:[flight,{...flight,origin:'LHR',destination:'YVR',departure:'2027-04-25T11:00',arrival:'2027-04-25T13:00'}]};
      const raced=await Promise.all([act('saveFlights',payload),act('saveFlights',payload)]);assert.deepEqual(raced.map(r=>r.status),[200,200]);
      const ids=await Promise.all(raced.map(async r=>(await r.json() as {ideaIds:string[]}).ideaIds));assert.deepEqual([...ids[0]].sort(),[...ids[1]].sort());
      const snapshot=async()=>{
        const response=await runtime.dispatchFetch(origin+'/api/data?trip='+tripId,{headers:{Cookie:cookie}});assert.equal(response.status,200);return await response.json() as import('../src/lib/types').AppState;
      };
      let state=await snapshot();assert.equal(state.ideas.length,2);assert.equal(state.days.length,2);assert.equal(state.dayItems.length,2);assert.ok(state.ideas.every(idea=>idea.booked===1));
      const stable=state;assert.equal((await act('saveFlights',{...payload,entry_id:randomUUID(),flights:[flight,{...flight,destination:'YVR'}]})).status,400);
      assert.deepEqual(await snapshot(),stable,'invalid later leg cannot leave a partial booking');
      const train={...emptyTrain(),operator:'JR Central',origin:'東京 / Tokyo',destination:'京都 / Kyoto',departure:'2027-04-03T09:12',arrival:'2027-04-03T11:25',seat:'PRIVATE-SEAT'};
      const trainPayload={trip_id:tripId,entry_id:randomUUID(),train,booked:true,add_to_plan:true};
      const trains=await Promise.all([act('saveTrain',trainPayload),act('saveTrain',trainPayload)]);assert.deepEqual(trains.map(r=>r.status),[200,200]);assert.deepEqual(await trains[0].json(),await trains[1].json());
      state=await snapshot();const saved=state.ideas.find(idea=>idea.category==='train')!,item=state.dayItems.find(item=>item.idea_id===saved.id)!;
      const expected={day_id:item.day_id,timing:item.timing};
      assert.equal((await act('editIdea',{...saved,booked:true,details:{...saved.details,departure:'2027-04-04T10:10',arrival:'2027-04-04T12:30'},train_schedule:expected})).status,200);
      state=await snapshot();const updated=state.ideas.find(idea=>idea.id===saved.id)!;assert.equal(updated.details.seat,'PRIVATE-SEAT');
      assert.equal(state.days.find(day=>day.id===state.dayItems.find(item=>item.idea_id===saved.id)!.day_id)!.date,'2027-04-04');
      assert.equal((await act('editIdea',{...updated,booked:true,details:{...updated.details,departure:'2027-04-05T10:10',arrival:'2027-04-05T12:30'},train_schedule:expected})).status,409);
      assert.deepEqual(await snapshot(),state,'stale placement does not leave an edited idea or orphan day');
      await cloud.exec("CREATE TRIGGER fail_transport_event BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'synthetic transport event failure'); END");
      assert.equal((await act('saveFlights',{...payload,entry_id:randomUUID(),flights:[{...flight,departure:'2027-04-10T20:00'}]})).status,500);
      assert.deepEqual(await snapshot(),state);await cloud.exec('DROP TRIGGER fail_transport_event');
    });
    await t.test('D1 idea edits and manual pins preserve optimistic revisions, privacy and matching rules',async()=>{
      const cookie=await signIn('owner@example.test'),guestCookie=await signIn('guest@example.test');
      const act=(action:string,data:unknown,session=cookie)=>call('/fixture/companion',{action,data},session);
      const created=await act('createTrip',{title:'Idea editing fixture'});const {tripId}=await created.json() as {tripId:string};
      await cloud.prepare("INSERT INTO trip_members SELECT ?,id,'editor' FROM user WHERE email='guest@example.test'").bind(tripId).run();
      const saved=await act('createIdea',{trip_id:tripId,title:'A specific place',category:'activity',location:'Original address'});const {ideaId}=await saved.json() as {ideaId:string};
      const read=async()=>{const row=(await cloud.prepare('SELECT * FROM ideas WHERE id=?').bind(ideaId).first<Record<string,any>>())!;return {...row,id:ideaId,note:String(row.note),revision:Number(row.revision),details:JSON.parse(row.details),booked:Boolean(row.booked)};};
      const pin={id:ideaId,revision:1,place_id:'ChIJmanualPin123456',pin_kind:'area'};
      const raced=await Promise.all([act('linkPlace',pin),act('linkPlace',{...pin,place_id:'ChIJotherPin123456'},guestCookie)]);assert.deepEqual(raced.map(r=>r.status).sort(),[200,409]);
      let current=await read();const placeId=current.details._placeId;assert.ok(placeId);assert.equal(current.details._pinKind,'area');
      assert.equal((await act('editIdea',{...current,note:'A private note'})).status,200);current=await read();assert.equal(current.details._placeId,placeId);
      assert.equal((await act('editIdea',{...current,location:'A different address'})).status,200);current=await read();assert.equal(current.details._placeId,undefined);assert.equal(current.details._pinKind,undefined);
      assert.equal((await act('editIdea',{...current,revision:current.revision-1,note:'Stale note'})).status,409);assert.equal((await read()).note,'A private note');
      await cloud.exec("CREATE TRIGGER fail_edit_event BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'synthetic edit event failure'); END");
      assert.equal((await act('editIdea',{...current,title:'Must roll back'})).status,500);assert.deepEqual(await read(),current);await cloud.exec('DROP TRIGGER fail_edit_event');
      await cloud.prepare("DELETE FROM trip_members WHERE trip_id=? AND user_id=(SELECT id FROM user WHERE email='guest@example.test')").bind(tripId).run();assert.equal((await act('editIdea',current,guestCookie)).status,404);
      await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();assert.equal((await act('linkPlace',{...pin,revision:current.revision})).status,503);
      await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();assert.deepEqual(await read(),current);assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('D1 Maps requests retain manual corrections, current membership and private photo context',async()=>{
      const cookie=await signIn('owner@example.test'),guestCookie=await signIn('guest@example.test');
      const act=(action:string,data:unknown)=>call('/fixture/companion',{action,data},cookie);
      const created=await act('createTrip',{title:'Maps fixture',destination:'Maui'});const {tripId}=await created.json() as {tripId:string};
      await cloud.prepare("INSERT INTO trip_members SELECT ?,id,'editor' FROM user WHERE email='guest@example.test'").bind(tripId).run();
      const create=async()=>{const saved=await act('createIdea',{trip_id:tripId,title:"The Whaler on Ka'anapali Beach",category:'stay',location:'2481 Kaanapali Parkway, Lahaina, HI 96761',note:'Preserve this private note'});assert.equal(saved.status,200);return (await saved.json() as {ideaId:string}).ideaId;};
      const maps=(action:string,entity_id:string,session=cookie,extra={})=>call('/api/places',{action,entity_id,trip_id:tripId,...extra},session);
      const ideaId=await create(),callsBefore=mapCalls.length;
      const lookups=await Promise.all([maps('locate',ideaId),maps('locate',ideaId)]);assert.deepEqual(lookups.map(r=>r.status),[200,200]);
      assert.deepEqual(await lookups[0].json(),await lookups[1].json());assert.equal(mapCalls.length,callsBefore+1);assert.ok(!mapCalls.at(-1)!.mask!.includes('rating'));
      const read=(id:string)=>cloud.prepare('SELECT details,note,revision FROM ideas WHERE id=?').bind(id).first<{details:string;note:string;revision:number}>();
      const pinned=(await read(ideaId))!;assert.equal(JSON.parse(pinned.details)._placeId,foundPlace.id);assert.equal(pinned.note,'Preserve this private note');assert.equal(pinned.revision,2);
      const other=await create();let started=new Promise<void>(resolve=>{mapEntered=resolve;});mapReleased=new Promise(resolve=>{releaseMap=resolve;});
      const pending=maps('locate',other);await started;
      assert.equal((await act('linkPlace',{id:other,revision:1,place_id:'ChIJmanualWins12345',pin_kind:'area'})).status,200);
      releaseMap();assert.equal((await pending).status,200);assert.equal(JSON.parse((await read(other))!.details)._placeId,'ChIJmanualWins12345');
      const revoke=await create();started=new Promise<void>(resolve=>{mapEntered=resolve;});mapReleased=new Promise(resolve=>{releaseMap=resolve;});
      const removed=maps('locate',revoke,guestCookie);await started;
      await cloud.prepare("DELETE FROM trip_members WHERE trip_id=? AND user_id=(SELECT id FROM user WHERE email='guest@example.test')").bind(tripId).run();
      releaseMap();assert.equal((await removed).status,404);assert.equal(JSON.parse((await read(revoke))!.details)._placeId,undefined);mapEntered=()=>{};
      const context=await call('/fixture/photo-context',{kind:'idea',tripId,ideaId,title:'Wrong client title'},cookie);assert.equal(context.status,200);const selected=await context.json() as {title:string;tripDestination:string;note:string};assert.equal(selected.title,"The Whaler on Ka'anapali Beach");assert.equal(selected.tripDestination,'Maui');assert.equal(selected.note,'Preserve this private note');
      assert.equal((await call('/fixture/photo-context',{kind:'idea',tripId,ideaId,title:'Wrong client title'},guestCookie)).status,404);
      assert.equal((await maps('details',ideaId,guestCookie)).status,404);
      const photo=await runtime.dispatchFetch(origin+`/api/places/photo?trip=${tripId}&entity=${ideaId}&photo=places/${foundPlace.id}/photos/synthetic`,{headers:{Cookie:cookie}});assert.equal(photo.status,200);assert.equal(await photo.text(),'synthetic-google-photo');
      const day=await act('addDay',{trip_id:tripId,title:'Map day'});const {dayId}=await day.json() as {dayId:string};
      await act('schedule',{idea_id:ideaId,day_id:dayId});await act('schedule',{idea_id:other,day_id:dayId});
      assert.equal((await maps('route',ideaId,cookie,{day_id:dayId})).status,400,'area pins require an exact starting point');
      await act('linkPlace',{id:other,revision:2,place_id:'ChIJmanualWins12345'});
      const route=await maps('route',ideaId,cookie,{day_id:dayId});assert.equal(route.status,200);assert.deepEqual(await route.json(),{path:[],legs:[{from:ideaId,to:other,minutes:2,metres:100}]});
      const count=mapCalls.length;await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();assert.equal((await maps('search','',cookie,{query:'Maui'})).status,503);assert.equal(mapCalls.length,count);await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();
      assert.equal(await cloud.prepare('SELECT SUM(CAST(value AS INTEGER)) n FROM app_settings WHERE key LIKE ?').bind('maps-usage:%').first('n'),mapCalls.length);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('the Worker uses the actual Gemini SDK to return a reviewable flight draft',async()=>{
      const cookie=await signIn('owner@example.test');
      const response=await call('/api/flights',{mode:'confirmation',text:'Synthetic confirmation: AC123 YVR to LHR, April 2, 2027, departing 20:00.'},cookie);
      assert.equal(response.status,200,await response.clone().text());const draft=await response.json() as {flights:{departure:string;origin:string}[]};assert.equal(draft.flights[0].departure,'2027-04-02T20:00');assert.equal(draft.flights[0].origin,'YVR');assert.equal(geminiCalls,1);
      assert.equal((await call('/api/flights',{mode:'confirmation',text:'too short'},cookie)).status,400);assert.equal(geminiCalls,1);
    });
    await t.test('train confirmation import authenticates, validates and returns a draft without saving',async()=>{
      const cookie=await signIn('owner@example.test'),input={text:'Synthetic rail confirmation: Nozomi 225, Tokyo to Kyoto, September 6, 2027, 09:12 to 11:25. Carriage 6, seat 8A, reference TEST123.'};
      const before=await cloud.prepare('SELECT count(*) n FROM ideas').first('n'),calls=geminiCalls;
      assert.equal((await call('/api/trains',input,'')).status,401);assert.equal(geminiCalls,calls);
      assert.equal((await runtime.dispatchFetch(origin+'/api/trains',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://wrong.example.test',Cookie:cookie},body:JSON.stringify(input)})).status,403);
      assert.equal((await call('/api/trains',{text:'too short'},cookie)).status,400);assert.equal(geminiCalls,calls);
      const response=await call('/api/trains',input,cookie);assert.equal(response.status,200,await response.clone().text());
      assert.equal(response.headers.get('cache-control'),'private, no-store');
      const draft=await response.json() as {trains:{origin:string;departure:string;seat:string}[]};
      assert.equal(draft.trains[0].origin,'Tokyo');assert.equal(draft.trains[0].departure,'2027-09-06T09:12');assert.equal(draft.trains[0].seat,'8A');assert.equal(geminiCalls,calls+1);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM ideas').first('n'),before);
    });
    await t.test('trip photo uploads atomically preserve covers, privacy and R2 objects across failures',async()=>{
      const cookie=await signIn('owner@example.test'),guestCookie=await signIn('guest@example.test'),uploads=await runtime.getR2Bucket('UPLOADS');
      const act=(action:string,data:unknown)=>call('/fixture/companion',{action,data},cookie);
      const created=await act('createTrip',{title:'Photo write fixture'});const {tripId}=await created.json() as {tripId:string};
      await cloud.prepare("INSERT INTO trip_members SELECT ?,id,'editor' FROM user WHERE email='guest@example.test'").bind(tripId).run();
      const saved=await act('createIdea',{trip_id:tripId,title:'Photo idea',category:'activity',details:{access:'Keep this detail'}});const {ideaId}=await saved.json() as {ideaId:string};
      const cover=await uploadMedia(tripId,null,cookie);assert.equal(cover.status,200,await cover.clone().text());const {mediaId}=await cover.json() as {mediaId:string};assert.equal(await cloud.prepare('SELECT cover_id FROM trips WHERE id=?').bind(tripId).first('cover_id'),mediaId);
      const pictures=await Promise.all([uploadMedia(tripId,ideaId,cookie),uploadMedia(tripId,ideaId,cookie)]);assert.deepEqual(pictures.map(r=>r.status),[200,200]);
      const ids=await Promise.all(pictures.map(async r=>(await r.json() as {mediaId:string}).mediaId));
      const details=JSON.parse((await cloud.prepare('SELECT details FROM ideas WHERE id=?').bind(ideaId).first<string>('details'))!);assert.ok(ids.includes(details._photoId));assert.equal(details.access,'Keep this detail');
      assert.equal((await runtime.dispatchFetch(origin+'/api/media/'+ids[0],{headers:{Cookie:guestCookie}})).status,200);
      const names=async()=>(await uploads.list()).objects.map(o=>o.key).sort(),snapshot=async()=>({names:await names(),count:await cloud.prepare('SELECT count(*) n FROM media WHERE trip_id=?').bind(tripId).first('n'),revision:await cloud.prepare('SELECT revision FROM trips WHERE id=?').bind(tripId).first('revision')});
      const before=await snapshot();await cloud.exec("CREATE TRIGGER fail_media_activity BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'synthetic photo activity failure'); END");
      assert.equal((await uploadMedia(tripId,ideaId,cookie)).status,500);assert.deepEqual(await snapshot(),before);await cloud.exec('DROP TRIGGER fail_media_activity');
      await gates({TEST_AVATAR_RESPONSE_LOST:'1'});assert.equal((await uploadMedia(tripId,ideaId,cookie)).status,500);await gates({TEST_AVATAR_RESPONSE_LOST:'0'});
      const committed=await cloud.prepare('SELECT id,filename,thumbnail FROM media WHERE idea_id=? ORDER BY rowid DESC LIMIT 1').bind(ideaId).first<{id:string;filename:string;thumbnail:string}>();assert.ok(committed);assert.ok(await uploads.head(committed.filename));assert.ok(await uploads.head(committed.thumbnail));assert.equal((await snapshot()).count,Number(before.count)+1);
      const entered=new Promise<void>(resolve=>{uploadEntered=resolve;});uploadReleased=new Promise(resolve=>{releaseUpload=resolve;});await gates({TEST_UPLOAD_PAUSE:'1'});
      const stable=await snapshot(),inFlight=uploadMedia(tripId,ideaId,guestCookie);await entered;
      await cloud.prepare("DELETE FROM trip_members WHERE trip_id=? AND user_id=(SELECT id FROM user WHERE email='guest@example.test')").bind(tripId).run();releaseUpload();assert.equal((await inFlight).status,404);await gates({TEST_UPLOAD_PAUSE:'0'});assert.deepEqual(await snapshot(),stable);
      await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();assert.equal((await uploadMedia(tripId,ideaId,cookie)).status,503);assert.deepEqual(await snapshot(),stable);await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();
      assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('D1 Scout photo leases retain manual choices and reject obsolete downloads',async()=>{
      const cookie=await signIn('owner@example.test'),uploads=await runtime.getR2Bucket('UPLOADS');
      const act=(action:string,data:unknown)=>call('/fixture/companion',{action,data},cookie);
      const created=await act('createTrip',{title:'Scout photo lease fixture'});const {tripId}=await created.json() as {tripId:string};
      const job=randomUUID();await cloud.prepare("INSERT INTO ai_jobs(id,trip_id,user_id,kind,brief,trip_revision,context,status,created_at,updated_at) VALUES(?,?,'owner','research','Synthetic',1,'{}','ready','now','now')").bind(job,tripId).run();
      const candidate=async(existing:string|null=null)=>{const id=randomUUID();await cloud.prepare("INSERT INTO ai_candidates(id,job_id,trip_id,title,category,url,reason,details,evidence_date,position,existing_idea_id) VALUES(?,?,?,'Source place','activity','https://source.example.invalid/place','Synthetic','{}','now',0,?)").bind(id,job,tripId,existing).run();return id;};
      const preview=(id:string)=>call('/fixture/candidate-photo',{id},cookie),names=async()=>(await uploads.list()).objects.map(o=>o.key).sort();
      const id=await candidate(),calls=candidateCalls,first=await Promise.all([preview(id),preview(id)]);assert.deepEqual(first.map(r=>r.status),[200,200]);const photo=await first[0].json() as {id:string;idea_id:string|null};assert.deepEqual(await first[1].json(),photo);assert.equal(candidateCalls,calls+1);assert.equal(photo.idea_id,null);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM ideas WHERE trip_id=?').bind(tripId).first('n'),0);assert.equal(await cloud.prepare('SELECT cover_id FROM trips WHERE id=?').bind(tripId).first('cover_id'),null);
      const saved=await act('createIdea',{trip_id:tripId,title:'Human choice',category:'activity'});const {ideaId}=await saved.json() as {ideaId:string};const late=await candidate(ideaId);
      let entered=new Promise<void>(resolve=>{candidateEntered=resolve;});candidateReleased=new Promise(resolve=>{releaseCandidate=resolve;});const inFlight=preview(late);await entered;
      const manual=await uploadMedia(tripId,ideaId,cookie);assert.equal(manual.status,200);const {mediaId}=await manual.json() as {mediaId:string};releaseCandidate();const after=await inFlight;assert.equal(after.status,200);assert.equal((await after.json() as {id:string}).id,mediaId);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM media WHERE idea_id=?').bind(ideaId).first('n'),1);
      const obsolete=await candidate();entered=new Promise<void>(resolve=>{candidateEntered=resolve;});candidateReleased=new Promise(resolve=>{releaseCandidate=resolve;});const expired=preview(obsolete);await entered;const stable=await names();
      await cloud.prepare("UPDATE candidate_photos SET attempts=99,attempted_at='2999-01-01T00:00:00.000Z' WHERE candidate_id=?").bind(obsolete).run();releaseCandidate();assert.equal((await expired).status,200);assert.deepEqual(await names(),stable);
      assert.deepEqual(await cloud.prepare('SELECT attempts,status,media_id FROM candidate_photos WHERE candidate_id=?').bind(obsolete).first(),{attempts:99,status:'pending',media_id:null});candidateEntered=()=>{};
      assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('D1 Scout requests deduplicate concurrent submissions and refresh retry context without creating ideas',async()=>{
      const cookie=await signIn('owner@example.test'),guestCookie=await signIn('guest@example.test'),calls=geminiCalls;
      const act=(action:string,data:unknown,session=cookie)=>call('/api/data',{action,data},session);
      const created=await act('createTrip',{title:'Scout request fixture'}),{tripId}=await created.json() as {tripId:string};
      const guest=await cloud.prepare("SELECT id FROM user WHERE email='guest@example.test'").first<string>('id');await cloud.prepare("INSERT INTO trip_members VALUES(?,?,'editor')").bind(tripId,guest).run();
      const idea=await act('createIdea',{trip_id:tripId,title:'Saved inspiration',category:'activity'}),{ideaId}=await idea.json() as {ideaId:string};
      const data={trip_id:tripId,kind:'research',brief:'Some riverside walks',selected_ids:[ideaId],scout:{category:'activity',area:'Porto'}};
      const responses=await Promise.all([act('createJob',data),act('createJob',data,guestCookie)]);assert.deepEqual(responses.map(r=>r.status),[200,200]);
      const ids=await Promise.all(responses.map(async r=>(await r.json() as {jobId:string}).jobId));assert.equal(ids[0],ids[1]);
      const job=()=>cloud.prepare('SELECT * FROM ai_jobs WHERE id=?').bind(ids[0]).first<{status:string;context:string;selected_ids:string;claimed_at:string|null}>();
      assert.equal((await job())!.status,'queued');assert.equal(JSON.parse((await job())!.context).ideas[0].id,ideaId);
      assert.equal((await act('cancelJob',{id:ids[0]},guestCookie)).status,200);assert.equal((await job())!.status,'cancelled');
      await act('reaction',{idea_id:ideaId,response:'pass'});assert.equal((await act('retryJob',{id:ids[0]})).status,409);assert.equal((await job())!.status,'cancelled');
      await act('reaction',{idea_id:ideaId,response:null});
      const style=await cloud.prepare('SELECT value FROM app_settings WHERE key=?').bind('travel-style:trip:'+tripId).first<string>('value');
      const preferences=style?JSON.parse(style):emptyTravelStyle();assert.equal((await act('saveTravelStyle',{trip_id:tripId,version:preferences.version,...styleValues(preferences),dietary:'Updated before retry'})).status,200);
      assert.equal((await act('retryJob',{id:ids[0]})).status,200);const retried=(await job())!;assert.equal(retried.status,'queued');assert.equal(retried.claimed_at,null);assert.equal(JSON.parse(retried.context).travelStyle.dietary,'Updated before retry');
      assert.equal((await act('retryJob',{id:ids[0]})).status,400);
      const capture={trip_id:tripId,kind:'research',brief:'Fill in one idea',capture:{title:'My own capture',category:'activity'}};
      const captured=await Promise.all([act('createJob',capture),act('createJob',capture,guestCookie)]);assert.deepEqual(captured.map(r=>r.status),[200,200]);assert.notEqual((await captured[0].json() as {jobId:string}).jobId,(await captured[1].json() as {jobId:string}).jobId);
      const candidate=randomUUID();await cloud.prepare("INSERT INTO ai_candidates(id,job_id,trip_id,title,category,reason,evidence_date,position) VALUES(?,?,?,'Possible walk','activity','Synthetic','now',1)").bind(candidate,ids[0],tripId).run();
      assert.equal((await act('candidateStatus',{id:candidate,status:'dismissed'})).status,200);
      assert.equal((await act('candidateStatus',{id:candidate,status:'pending'},guestCookie)).status,200);
      await cloud.prepare("UPDATE ai_candidates SET status='accepted',idea_id=? WHERE id=?").bind(ideaId,candidate).run();await act('candidateStatus',{id:candidate,status:'dismissed'});assert.equal(await cloud.prepare('SELECT status FROM ai_candidates WHERE id=?').bind(candidate).first('status'),'accepted');
      await cloud.prepare('DELETE FROM trip_members WHERE trip_id=? AND user_id=?').bind(tripId,guest).run();assert.equal((await act('cancelJob',{id:ids[0]},guestCookie)).status,404);assert.equal((await act('createJob',data,guestCookie)).status,404);
      await cloud.prepare("INSERT INTO app_settings(key,value) VALUES('maintenance','1') ON CONFLICT(key) DO UPDATE SET value='1'").run();assert.equal((await act('cancelJob',{id:ids[0]})).status,503);await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();
      assert.equal(await cloud.prepare('SELECT count(*) n FROM ideas WHERE trip_id=?').bind(tripId).first('n'),1);assert.equal(geminiCalls,calls);
    });
    await t.test('D1 Scout draft revisions, booked stops, Passed items and atomic application match the existing planner',async()=>{
      const cookie=await signIn('owner@example.test'),act=(action:string,data:unknown)=>call('/api/data',{action,data},cookie);
      const created=await act('createTrip',{title:'Scout day fixture'}),{tripId}=await created.json() as {tripId:string};
      const day=await act('addDay',{trip_id:tripId,title:'Porto',date:'2027-04-02'}),{dayId}=await day.json() as {dayId:string};
      const saved=await act('createIdea',{trip_id:tripId,title:'Booked tour',category:'tour',booked:true}),{ideaId}=await saved.json() as {ideaId:string};
      await act('schedule',{idea_id:ideaId,day_id:dayId,timing:'10:00'});
      const hidden=await act('createIdea',{trip_id:tripId,title:'Saved but passed',category:'activity'}),hiddenId=(await hidden.json() as {ideaId:string}).ideaId;
      await act('schedule',{idea_id:hiddenId,day_id:dayId,timing:'14:00'});await act('reaction',{idea_id:hiddenId,response:'pass'});
      const hiddenBefore=await cloud.prepare('SELECT * FROM day_items WHERE idea_id=?').bind(hiddenId).first();
      const research=await act('createJob',{trip_id:tripId,kind:'day',brief:'A relaxed day',planning:{day_id:dayId,title:'Porto',date:'2027-04-02'}}),{jobId}=await research.json() as {jobId:string};
      await cloud.prepare("UPDATE ai_jobs SET status='ready' WHERE id=?").bind(jobId).run();
      const cid=randomUUID();await cloud.prepare("INSERT INTO ai_candidates(id,job_id,trip_id,title,category,reason,evidence_date,position) VALUES(?,?,?,'River walk','activity','Synthetic','now',1)").bind(cid,jobId,tripId).run();
      const draft={title:'Relaxed Porto',date:'2027-04-02',stops:[{idea_id:ideaId,title:'Booked tour',timing:'10:00'},{candidate_id:cid,title:'River walk',timing:'Afternoon'}]};
      const edits=await Promise.all([act('saveDayDraft',{job_id:jobId,version:1,draft}),act('saveDayDraft',{job_id:jobId,version:1,draft:{...draft,title:'Another title'}})]);assert.deepEqual(edits.map(r=>r.status).sort(),[200,409]);
      assert.equal((await act('applyDayDraft',{job_id:jobId,version:1,draft})).status,409);
      assert.equal((await act('applyDayDraft',{job_id:jobId,version:2,draft:{...draft,date:'2027-04-03'}})).status,409);
      assert.equal((await act('applyDayDraft',{job_id:jobId,version:2,draft:{...draft,stops:draft.stops.slice(1)}})).status,409);
      const before=await cloud.prepare('SELECT revision FROM trips WHERE id=?').bind(tripId).first<number>('revision');
      const applied=await Promise.all([act('applyDayDraft',{job_id:jobId,version:2,draft}),act('applyDayDraft',{job_id:jobId,version:2,draft})]);assert.deepEqual(applied.map(r=>r.status),[200,200]);for(const r of applied)assert.deepEqual(await r.json(),{dayId});
      assert.equal(await cloud.prepare('SELECT revision FROM trips WHERE id=?').bind(tripId).first('revision'),before!+2);
      const candidate=await cloud.prepare('SELECT status,idea_id FROM ai_candidates WHERE id=?').bind(cid).first<{status:string;idea_id:string}>();assert.equal(candidate!.status,'accepted');
      assert.equal(await cloud.prepare('SELECT count(*) n FROM ideas WHERE candidate_id=?').bind(cid).first('n'),1);assert.equal(await cloud.prepare('SELECT timing FROM day_items WHERE idea_id=?').bind(candidate!.idea_id).first('timing'),'Afternoon');
      assert.deepEqual(await cloud.prepare('SELECT * FROM day_items WHERE idea_id=?').bind(hiddenId).first(),hiddenBefore);assert.equal(await cloud.prepare('SELECT timing FROM day_items WHERE idea_id=?').bind(ideaId).first('timing'),'10:00');
      assert.equal((await act('saveDayDraft',{job_id:jobId,version:3,draft})).status,409);assert.equal((await act('dismissDayDraft',{job_id:jobId,dismissed:true})).status,200);
      const context=JSON.parse((await cloud.prepare('SELECT context FROM ai_jobs WHERE id=?').bind(jobId).first<string>('context'))!);assert.equal(context.planning.applied_day_id,dayId);assert.equal(context.planning.dismissed,true);
    });
    await t.test('D1 candidate acceptance commits suggestions, photos, new days and reactions together',async()=>{
      const cookie=await signIn('owner@example.test'),act=(action:string,data:unknown)=>call('/api/data',{action,data},cookie);
      const created=await act('createTrip',{title:'Scout acceptance fixture'}),{tripId}=await created.json() as {tripId:string};
      await cloud.prepare("INSERT INTO trip_members SELECT ?,id,'editor' FROM user WHERE email='guest@example.test'").bind(tripId).run();
      const research=await act('createJob',{trip_id:tripId,kind:'research',brief:'A morning walk'}),{jobId}=await research.json() as {jobId:string};await cloud.prepare("UPDATE ai_jobs SET status='ready' WHERE id=?").bind(jobId).run();
      const cid=randomUUID(),mediaId=randomUUID();await cloud.prepare("INSERT INTO ai_candidates(id,job_id,trip_id,title,category,reason,details,sources,evidence_date,position) VALUES(?,?,?,'River walk','activity','Synthetic','{}','[]','now',1)").bind(cid,jobId,tripId).run();
      await cloud.prepare("INSERT INTO media VALUES(?,?,NULL,?,?,'image/webp','Synthetic','','now')").bind(mediaId,tripId,mediaId+'.webp',mediaId+'-thumb.webp').run();
      await cloud.prepare("INSERT INTO candidate_photos(candidate_id,media_id,source_url,attempted_at,status,attempts) VALUES(?,?,'','now','ready',1)").bind(cid,mediaId).run();
      const data={id:cid,new_day:{title:'A morning',date:'2027-04-02'},timing:'Morning',reaction:{response:'love'},priority:true};
      const snapshot=async()=>({revision:await cloud.prepare('SELECT revision FROM trips WHERE id=?').bind(tripId).first('revision'),ideas:(await cloud.prepare('SELECT * FROM ideas WHERE trip_id=?').bind(tripId).all()).results,days:(await cloud.prepare('SELECT * FROM trip_days WHERE trip_id=?').bind(tripId).all()).results,activity:(await cloud.prepare('SELECT * FROM activity WHERE trip_id=?').bind(tripId).all()).results,candidate:await cloud.prepare('SELECT status,idea_id FROM ai_candidates WHERE id=?').bind(cid).first(),media:await cloud.prepare('SELECT idea_id FROM media WHERE id=?').bind(mediaId).first()});
      const before=await snapshot();await cloud.exec(`CREATE TRIGGER reject_scout_activity BEFORE INSERT ON activity WHEN NEW.trip_id='${tripId}' BEGIN SELECT RAISE(ABORT,'synthetic scout rollback'); END`);
      try{assert.equal((await act('acceptCandidate',data)).status,500);assert.deepEqual(await snapshot(),before);}finally{await cloud.exec('DROP TRIGGER reject_scout_activity');}
      const responses=await Promise.all([act('acceptCandidate',data),act('acceptCandidate',data)]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
      const accepted=responses.find(r=>r.status===200)!,{ideaId,dayId}=await accepted.json() as {ideaId:string;dayId:string};
      assert.equal(await cloud.prepare('SELECT count(*) n FROM ideas WHERE candidate_id=?').bind(cid).first('n'),1);assert.equal(await cloud.prepare('SELECT count(*) n FROM trip_days WHERE trip_id=?').bind(tripId).first('n'),1);assert.equal(await cloud.prepare('SELECT idea_id FROM media WHERE id=?').bind(mediaId).first('idea_id'),ideaId);
      assert.deepEqual(await cloud.prepare('SELECT response,must_do FROM reactions WHERE idea_id=?').bind(ideaId).first(),{response:'love',must_do:1});assert.equal(await cloud.prepare('SELECT day_id FROM day_items WHERE idea_id=?').bind(ideaId).first('day_id'),dayId);
      await act('reaction',{idea_id:ideaId,response:'pass'});assert.equal((await act('acceptCandidate',{id:cid})).status,409);
      assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('D1 device subscriptions keep session ownership, historical cutoffs and sign-out cleanup',async()=>{
      const owner=await signIn('owner@example.test'),second=await signIn('owner@example.test'),guest=await signIn('guest@example.test');
      const notify=(data:unknown,cookie=owner)=>call('/api/notifications',data,cookie);
      const key=await runtime.dispatchFetch(origin+'/api/notifications',{headers:{Cookie:owner}});assert.equal(key.status,200);assert.deepEqual(await key.json(),{publicKey:pushPair.getPublicKey().toString('base64url')});assert.match(key.headers.get('cache-control')!,/no-store/);
      assert.equal((await runtime.dispatchFetch(origin+'/api/notifications')).status,401);
      const pair=createECDH('prime256v1');pair.generateKeys();const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/'+randomUUID(),keys:{p256dh:pair.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}},endpoint=subscription.endpoint;
      assert.equal((await notify({action:'subscribe',subscription:{...subscription,endpoint:'https://127.0.0.1/private'}})).status,400);
      const cutoff=await cloud.prepare('SELECT COALESCE(MAX(id),0) n FROM activity').first('n');
      assert.equal((await notify({action:'subscribe',subscription})).status,200);let saved=await cloud.prepare('SELECT * FROM push_subscriptions WHERE endpoint=?').bind(endpoint).first<{id:string;session_id:string;start_activity_id:number;created_at:number}>();assert.equal(saved!.start_activity_id,cutoff);
      assert.equal(JSON.parse((await cloud.prepare("SELECT guide FROM companion_preferences WHERE user_id='owner'").first<string>('guide'))!).notificationsAsked,true);
      const tests=await Promise.all([notify({action:'test',endpoint}),notify({action:'test',endpoint})]);assert.deepEqual(tests.map(r=>r.status).sort(),[200,400]);assert.equal(await cloud.prepare('SELECT count(*) n FROM push_deliveries WHERE subscription_id=?').bind(saved!.id).first('n'),1);
      assert.equal((await notify({action:'subscribe',subscription})).status,200);const same=await cloud.prepare('SELECT * FROM push_subscriptions WHERE endpoint=?').bind(endpoint).first<typeof saved>();assert.equal(same!.created_at,saved!.created_at);assert.equal(same!.start_activity_id,saved!.start_activity_id);
      assert.equal((await notify({action:'subscribe',subscription},second)).status,200);assert.equal(await cloud.prepare('SELECT count(*) n FROM push_deliveries WHERE subscription_id=?').bind(saved!.id).first('n'),0);assert.deepEqual(await (await notify({action:'status',endpoint})).json(),{enabled:false,lastTest:null});
      assert.equal((await notify({action:'test',endpoint},second)).status,200);
      assert.equal((await notify({action:'subscribe',subscription},guest)).status,200);assert.equal(await cloud.prepare('SELECT count(*) n FROM push_deliveries WHERE subscription_id=?').bind(saved!.id).first('n'),0);
      await notify({action:'unsubscribe',endpoint},second);assert.deepEqual(await (await notify({action:'status',endpoint},guest)).json(),{enabled:true,lastTest:null});
      const queued=await notify({action:'test',endpoint},guest);assert.equal(queued.status,200);saved=await cloud.prepare('SELECT * FROM push_subscriptions WHERE endpoint=?').bind(endpoint).first<typeof saved>();
      await cloud.prepare("UPDATE push_deliveries SET outcome='sent',done=1 WHERE subscription_id=?").bind(saved!.id).run();assert.deepEqual(await (await notify({action:'status',endpoint},guest)).json(),{enabled:true,lastTest:'sent'});
      const signedOut=await call('/api/auth/sign-out',{},guest);assert.equal(signedOut.status,200);assert.equal(await cloud.prepare('SELECT count(*) n FROM push_subscriptions WHERE endpoint=?').bind(endpoint).first('n'),0);assert.equal(await cloud.prepare('SELECT count(*) n FROM push_deliveries WHERE subscription_id=?').bind(saved!.id).first('n'),0);
    });
    await t.test('D1 subscription writes roll back guide failures and reject sessions revoked during a save',async()=>{
      const cookie=await signIn('guest@example.test'),pair=createECDH('prime256v1');pair.generateKeys();
      const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/'+randomUUID(),keys:{p256dh:pair.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
      const save=()=>call('/api/notifications',{action:'subscribe',subscription},cookie);
      const guestId=await cloud.prepare("SELECT id FROM user WHERE email='guest@example.test'").first<string>('id');
      await cloud.exec(`CREATE TRIGGER reject_push_guide BEFORE UPDATE ON companion_preferences WHEN NEW.user_id='${guestId}' BEGIN SELECT RAISE(ABORT,'synthetic guide failure'); END`);
      try{assert.equal((await save()).status,500);assert.equal(await cloud.prepare('SELECT count(*) n FROM push_subscriptions WHERE endpoint=?').bind(subscription.endpoint).first('n'),0);}finally{await cloud.exec('DROP TRIGGER reject_push_guide');}
      await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();assert.equal((await save()).status,503);await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();
      const session=await runtime.dispatchFetch(origin+'/api/auth/get-session',{headers:{Cookie:cookie}}),info=await session.json() as {session:{id:string}};
      const entered=new Promise<void>(resolve=>{pushEntered=resolve;});pushReleased=new Promise(resolve=>{releasePush=resolve;});await gates({TEST_PUSH_PAUSE:'1'});const pending=save();await entered;
      await cloud.prepare('DELETE FROM session WHERE id=?').bind(info.session.id).run();releasePush();assert.equal((await pending).status,401);await gates({TEST_PUSH_PAUSE:'0'});pushEntered=()=>{};
      assert.equal(await cloud.prepare('SELECT count(*) n FROM push_subscriptions WHERE endpoint=?').bind(subscription.endpoint).first('n'),0);assert.equal(await cloud.prepare('SELECT count(*) n FROM cloudflare_write_guards').first('n'),0);
    });
    await t.test('legacy recovery links remain one-use and revoke prior sessions atomically',async()=>{
      const previous='Synthetic-recovery-password-before!',next='Synthetic-recovery-password-after!',secret=randomBytes(32).toString('base64url'),hash=createHash('sha256').update(secret).digest('hex');
      await cloud.batch([
        cloud.prepare("INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES('recovery','Recovery','recovery@example.test',1,1,1)"),
        cloud.prepare("INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES('recovery-account','recovery','credential','recovery',?,1,1)").bind(await hashPassword(previous)),
        cloud.prepare("INSERT INTO enrollments VALUES(?,'recovery','2999-01-01T00:00:00.000Z',NULL)").bind(hash)
      ]);
      assert.equal((await authCall('/sign-in/email',{email:'recovery@example.test',password:previous})).status,200);
      const count=await cloud.prepare("SELECT count(*) n FROM session WHERE userId='recovery'").first('n');assert.equal(count,1);
      await cloud.prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();
      assert.equal((await call('/api/enroll',{token:secret,password:next})).status,503);
      assert.equal(await cloud.prepare("SELECT used_at FROM enrollments WHERE user_id='recovery'").first('used_at'),null);
      assert.equal(await cloud.prepare("SELECT count(*) n FROM session WHERE userId='recovery'").first('n'),count);
      await cloud.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();
      const results=await Promise.all([call('/api/enroll',{token:secret,password:next}),call('/api/enroll',{token:secret,password:next})]);
      assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
      assert.equal(await cloud.prepare("SELECT count(*) n FROM session WHERE userId='recovery'").first('n'),0);
      assert.equal((await authCall('/sign-in/email',{email:'recovery@example.test',password:previous})).status,401);
      assert.equal((await authCall('/sign-in/email',{email:'recovery@example.test',password:next})).status,200);
      assert.equal((await call('/api/enroll',{token:secret,password:next})).status,400);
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
