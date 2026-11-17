import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {db,closeDb} from '../src/lib/db';
import {POST} from '../src/app/api/contact/route';
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-contact-'));
Object.assign(process.env,{WANDERLUST_DATA_DIR:directory,BETTER_AUTH_SECRET:'contact-test-only-not-live',BETTER_AUTH_URL:'https://wanderlust.test',WANDERLUST_ORIGINS:'https://wanderlust.test',WANDERLUST_EMAIL_ENABLED:'true',CLOUDFLARE_ACCOUNT_ID:'test',CLOUDFLARE_EMAIL_TOKEN:'fake-never-sent',WANDERLUST_EMAIL_FROM:'hello@wanderlust.day'});
await import('../scripts/migrate');
const original=globalThis.fetch;const outbox:Record<string,string>[]=[];let fail=false;
globalThis.fetch=async(input,init)=>{assert.equal(String(input),'https://api.cloudflare.com/client/v4/accounts/test/email/sending/send');const mail=JSON.parse(String(init?.body));outbox.push(mail);return Response.json({success:!fail,result:{queued:fail?[]:[mail.to]}},{status:fail?503:200});};
function request(data:unknown,ip='192.0.2.1',origin='https://wanderlust.test'){return new Request(origin+'/api/contact',{method:'POST',headers:{origin,'Content-Type':'application/json','x-forwarded-for':ip},body:JSON.stringify(data)});}
const message={name:'<Founder>',email:'visitor@example.test',message:'A <b>useful</b> question.',website:''};
test('contact delivers only to the support inbox, with escaped content and a validated reply address',async()=>{
 const response=await POST(request(message));assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true});
 assert.equal(outbox[0].to,'hello@wanderlust.day');assert.equal(outbox[0].reply_to,message.email);assert.ok(outbox[0].html.includes('&lt;b&gt;'));assert.ok(!outbox[0].html.includes('<b>'));assert.ok(outbox[0].text.includes(message.message));
});
test('invalid, cross-origin, honeypot and oversized submissions send no email',async()=>{
 const before=outbox.length;
 for(const data of [{...message,email:'bad'},{...message,email:'x@y.test\r\nBcc:a@b.test'},{...message,message:'  '},{...message,website:'bot'},{...message,message:'x'.repeat(5001)}])assert.equal((await POST(request(data))).status,400);
 assert.equal((await POST(request(message,'192.0.2.2','https://wrong.test'))).status,403);
 assert.equal((await POST(request({...message,message:'x'.repeat(25000)}))).status,413);assert.equal(outbox.length,before);
});
test('concurrent submissions share a persistent email limit and IP limits apply across addresses',async()=>{
 const responses=await Promise.all(Array.from({length:6},(_,i)=>POST(request({...message,email:'limited@example.test'},`192.0.2.${10+i}`))));
 assert.equal(responses.filter(response=>response.status===200).length,3);assert.equal(responses.filter(response=>response.status===429).length,3);
 for(let i=0;i<5;i++)assert.equal((await POST(request({...message,email:`ip${i}@example.test`},'192.0.2.80'))).status,200);
 assert.equal((await POST(request({...message,email:'another@example.test'},'192.0.2.80'))).status,429);
 assert.ok(!JSON.stringify(db().prepare('SELECT key FROM rateLimit').all()).includes('limited@example.test'));
 db().prepare('UPDATE rateLimit SET lastRequest=? WHERE key LIKE ?').run(Date.now()-3600001,'contact:%');
 assert.equal((await POST(request({...message,email:'limited@example.test'},'192.0.2.80'))).status,200);
});
test('delivery failure and unavailable configuration never claim success',async()=>{
 fail=true;assert.equal((await POST(request({...message,email:'failure@example.test'},'192.0.2.99'))).status,503);fail=false;
 process.env.WANDERLUST_EMAIL_ENABLED='false';const response=await POST(request(message));assert.equal(response.status,503);assert.match((await response.json()).error,/hello@wanderlust.day/);
});
after(async()=>{globalThis.fetch=original;closeDb();await fs.rm(directory,{recursive:true,force:true});});
