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
import {searchContext,photoSourceUrl,chosenPhotos} from '../src/lib/photo-search';
import {POST as search} from '../src/app/api/photos/route';
import {POST as upload} from '../src/app/api/media/route';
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
test('saved photo searches use actual idea context and reject cross-trip IDs',()=>{
 const context=searchContext({kind:'idea',tripId:trip,ideaId:idea,title:'Wrong place',location:'Wrong country'});assert.equal(context.title,'Actual place');assert.equal(context.location,'Porto');
 const other=String(mutate(user,{action:'createTrip',data:{title:'Other'}}).tripId);assert.throws(()=>searchContext({kind:'idea',tripId:other,ideaId:idea,title:'Any'}),/this trip/);
 assert.throws(()=>searchContext({kind:'trip',title:''}),/destination/);
 assert.equal(searchContext({kind:'idea',tripId:trip,title:'A walk'}).location,'Portugal');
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
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
