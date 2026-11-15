// Test harness only. Never deploy: it permits changing the fixture's gates.
// Auth, confirmation, eligibility checks and the sender are actual app modules.
import {auth,withUser,checkOrigin} from '../../src/lib/auth';
import {POST as confirm} from '../../src/app/api/email-auth/route';
import {GET as sharingState,POST as sharing} from '../../src/app/api/sharing/route';
import {POST as join} from '../../src/app/api/join/route';
import {GET as data} from '../../src/app/api/data/route';
import {GET as pageSettings,POST as pageSave} from '../../src/app/api/trip-page/route';
import {GET as pagePhoto} from '../../src/app/api/trip-page/[token]/media/[id]/route';
import {publicTripPage} from '../../src/lib/trip-pages';
import {failure} from '../../src/lib/http';
import {GET as privatePhoto} from '../../src/app/api/media/[id]/route';
import {GET as avatar} from '../../src/app/api/avatar/[id]/route';
import {POST as uploadAvatar,DELETE as removeAvatar} from '../../src/app/api/avatar/route';
import {POST as enroll} from '../../src/app/api/enroll/route';
import {GET as activity} from '../../src/app/api/activity/route';
import {mutateCompanion} from '../../src/lib/companion-reader';
import {saveTravelStyleAsync} from '../../src/lib/travel-style-actions';
import {createTrip} from '../../src/lib/trip-creation';
import {editTrip} from '../../src/lib/trip-edit';
import {createIdea} from '../../src/lib/idea-creation';
import {ideaFeedbackActions,mutateIdeaFeedback} from '../../src/lib/idea-feedback';
import {dayActions,mutateDays} from '../../src/lib/day-plan';
import {ideaEditActions,mutateIdeaEdit} from '../../src/lib/idea-edit';
import {transportEntryActions,saveTransportEntry} from '../../src/lib/transport-entry';
import {POST as places} from '../../src/app/api/places/route';
import {GET as placePhoto} from '../../src/app/api/places/photo/route';
import {searchContext} from '../../src/lib/photo-search';
import {POST as flights} from '../../src/app/api/flights/route';
import {POST as uploadMedia} from '../../src/app/api/media/route';
import {previewCandidate} from '../../src/lib/media';
export default {
  async fetch(request:Request,env:Record<string,unknown>){
    const pathname=new URL(request.url).pathname;
    // Deterministic image double: these tests exercise D1/R2 persistence and
    // authorization. Actual provider image fidelity remains a staging check.
    let contextEnv:Record<string,unknown>={...env,IMAGES:{info:async()=>({width:8,height:8,format:'png'}),input:()=>({transform:()=>({output:async()=>({response:()=>new Response('synthetic-avatar-webp')})})})}};
    if(env.TEST_AVATAR_RESPONSE_LOST==='1'&&['/api/avatar','/api/media'].includes(pathname)){
      const db=env.DB as {prepare(sql:string):any;batch(statements:any[]):Promise<unknown>;exec(sql:string):Promise<unknown>};
      const statements=new WeakMap<object,{raw:any;sql:string}>();
      const wrap=(raw:any,sql:string):any=>{
        const proxy=new Proxy(raw,{get(target,key){if(key==='bind')return (...values:unknown[])=>wrap(target.bind(...values),sql);const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});
        statements.set(proxy,{raw,sql});return proxy;
      };
      contextEnv={...contextEnv,DB:{prepare:(sql:string)=>wrap(db.prepare(sql),sql),exec:(sql:string)=>db.exec(sql),batch:async(batch:object[])=>{
        const entries=batch.map(statement=>statements.get(statement)!);const result=await db.batch(entries.map(entry=>entry.raw));
        if(entries.some(entry=>entry.sql.startsWith('UPDATE user SET image=')||entry.sql.startsWith('INSERT INTO media ')))throw new Error('Synthetic lost D1 commit response');
        return result;
      }}};
    }
    if(env.TEST_UPLOAD_PAUSE==='1'&&pathname==='/api/media'){
      const uploads=env.UPLOADS as {put(...args:unknown[]):Promise<unknown>;delete(key:string):Promise<void>};
      contextEnv={...contextEnv,UPLOADS:{put:async(...args:unknown[])=>{const saved=await uploads.put(...args);await fetch('https://fixture-hold.invalid/upload');return saved;},delete:(key:string)=>uploads.delete(key)}};
    }
    if(env.TEST_PHOTO_PAUSE==='1'&&(pathname.includes('/media/')||pathname.startsWith('/api/avatar/'))){
      const uploads=env.UPLOADS as {get(key:string):Promise<unknown>};
      contextEnv={...contextEnv,UPLOADS:{get:async(key:string)=>{
        const object=await uploads.get(key);
        await fetch('https://fixture-hold.invalid/photo'); // intercepted test I/O
        return object;
      }}};
    }
    Reflect.set(globalThis,Symbol.for('__cloudflare-context__'),{env:contextEnv});
    for(const [key,value] of Object.entries(env))if(typeof value==='string')process.env[key]=value;
    if(pathname==='/fixture/photo-gate'){
      env.TEST_PHOTO_PAUSE=(await request.json() as {hold:boolean}).hold?'1':'0';
      return new Response('fixture updated');
    }
    if(pathname==='/fixture/gates'){
      const values=await request.json() as Record<string,string>;
      for(const key of ['WANDERLUST_PUBLIC_SIGNUP','WANDERLUST_EMAIL_ENABLED','TEST_AVATAR_RESPONSE_LOST','TEST_UPLOAD_PAUSE'])if(values[key])env[key]=process.env[key]=values[key];
      return new Response('fixture updated');
    }
    if(pathname==='/api/email-auth')return confirm(request);
    if(pathname==='/api/enroll')return enroll(request);
    if(pathname==='/api/activity')return activity(request);
    if(pathname==='/api/places')return places(request);
    if(pathname==='/api/flights')return flights(request);
    if(pathname==='/api/media')return uploadMedia(request);
    if(pathname==='/fixture/candidate-photo'){
      try{checkOrigin(request);return await withUser(request.headers,async()=>{const body=await request.json() as {id:string};return Response.json(await previewCandidate(body.id,async source=>{await fetch('https://fixture-hold.invalid/candidate');return {bytes:Buffer.from('synthetic-source-image'),source};}));});}catch(error){return failure(error);}
    }
    if(pathname==='/api/places/photo')return placePhoto(request);
    if(pathname==='/fixture/photo-context'){
      try{checkOrigin(request);return await withUser(request.headers,async()=>Response.json(await searchContext(await request.json())));}catch(error){return failure(error);}
    }
    if(pathname==='/fixture/companion'){
      try{checkOrigin(request);return await withUser(request.headers,async user=>{const body=await request.json() as {action:string;data:unknown};return Response.json(await (ideaEditActions.has(body.action)?mutateIdeaEdit(user,body.action,body.data):transportEntryActions.has(body.action)?saveTransportEntry(user,body.action,body.data):dayActions.has(body.action)?mutateDays(user,body.action,body.data):ideaFeedbackActions.has(body.action)?mutateIdeaFeedback(user,body.action,body.data):body.action==='createIdea'?createIdea(user,body.data):body.action==='editTrip'?editTrip(user,body.data):body.action==='createTrip'?createTrip(user,body.data):body.action==='saveTravelStyle'?saveTravelStyleAsync(user,body.data):mutateCompanion(user,body.action,body.data)));});}catch(error){return failure(error);}
    }
    if(pathname==='/api/sharing')return request.method==='GET'?sharingState(request):sharing(request);
    if(pathname==='/api/join')return join(request);
    if(pathname==='/api/data')return data(request);
    if(pathname==='/api/avatar')return request.method==='POST'?uploadAvatar(request):removeAvatar(request);
    const privateMedia=pathname.match(/^\/api\/media\/([^/]+)$/);
    if(privateMedia)return privatePhoto(request,{params:Promise.resolve({id:privateMedia[1]})});
    const avatarId=pathname.match(/^\/api\/avatar\/([^/]+)$/);
    if(avatarId)return avatar(request,{params:Promise.resolve({id:avatarId[1]})});
    if(pathname==='/api/trip-page')return request.method==='GET'?pageSettings(request):pageSave(request);
    const photo=pathname.match(/^\/api\/trip-page\/([^/]+)\/media\/([^/]+)$/);
    if(photo)return pagePhoto(request,{params:Promise.resolve({token:photo[1],id:photo[2]})});
    if(pathname.startsWith('/fixture/public-page/')){
      try{return Response.json(await publicTripPage(pathname.split('/').at(-1)!));}catch(error){return failure(error);}
    }
    return auth().handler(request);
  }
};
