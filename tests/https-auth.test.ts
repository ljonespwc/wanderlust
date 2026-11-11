import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { db,closeDb } from '../src/lib/db';
import { auth } from '../src/lib/auth';
import { GET as data } from '../src/app/api/data/route';

const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-https-'));
const origin='https://hooli.tailafc156.ts.net';
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-https-test-secret-not-used-by-live';
process.env.BETTER_AUTH_URL=origin;process.env.WANDERLUST_ORIGINS=origin;
await import('../scripts/migrate');
const id=randomUUID(),password='HTTPS-test-only-password-2026!';
db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(id,'Lance','lance@wanderlust.local',Date.now(),Date.now());
db().prepare('INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?)').run(randomUUID(),id,'credential',id,await hashPassword(password),Date.now(),Date.now());

test('HTTPS sign-in protects private data, uses secure cookies, and rejects foreign origins and signup',async()=>{
  assert.equal((await data(new Request(`${origin}/api/data`))).status,401);
  const login=(requestOrigin:string)=>auth().handler(new Request(`${origin}/api/auth/sign-in/email`,{method:'POST',headers:{Origin:requestOrigin,'Content-Type':'application/json'},body:JSON.stringify({email:'lance@wanderlust.local',password})}));
  assert.equal((await login('https://elsewhere.invalid')).status,403);
  const signedIn=await login(origin);assert.equal(signedIn.status,200);
  const sessionCookie=signedIn.headers.getSetCookie().find(c=>c.startsWith('__Secure-wanderlust.session_token='));
  assert.ok(sessionCookie);assert.match(sessionCookie,/; Secure(?:;|$)/i);assert.match(sessionCookie,/; HttpOnly(?:;|$)/i);
  const cookie=sessionCookie.split(';')[0];
  const response=await data(new Request(`${origin}/api/data`,{headers:{Cookie:cookie}}));
  assert.equal(response.status,200);assert.equal((await response.json()).user.id,id);assert.match(response.headers.get('Cache-Control')||'',/no-store/);
  const signup=await auth().handler(new Request(`${origin}/api/auth/sign-up/email`,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({name:'Uninvited',email:'uninvited@example.invalid',password})}));
  assert.equal(signup.status,400);assert.equal(db().prepare('SELECT id FROM user WHERE email=?').get('uninvited@example.invalid'),undefined);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
