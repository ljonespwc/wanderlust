import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash,randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { db,closeDb } from '../src/lib/db';
import { auth } from '../src/lib/auth';
import { avatarFilename,saveAvatar,removeAvatar } from '../src/lib/profile';
import { appState,mutate } from '../src/lib/store';
import { POST as upload,DELETE as remove } from '../src/app/api/avatar/route';
import { GET as photo } from '../src/app/api/avatar/[id]/route';
import { POST as enroll } from '../src/app/api/enroll/route';

const project=process.cwd(),require=createRequire(import.meta.url);
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-profile-'));
process.env.WANDERLUST_DATA_DIR=directory;
process.env.BETTER_AUTH_SECRET='isolated-profile-tests-not-a-live-secret';
process.env.BETTER_AUTH_URL='http://localhost:3426';process.env.WANDERLUST_ORIGINS='http://localhost:3426';
await import('../scripts/migrate');
const lance={id:'profile-lance',name:'Lance'},tina={id:'profile-tina',name:'Tina'};
const {hashPassword}=await import('better-auth/crypto');
const password='Profile-test-only-2026!';
const hash=await hashPassword(password);
for(const u of [lance,tina]){
  db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(u.id,u.name,`${u.name.toLowerCase()}@wanderlust.local`,Date.now(),Date.now());
  db().prepare('INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,?, ?,?,?,?)').run(randomUUID(),u.id,'credential',u.id,hash,Date.now(),Date.now());
}
db().prepare("UPDATE user SET profile_group='original-household'").run();
async function login(name='lance',value=password){
  const response=await auth().handler(new Request('http://localhost:3426/api/auth/sign-in/email',{method:'POST',headers:{Origin:'http://localhost:3426','Content-Type':'application/json'},body:JSON.stringify({email:`${name}@wanderlust.local`,password:value})}));
  assert.equal(response.status,200);
  return response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
}
function headers(cookie=''){return {Origin:'http://localhost:3426',Cookie:cookie};}
const bytes=await sharp({create:{width:160,height:90,channels:3,background:'#7954f5'}}).jpeg().withMetadata().toBuffer();
const userImage=(id:string)=>(db().prepare('SELECT image FROM user WHERE id=?').get(id) as {image:string|null}).image;
const files=async()=>(await fs.readdir(path.join(directory,'uploads')).catch(()=>[])).filter(name=>name.startsWith('avatar-')).sort();

test('avatars are cropped, metadata-free, current in app state, and independent of trips',async()=>{
  const image=await saveAvatar(lance.id,bytes),filename=avatarFilename(image)!;
  const metadata=await sharp(await fs.readFile(path.join(directory,'uploads',filename))).metadata();
  assert.equal(metadata.width,512);assert.equal(metadata.height,512);assert.equal(metadata.format,'webp');assert.equal(metadata.exif,undefined);
  assert.equal(appState(lance).user.image,image);assert.equal(appState(tina).people.find(p=>p.id===lance.id)?.image,image);
  assert.equal(appState(lance).trips.length,0);assert.equal(userImage(tina.id),null);
  const second=await saveAvatar(lance.id,bytes);assert.notEqual(second,image);assert.equal((await files()).includes(filename),false);
});
test('invalid uploads and failed profile writes keep the existing avatar without orphan files',async()=>{
  const image=userImage(lance.id),before=await files();
  await assert.rejects(saveAvatar(lance.id,Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>')),/JPEG/);
  await assert.rejects(saveAvatar(lance.id,Buffer.alloc(12_000_001)),/smaller/);
  db().exec("CREATE TEMP TRIGGER fail_profile BEFORE UPDATE OF image ON user BEGIN SELECT RAISE(ABORT,'profile write failed'); END");
  await assert.rejects(saveAvatar(lance.id,bytes),/profile write failed/);db().exec('DROP TRIGGER fail_profile');
  assert.equal(userImage(lance.id),image);assert.deepEqual(await files(),before);
  db().prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();
  await assert.rejects(removeAvatar(lance.id),/backup/);await assert.rejects(saveAvatar(lance.id,bytes),/backup/);
  db().prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();
  assert.equal(userImage(lance.id),image);assert.deepEqual(await files(),before);
});
test('avatar routes require sign-in and same origin, and only change the signed-in account',async()=>{
  const cookie=await login();
  const form=()=>{const f=new FormData();f.set('file',new File([bytes],'photo.jpg',{type:'image/jpeg'}));f.set('user_id',tina.id);return f;};
  assert.equal((await upload(new Request('http://localhost:3426/api/avatar',{method:'POST',headers:headers(),body:form()}))).status,401);
  assert.equal((await upload(new Request('http://localhost:3426/api/avatar',{method:'POST',headers:{...headers(cookie),Origin:'https://elsewhere.invalid'},body:form()}))).status,403);
  const result=await upload(new Request('http://localhost:3426/api/avatar',{method:'POST',headers:headers(cookie),body:form()}));assert.equal(result.status,200);
  const {image}=await result.json();assert.equal(userImage(lance.id),image);assert.equal(userImage(tina.id),null);
  const context={params:Promise.resolve({id:image.split('/').pop()})};
  assert.equal((await photo(new Request(`http://localhost:3426${image}`),context)).status,401);
  const read=await photo(new Request(`http://localhost:3426${image}`,{headers:headers(cookie)}),context);
  assert.equal(read.status,200);assert.equal(read.headers.get('Cache-Control'),'private, no-store');assert.equal(read.headers.get('Content-Type'),'image/webp');
  assert.equal((await photo(new Request('http://localhost:3426/api/avatar/invalid',{headers:headers(cookie)}),{params:Promise.resolve({id:'../../wanderlust.sqlite'})})).status,404);
  assert.equal((await remove(new Request('http://localhost:3426/api/avatar',{method:'DELETE',headers:headers(cookie)}))).status,200);
  assert.equal(userImage(lance.id),null);assert.equal((await photo(new Request(`http://localhost:3426${image}`,{headers:headers(cookie)}),context)).status,404);
});
test('backup restores both private avatars and profile URLs',async()=>{
  await saveAvatar(lance.id,bytes);await saveAvatar(tina.id,bytes);
  const destination=path.join(directory,'snapshot');
  execFileSync(process.execPath,['--import','tsx','scripts/backup.ts',destination],{cwd:project,env:process.env,stdio:'pipe'});
  const restored=new Database(path.join(destination,'wanderlust.sqlite'));
  const people=restored.prepare('SELECT image FROM user').all() as {image:string}[];
  for(const person of people){const filename=avatarFilename(person.image)!;assert.deepEqual(await fs.readFile(path.join(destination,'uploads',filename)),await fs.readFile(path.join(directory,'uploads',filename)));}
  assert.equal(JSON.parse(await fs.readFile(path.join(destination,'manifest.json'),'utf8')).avatarFiles,2);restored.close();
});
test('profile photo references do not enter Scout context',()=>{
  process.env.GEMINI_API_KEY='test-placeholder-never-used-for-a-request';
  const tripId=String(mutate(lance,{action:'createTrip',data:{title:'Private test trip'}}).tripId);
  const jobId=String(mutate(lance,{action:'createJob',data:{trip_id:tripId,kind:'research',brief:'Test context only'}}).jobId);
  const job=db().prepare('SELECT context FROM ai_jobs WHERE id=?').get(jobId) as {context:string};
  assert.equal(job.context.includes('/api/avatar/'),false);assert.deepEqual(JSON.parse(job.context).people.map((p:object)=>Object.keys(p).sort()),[['id','name'],['id','name']]);
  delete process.env.GEMINI_API_KEY;
});
async function invitation(){
  const output=execFileSync(process.execPath,['--import',require.resolve('tsx'),path.join(project,'scripts/invite.ts'),'Lance'],{cwd:directory,env:process.env,encoding:'utf8'});
  assert.equal(output.includes('#token='),false);
  const names=(await fs.readdir(path.join(directory,'access'))).filter(n=>n.startsWith('Lance-setup-')).sort();
  const file=path.join(directory,'access',names[names.length-1]);
  assert.equal((await fs.stat(file)).mode&0o777,0o600);
  const text=await fs.readFile(file,'utf8');return text.match(/#token=([A-Za-z0-9_-]+)/)![1];
}
test('setup links can be renewed for the same person without changing their password or sessions',async()=>{
  const cookie=await login();assert.ok(cookie);
  const sessions=(db().prepare('SELECT count(*) n FROM session WHERE userId=?').get(lance.id) as {n:number}).n;
  const first=await invitation(),second=await invitation();assert.notEqual(first,second);
  const rows=db().prepare('SELECT token_hash,used_at FROM enrollments WHERE user_id=?').all(lance.id) as {token_hash:string;used_at:string|null}[];
  assert.equal(rows.length,1);assert.equal(rows[0].token_hash,createHash('sha256').update(second).digest('hex'));assert.equal(rows[0].used_at,null);
  assert.equal((db().prepare('SELECT password FROM account WHERE userId=?').get(lance.id) as {password:string}).password,hash);
  assert.equal((db().prepare('SELECT count(*) n FROM session WHERE userId=?').get(lance.id) as {n:number}).n,sessions);
  const old=await enroll(new Request('http://localhost:3426/api/enroll',{method:'POST',headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify({token:first,password:'New-test-password-2026!'})}));assert.equal(old.status,400);
});
test('a setup link works once, respects expiry and backups, and the new password signs in',async()=>{
  const token=await invitation();
  const request=()=>new Request('http://localhost:3426/api/enroll',{method:'POST',headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify({token,password:'New-test-password-2026!'})});
  db().prepare("UPDATE app_settings SET value='1' WHERE key='maintenance'").run();assert.equal((await enroll(request())).status,503);
  db().prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();
  const result=await enroll(request());assert.equal(result.status,200);assert.equal((await result.json()).name,'Lance');
  assert.equal((db().prepare('SELECT count(*) n FROM session WHERE userId=?').get(lance.id) as {n:number}).n,0);
  assert.equal((await enroll(request())).status,400);await login('lance','New-test-password-2026!');
  const expired=await invitation();db().prepare('UPDATE enrollments SET expires_at=? WHERE user_id=?').run('2000-01-01T00:00:00.000Z',lance.id);
  assert.equal((await enroll(new Request('http://localhost:3426/api/enroll',{method:'POST',headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify({token:expired,password:'Another-test-password-2026!'})}))).status,400);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
