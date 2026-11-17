import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {db,closeDb} from '../src/lib/db';
import {auth} from '../src/lib/auth';
import {POST as confirm,GET as config} from '../src/app/api/email-auth/route';
import {POST as share} from '../src/app/api/sharing/route';
import {insertAccount} from '../src/lib/accounts';
import {mutate,appState} from '../src/lib/store';
import {inviteToTrip,acceptInvitation,revokeInvitation,sharingState} from '../src/lib/sharing';
import {sendEmail,sendTripInvitation} from '../src/lib/email';
import {authReturn} from '../src/lib/auth-return';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-email-'));
const origin='https://wanderlust.test';
Object.assign(process.env,{WANDERLUST_DATA_DIR:directory,BETTER_AUTH_SECRET:'isolated-email-test-secret-not-for-live',BETTER_AUTH_URL:origin,WANDERLUST_ORIGINS:origin,WANDERLUST_EMAIL_ENABLED:'true',WANDERLUST_PUBLIC_SIGNUP:'true',CLOUDFLARE_ACCOUNT_ID:'test-account',CLOUDFLARE_EMAIL_TOKEN:'fake-token-never-sent',WANDERLUST_EMAIL_FROM:'hello@wanderlust.test',WANDERLUST_EMAIL_FROM_NAME:'Wanderlust',WANDERLUST_EMAIL_REPLY_TO:'hello@wanderlust.test'});
await import('../scripts/migrate');
const realFetch=globalThis.fetch;let outbox:{to:string;subject:string;html:string;text:string}[]=[],failDelivery=false,ip=1;
globalThis.fetch=async(input,init)=>{
 assert.equal(String(input),'https://api.cloudflare.com/client/v4/accounts/test-account/email/sending/send');
 const mail=JSON.parse(String(init?.body));outbox.push(mail);
 assert.deepEqual(mail.from,{address:'hello@wanderlust.test',name:'Wanderlust'});
 assert.equal(mail.reply_to,'hello@wanderlust.test');
 return Response.json({success:!failDelivery,result:failDelivery?null:{delivered:[mail.to],queued:[],permanent_bounces:[]}},{status:failDelivery?503:200});
};
const req=(route:string,body?:unknown,cookie='',requestOrigin=origin)=>new Request(origin+route,{method:body?'POST':'GET',headers:{Origin:requestOrigin,'Content-Type':'application/json','X-Forwarded-For':`192.0.2.${ip++}`,Cookie:cookie},body:body?JSON.stringify(body):undefined});
const call=(route:string,body:unknown,cookie='')=>auth().handler(req('/api/auth'+route,body,cookie));
const cookies=(response:Response)=>response.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
const link=()=>{const url=outbox.at(-1)!.text.match(/Open Wanderlust: (\S+)/)![1];return new URL(url);};
const token=()=>new URLSearchParams(link().hash.slice(1)).get('token')!;
const code=()=>outbox.at(-1)!.subject.match(/^\d{6}/)![0];
const joinToken=(url:string)=>new URLSearchParams(new URL(url).hash.slice(1)).get('token')!;
async function signIn(email:string){assert.equal((await call('/sign-in/magic-link',{email})).status,200);const response=await confirm(req('/api/email-auth',{token:token()}));assert.equal(response.status,200);return cookies(response);}

test('email signup requires mailbox verification, uses one-use hashed links, and keeps a 30-day device session',async()=>{
 assert.deepEqual(await config().json(),{enabled:true,signup:true});
 assert.equal((await call('/sign-in/magic-link',{email:'new@example.test',callbackURL:'/'})).status,200);
 assert.equal(db().prepare('SELECT id FROM user WHERE email=?').get('new@example.test'),undefined);
 assert.equal(link().pathname,'/auth/confirm');assert.equal(link().search,'');
 const secret=token(),records=db().prepare('SELECT identifier,value FROM verification').all();assert.ok(!JSON.stringify(records).includes(secret));
 assert.equal((await confirm(req('/api/email-auth',{token:secret},'','https://wrong.test'))).status,403);
 const result=await confirm(req('/api/email-auth',{token:secret}));assert.equal(result.status,200);assert.deepEqual(await result.json(),{ok:true});
 const cookie=result.headers.getSetCookie().find(value=>value.includes('session_token='))!;assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);assert.match(cookie,/Max-Age=2592000/);
 const user=db().prepare('SELECT id,name,emailVerified FROM user WHERE email=?').get('new@example.test') as {id:string;name:string;emailVerified:number};assert.equal(user.emailVerified,1);assert.equal(appState(user).trips.length,0);
 const session=await auth().handler(req('/api/auth/get-session',undefined,cookies(result)));assert.equal((await session.json()).user.id,user.id);
 assert.equal((await confirm(req('/api/email-auth',{token:secret}))).status,400);
});
test('existing unverified accounts retain identity and trips when proving mailbox ownership',async()=>{
 const owner=insertAccount('Original','original@example.test','old-test-hash'),fresh=insertAccount('Fresh','fresh@example.test','other-test-hash');
 const trip=mutate(owner,{action:'createTrip',data:{title:'Preserved trip'}}).tripId;
 await signIn('original@example.test');
 assert.equal((db().prepare('SELECT id,emailVerified FROM user WHERE email=?').get('original@example.test') as {id:string}).id,owner.id);
 assert.deepEqual(appState(owner).trips.map(t=>t.id),[trip]);assert.equal(appState(fresh).trips.length,0);
 assert.equal(db().prepare("SELECT password FROM account WHERE userId=? AND providerId='credential'").get(owner.id),undefined);
 assert.equal((db().prepare("SELECT password FROM account WHERE userId=? AND providerId='credential'").get(fresh.id) as {password:string}).password,'other-test-hash');
});
test('email codes work in the requesting browser, reject wrong codes, and cannot be replayed',async()=>{
 assert.equal((await call('/email-otp/send-verification-otp',{email:'code@example.test',type:'sign-in'})).status,200);const otp=code();
 const incorrect=otp==='111111'?'222222':'111111';assert.equal((await call('/sign-in/email-otp',{email:'code@example.test',otp:incorrect})).status,400);
 const result=await call('/sign-in/email-otp',{email:'code@example.test',otp});assert.equal(result.status,200);assert.ok(cookies(result).includes('session_token'));
 assert.equal((await call('/sign-in/email-otp',{email:'code@example.test',otp})).status,400);
});
test('expired links and competing confirmations cannot create extra sessions',async()=>{
 await call('/sign-in/magic-link',{email:'expired@example.test'});const expired=token();db().prepare('UPDATE verification SET expiresAt=?').run(Date.now()-1000);
 assert.equal((await confirm(req('/api/email-auth',{token:expired}))).status,400);
 await call('/sign-in/magic-link',{email:'concurrent@example.test'});const secret=token();
 const results=await Promise.all([confirm(req('/api/email-auth',{token:secret})),confirm(req('/api/email-auth',{token:secret}))]);assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
});
test('copied invitations require the invited mailbox and share only their selected trip',async()=>{
 const owner=insertAccount('Host','host@example.test','test-hash'),trip=String(mutate(owner,{action:'createTrip',data:{title:'Shared'}}).tripId),other=String(mutate(owner,{action:'createTrip',data:{title:'Private'}}).tripId);
 const invitation=await inviteToTrip(owner,trip,'guest@example.test'),t=joinToken(invitation.url);
 await assert.rejects(acceptInvitation(t,null,{name:'Someone else',password:'Not-enough-to-join!'}),/Verify/);
 await signIn('guest@example.test');const guest=db().prepare('SELECT id,name,email FROM user WHERE email=?').get('guest@example.test') as {id:string;name:string;email:string};
 const wrong=db().prepare('SELECT id,name,email FROM user WHERE email=?').get('new@example.test') as typeof guest;
 await assert.rejects(acceptInvitation(t,wrong),/Verify/);
 await acceptInvitation(t,guest);assert.deepEqual(appState(guest).trips.map(t=>t.id),[trip]);assert.throws(()=>appState(guest,other));
 await assert.rejects(acceptInvitation(t,guest),/expired or been used/);
 const revoked=await inviteToTrip(owner,trip,'revoked@example.test');const id=((await sharingState(owner,trip)).invitations as {id:string}[])[0].id;await revokeInvitation(owner,trip,id);await signIn('revoked@example.test');
 const person=db().prepare('SELECT id,email FROM user WHERE email=?').get('revoked@example.test') as {id:string;email:string};await assert.rejects(acceptInvitation(joinToken(revoked.url),person),/expired or been used/);
});
test('closed signup still allows a valid invite; missing delivery never claims success',async()=>{
 process.env.WANDERLUST_PUBLIC_SIGNUP='false';assert.equal((await call('/sign-in/magic-link',{email:'closed@example.test'})).status,403);
 const owner=db().prepare('SELECT id,name FROM user WHERE email=?').get('host@example.test') as {id:string;name:string};const trip=appState(owner).trips[0].id;await inviteToTrip(owner,trip,'invited@example.test');await signIn('invited@example.test');
 failDelivery=true;await assert.rejects(sendEmail('new@example.test','Test',{html:'Test',text:'Test'}),/could not be sent/);failDelivery=false;
 process.env.WANDERLUST_EMAIL_ENABLED='false';assert.equal((await call('/sign-in/magic-link',{email:'new@example.test'})).status,503);process.env.WANDERLUST_EMAIL_ENABLED='true';process.env.WANDERLUST_PUBLIC_SIGNUP='true';
});
test('codes expire and stop accepting guesses after five incorrect attempts',async()=>{
 await call('/email-otp/send-verification-otp',{email:'attempts@example.test',type:'sign-in'});const otp=code();
 for(let i=0;i<5;i++)assert.equal((await call('/sign-in/email-otp',{email:'attempts@example.test',otp:otp==='111111'?'222222':'111111'})).status,400);
 assert.notEqual((await call('/sign-in/email-otp',{email:'attempts@example.test',otp})).status,200);
 await call('/email-otp/send-verification-otp',{email:'expired-code@example.test',type:'sign-in'});const expired=code();db().prepare('UPDATE verification SET expiresAt=?').run(Date.now()-1000);
 assert.notEqual((await call('/sign-in/email-otp',{email:'expired-code@example.test',otp:expired})).status,200);
});
test('mail failures reach sign-in and invitation controls without losing a copyable invite',async()=>{
 const cookie=await signIn('host@example.test'),owner=db().prepare('SELECT id,name FROM user WHERE email=?').get('host@example.test') as {id:string;name:string};
 const trip=appState(owner).trips[0].id;
 failDelivery=true;
 try{
  const failed=await call('/sign-in/magic-link',{email:'delivery-failed@example.test'});assert.equal(failed.status,503);assert.match((await failed.json()).message,/could not be sent/);
  const result=await share(req('/api/sharing',{action:'invite',tripId:trip,email:'delivery-guest@example.test'},cookie));
  assert.equal(result.status,200);const body=await result.json();assert.equal(body.emailed,false);assert.equal(body.emailFailed,true);assert.ok(body.url.includes('/join#token='));
 }finally{failDelivery=false;}
});
test('return paths stay inside Wanderlust and invitation emails escape user content',async()=>{
 for(const value of ['https://evil.test','//evil.test','/\\evil.test','/api/auth/sign-out','/join/../api/data'])assert.equal(authReturn(value),'/app');
 assert.equal(authReturn('/join#token=abc'),'/join#token=abc');
 await call('/sign-in/magic-link',{email:'return@example.test',callbackURL:'/join#token=invitation'});assert.equal(new URLSearchParams(link().hash.slice(1)).get('next'),'/join#token=invitation');
 await sendTripInvitation('friend@example.test','<script>','A & B',origin+'/join#token=abc');assert.ok(outbox.at(-1)!.html.includes('&lt;script&gt;'));assert.ok(!outbox.at(-1)!.html.includes('<script>'));
});
after(async()=>{globalThis.fetch=realFetch;closeDb();await fs.rm(directory,{recursive:true,force:true});});
