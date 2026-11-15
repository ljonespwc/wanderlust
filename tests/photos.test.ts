import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {randomUUID} from 'node:crypto';
import {db,closeDb} from '../src/lib/db';
import {auth} from '../src/lib/auth';
import {mutate,appState} from '../src/lib/store';
import {saveImage} from '../src/lib/media';
import {photoToken,readPhotoToken,imageDigest} from '../src/lib/photo-tokens';
import {searchContext,photoBrief,photoSourceUrl,chosenPhotos} from '../src/lib/photo-search';
import {POST as search} from '../src/app/api/photos/route';
import {POST as upload} from '../src/app/api/media/route';
import {GET as readMedia} from '../src/app/api/media/[id]/route';
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-photo-picker-'));
process.env.WANDERLUST_DATA_DIR=directory;process.env.BETTER_AUTH_SECRET='isolated-photo-picker-test-secret';
process.env.BETTER_AUTH_URL='http://localhost:3426';process.env.WANDERLUST_ORIGINS='http://localhost:3426';
await import('../scripts/migrate');
const user={id:'photo-test-lance',name:'Lance'};
db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(user.id,user.name,'lance@wanderlust.local',Date.now(),Date.now());
const {hashPassword}=await import('better-auth/crypto');const password='Photo-picker-test-only!';
db().prepare("INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,'credential',?,?,?,?)").run(randomUUID(),user.id,user.id,await hashPassword(password),Date.now(),Date.now());
const trip=String(mutate(user,{action:'createTrip',data:{title:'Photo test',destination:'Portugal'}}).tripId);
const idea=String(mutate(user,{action:'createIdea',data:{trip_id:trip,title:'Actual place',location:'Porto',category:'activity',note:'Keep this text.'}}).ideaId);
const bytes=await sharp({create:{width:640,height:480,channels:3,background:'#3655ff'}}).jpeg().toBuffer();
const ticket={user:user.id,kind:'idea' as const,tripId:trip,ideaId:idea,url:'https://example.com/photo.jpg',source:'https://example.com/place',title:'A real photo',digest:imageDigest(bytes)};
test('photo choices are signed, account-scoped, destination-scoped, and expire',()=>{
 const token=photoToken(ticket);assert.equal(readPhotoToken(token,user.id,{tripId:trip,ideaId:idea}).title,'A real photo');
 for(const [who,target,value] of [['tina',{tripId:trip,ideaId:idea},token],[user.id,{tripId:'another-trip',ideaId:idea},token],[user.id,{tripId:trip,ideaId:'another-idea'},token],[user.id,{tripId:trip},token],[user.id,{tripId:trip,ideaId:idea},token+'x']] as const)assert.throws(()=>readPhotoToken(value,who,target),/Find photos again/);
 const original=Date.now;try{Date.now=()=>original()+25*60*60*1000;assert.throws(()=>readPhotoToken(token,user.id,{tripId:trip,ideaId:idea}),/Find photos again/);}finally{Date.now=original;}
 assert.throws(()=>photoToken({...ticket,url:'http://127.0.0.1/private'}),/Private/);
});
test('draft choices can attach to the newly saved entity but not a different photo purpose',()=>{
 const token=photoToken({...ticket,tripId:undefined,ideaId:undefined,kind:'trip'});
 assert.equal(readPhotoToken(token,user.id,{tripId:trip}).kind,'trip');assert.throws(()=>readPhotoToken(token,user.id,{tripId:trip,ideaId:idea}),/Find photos again/);
});
test('saved photo searches use actual idea context and reject cross-trip IDs',async()=>{
 const context=await searchContext({kind:'idea',tripId:trip,ideaId:idea,title:'Wrong place',location:'Wrong country'});assert.equal(context.title,'Actual place');assert.equal(context.location,'Porto');
 const other=String(mutate(user,{action:'createTrip',data:{title:'Other'}}).tripId);await assert.rejects(()=>searchContext({kind:'idea',tripId:other,ideaId:idea,title:'Any'}),/this trip/);
 await assert.rejects(()=>searchContext({kind:'trip',title:''}),/destination/);
 assert.equal((await searchContext({kind:'idea',tripId:trip,title:'A walk in Porto'})).location,'Portugal');
 await assert.rejects(()=>searchContext({kind:'idea',tripId:trip,title:'A museum'}),/specific place/);
 await assert.rejects(()=>searchContext({kind:'idea',tripId:trip,title:'',location:'Porto'}),/specific place/);
 assert.equal((await searchContext({kind:'idea',tripId:trip,title:'',url:'https://www.serralves.pt/'})).url,'https://www.serralves.pt/');
});
test('trip covers lead with the current destination rather than a personal title or saved destination',async()=>{
 const brief=photoBrief(await searchContext({kind:'trip',tripId:trip,title:'Our next adventure',location:'Madeira',note:'Funchal and the north coast'}));
 assert.equal(brief.use,'trip-cover');assert.equal(brief.subject,'Madeira');assert.equal(brief.tripTitle,'Our next adventure');assert.equal(brief.notes,'Funchal and the north coast');
 assert.match(brief.guidance,/whole trip/);assert.match(brief.guidance,/recognizable landmarks/i);
 const newTrip=photoBrief(await searchContext({kind:'trip',title:'Portugal'}));assert.equal(newTrip.subject,'Portugal');
 const savedTrip=photoBrief(await searchContext({kind:'trip',tripId:trip,title:'Together'}));assert.equal(savedTrip.subject,'Portugal');
});
test('idea photos keep the exact idea and derive geographic context from its trip',async()=>{
 const saved=photoBrief(await searchContext({kind:'idea',tripId:trip,ideaId:idea,title:'Wrong museum',tripDestination:'Wrong country'}));
 assert.equal(saved.use,'idea-photo');assert.equal(saved.subject,'Actual place');assert.equal(saved.location,'Porto');assert.equal(saved.tripDestination,'Portugal');assert.equal(saved.category,'activity');assert.match(saved.guidance,/intended site or branch/);
 // Add/edit forms must use the unsaved form values, not the old saved title.
 const draft=photoBrief(await searchContext({kind:'idea',tripId:trip,title:'Museu de Serralves',location:'Porto',category:'activity',url:'https://www.serralves.pt/',note:'The museum, not the park.'}));
 assert.equal(draft.subject,'Museu de Serralves');assert.equal(draft.source,'https://www.serralves.pt/');assert.equal(draft.tripDestination,'Portugal');assert.equal(draft.notes,'The museum, not the park.');
});
test('category briefs keep venue and trail photos specific without turning them into destination covers',async()=>{
 for(const [category,phrase] of [['stay','exact property'],['food','actual dining room'],['hike','named trail'],['tour','actual route'],['flight','stated route']]){
  const brief=photoBrief(await searchContext({kind:'idea',title:'Our choice',location:'Porto',category}));assert.equal(brief.use,'idea-photo');assert.ok(brief.guidance.includes(phrase));assert.equal(brief.subject,'Our choice');
 }
 assert.equal(photoBrief(await searchContext({kind:'idea',title:'A walk in Porto',category:'unknown'})).use,'idea-photo');
});
test('the picker excludes Maps content and private URLs from imported publisher images',()=>{
 assert.equal(photoSourceUrl('https://hotel.example/terrace.jpg'),'https://hotel.example/terrace.jpg');
 for(const url of ['https://maps.googleapis.com/photos/x','https://lh3.googleusercontent.com/photo','http://localhost:3226/private','https://commons.wikimedia.org/wiki/File:Photo.jpg'])assert.throws(()=>photoSourceUrl(url));
});
test('ranking cannot invent images, duplicate a photo, or exceed five choices',()=>{
 const images=Array.from({length:6},(_,i)=>({url:`https://example.com/${i}.jpg`,source:'https://example.com/place',title:'Actual place',evidence:'Actual place',bytes,preview:bytes,digest:String(i)}));
 assert.deepEqual(chosenPhotos({photos:[{index:0,title:'One'},{index:0,title:'Repeated'},{index:80,title:'Invented'},{index:1,title:'Two'}]},images).map(i=>i.label),['One','Two']);
 assert.throws(()=>chosenPhotos({photos:images.map((_,index)=>({index,title:'Photo'}))},images));
});
test('chosen photos become the card image while keeping existing photos and idea content',async()=>{
 const original=await saveImage(bytes,trip,idea,'Original');const selected=await saveImage(bytes,trip,idea,'Selected','https://example.com/place',user.id,true);
 const saved=appState(user,trip).ideas.find(i=>i.id===idea)!;assert.deepEqual(saved.media.map(m=>m.id),[selected,original]);assert.equal(saved.note,'Keep this text.');assert.equal(saved.origin,'human');assert.equal(saved.media[0].source_url,'https://example.com/place');
 const before=saved.media.length;await assert.rejects(()=>saveImage(Buffer.from('not an image'),trip,idea,'Bad','',user.id,true));assert.equal(appState(user,trip).ideas.find(i=>i.id===idea)!.media.length,before);
});
test('photo routes authenticate, enforce origin, preserve invalid selections, and accept manual uploads',async()=>{
 const login=await auth().handler(new Request('http://localhost:3426/api/auth/sign-in/email',{method:'POST',headers:{Origin:'http://localhost:3426','Content-Type':'application/json'},body:JSON.stringify({email:'lance@wanderlust.local',password})}));assert.equal(login.status,200);
 const cookie=login.headers.getSetCookie().map(c=>c.split(';')[0]).join('; '),headers={Origin:'http://localhost:3426',Cookie:cookie};
 const request=(h:Record<string,string>)=>new Request('http://localhost:3426/api/photos',{method:'POST',headers:{...h,'Content-Type':'application/json'},body:JSON.stringify({kind:'trip',title:'Porto'})});
 assert.equal((await search(request({Origin:headers.Origin}))).status,401);assert.equal((await search(request({...headers,Origin:'https://elsewhere.invalid'}))).status,403);
 const before=appState(user,trip).ideas[0].media.length;
 const invalid=new FormData();invalid.set('trip_id',trip);invalid.set('idea_id',idea);invalid.set('photo_token','invalid');
 assert.equal((await upload(new Request('http://localhost:3426/api/media',{method:'POST',headers,body:invalid}))).status,409);assert.equal(appState(user,trip).ideas[0].media.length,before);
 const manual=new FormData();manual.set('trip_id',trip);manual.set('idea_id',idea);manual.set('make_cover','1');manual.set('file',new File([bytes],'manual.jpg',{type:'image/jpeg'}));
 const response=await upload(new Request('http://localhost:3426/api/media',{method:'POST',headers,body:manual}));assert.equal(response.status,200);const {mediaId}=await response.json();assert.equal(appState(user,trip).ideas[0].media[0].id,mediaId);
});
test('a failed thumbnail write cleans up a later successful original without changing saved photos',async t=>{
 const files=()=>fs.readdir(path.join(directory,'uploads')).then(names=>names.sort());
 const before=await files(),count=(db().prepare('SELECT count(*) n FROM media').get() as {n:number}).n;
 const original=fs.writeFile;
 t.mock.method(fs,'writeFile',async(...args:Parameters<typeof fs.writeFile>)=>{
  if(String(args[0]).endsWith('-thumb.webp'))throw new Error('simulated object-store failure');
  await new Promise(resolve=>setTimeout(resolve,25));
  return original(...args);
 });
 await assert.rejects(saveImage(bytes,trip,idea,'Failed pair'),/object-store failure/);
 assert.deepEqual(await files(),before);
 assert.equal((db().prepare('SELECT count(*) n FROM media').get() as {n:number}).n,count);
});
test('membership revoked while photo storage is being read prevents delivery',async t=>{
 const session=await auth().handler(new Request('http://localhost:3426/api/auth/sign-in/email',{method:'POST',headers:{Origin:'http://localhost:3426','Content-Type':'application/json'},body:JSON.stringify({email:'lance@wanderlust.local',password})}));
 assert.equal(session.status,200);
 const cookie=session.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
 const mediaId=(db().prepare('SELECT id FROM media WHERE trip_id=? LIMIT 1').get(trip) as {id:string}).id;
 const original=fs.readFile;
 t.mock.method(fs,'readFile',async(...args:Parameters<typeof fs.readFile>)=>{
  const result=await original(...args);
  if(String(args[0]).endsWith('.webp'))db().prepare('DELETE FROM trip_members WHERE trip_id=? AND user_id=?').run(trip,user.id);
  return result;
 });
 try{
  const result=await readMedia(new Request(`http://localhost:3426/api/media/${mediaId}`,{headers:{Cookie:cookie}}),{params:Promise.resolve({id:mediaId})});
  assert.equal(result.status,404);
 }finally{db().prepare("INSERT OR IGNORE INTO trip_members(trip_id,user_id,role) VALUES(?,?,'owner')").run(trip,user.id);}
});
test('saved cover and full photo survive a database reopen without any Google request',async()=>{
 const before=appState(user,trip).ideas.find(i=>i.id===idea)!;
 const mediaId=before.media[0].id;
 db().prepare('INSERT OR REPLACE INTO app_settings(key,value) VALUES(?,?)').run(`maps-budget:${new Date().toISOString().slice(0,7)}`,'1000');
 const saved=appState(user,trip).ideas.find(i=>i.id===idea)!;assert.equal(saved.media[0].id,mediaId);assert.equal(saved.note,before.note);
 const login=await auth().handler(new Request('http://localhost:3426/api/auth/sign-in/email',{method:'POST',headers:{Origin:'http://localhost:3426','Content-Type':'application/json'},body:JSON.stringify({email:'lance@wanderlust.local',password})}));assert.equal(login.status,200);
 const cookie=login.headers.getSetCookie().map(c=>c.split(';')[0]).join('; '),original=global.fetch;let calls=0;
 try{
  global.fetch=async()=>{calls++;throw new Error('Saved photos must not call a provider.');};
  for(const suffix of ['', '?full=1']){
   const response=await readMedia(new Request(`http://localhost:3426/api/media/${mediaId}${suffix}`,{headers:{Cookie:cookie}}),{params:Promise.resolve({id:mediaId})});
   assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'image/webp');
   const meta=await sharp(Buffer.from(await response.arrayBuffer())).metadata();assert.equal(meta.width,640);assert.equal(meta.height,480);
  }
  assert.equal(calls,0);
 }finally{global.fetch=original;}
 assert.equal((await readMedia(new Request(`http://localhost:3426/api/media/${mediaId}`),{params:Promise.resolve({id:mediaId})})).status,401);
 closeDb();assert.equal(appState(user,trip).ideas.find(i=>i.id===idea)!.media[0].id,mediaId);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
