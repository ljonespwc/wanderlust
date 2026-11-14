import {isMember} from './access';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import * as webpush from 'web-push';
import { db, dataDir, maintenance } from './db';
import { preferences } from './companion';
import { activityCategory, activityLink, type Activity, type Preferences } from './companion-types';
import { HttpError } from './auth';
export type PushKey={publicKey:string;privateKey:string;subject:string};
export function pushKey():PushKey|null{try{return JSON.parse(fs.readFileSync(path.join(dataDir(),'push-key.json'),'utf8'))}catch{return null}}
export function validateSubscription(input:unknown){
 const s=input as {endpoint?:unknown;keys?:{p256dh?:unknown;auth?:unknown}};
 if(typeof s?.endpoint!=='string'||s.endpoint.length>4096||typeof s.keys?.p256dh!=='string'||typeof s.keys?.auth!=='string')throw new HttpError('This browser did not provide a valid subscription.');
 let u:URL;try{u=new URL(s.endpoint)}catch{throw new HttpError('Invalid notification service.');}
 const host=u.hostname.toLowerCase();
 const allowed=host==='fcm.googleapis.com'||host==='updates.push.services.mozilla.com'||host.endsWith('.push.services.mozilla.com')||host==='web.push.apple.com'||host.endsWith('.push.apple.com')||host.endsWith('.notify.windows.com');
 if(u.protocol!=='https:'||u.username||u.password||(u.port&&u.port!=='443')||!allowed)throw new HttpError('Unsupported notification service.');
 if(!/^[\w=-]+$/.test(s.keys.p256dh)||! /^[\w=-]+$/.test(s.keys.auth)||Buffer.from(s.keys.p256dh,'base64url').length!==65||Buffer.from(s.keys.auth,'base64url').length!==16)throw new HttpError('Invalid notification keys.');
 return {endpoint:s.endpoint,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}};
}
export function subscriptionId(endpoint:string){return createHash('sha256').update(endpoint).digest('hex');}
export function saveSubscription(userId:string,sessionId:string,input:unknown){
 if(!pushKey())throw new HttpError('Notifications are not configured yet.');
 const s=validateSubscription(input),id=subscriptionId(s.endpoint);
 const existing=db().prepare('SELECT user_id,session_id FROM push_subscriptions WHERE id=?').get(id) as {user_id:string;session_id:string}|undefined;
 if(existing&&(existing.user_id!==userId||existing.session_id!==sessionId))db().prepare('DELETE FROM push_subscriptions WHERE id=?').run(id);
 const after=(db().prepare('SELECT COALESCE(MAX(id),0) n FROM activity').get() as {n:number}).n;
 db().prepare('INSERT INTO push_subscriptions(id,user_id,session_id,endpoint,p256dh,auth,created_at,start_activity_id) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET session_id=excluded.session_id,p256dh=excluded.p256dh,auth=excluded.auth').run(id,userId,sessionId,s.endpoint,s.keys.p256dh,s.keys.auth,Date.now(),after);
 return id;
}
export function removeSessionSubscriptions(sessionId:string){db().prepare('DELETE FROM push_subscriptions WHERE session_id=?').run(sessionId);}
export function quietUntil(p:Preferences,stamp:number){
 if(p.quietStart===p.quietEnd)return stamp;
 const formatter=new Intl.DateTimeFormat('en-GB',{timeZone:p.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const inside=(ms:number)=>{const hhmm=formatter.format(new Date(ms));return p.quietStart<p.quietEnd?hhmm>=p.quietStart&&hhmm<p.quietEnd:hhmm>=p.quietStart||hhmm<p.quietEnd};
 if(!inside(stamp))return stamp;
 // Walk real minutes: DST gaps and repeated hours follow the chosen time zone.
 for(let i=1;i<=1500;i++){const next=Math.floor(stamp/60_000)*60_000+i*60_000;if(!inside(next))return next;}
 return stamp+86_400_000;
}
type StoredActivity=Activity & {recipient_id:string;push_done:number};
type Subscription={id:string;user_id:string;session_id:string;endpoint:string;p256dh:string;auth:string;created_at:number;start_activity_id:number;expiresAt:number|string};
type Delivery={id:string;subscription_id:string;activity_ids:string;trip_id:string;tag:string;attempts:number;available_at:number;done:number};
function activeSubscriptions(userId?:string){
 const rows=db().prepare(`SELECT p.*,s.expiresAt FROM push_subscriptions p LEFT JOIN session s ON s.id=p.session_id ${userId?'WHERE p.user_id=?':''}`).all(...(userId?[userId]:[])) as Subscription[];
 return rows.filter(s=>{if(!s.expiresAt||new Date(s.expiresAt).getTime()<=Date.now()){db().prepare('DELETE FROM push_subscriptions WHERE id=?').run(s.id);return false}return true});
}
function eligible(a:StoredActivity,p:Preferences){
 if(a.read_at||p.mutedTrips.includes(a.trip_id)||!p.categories.includes(activityCategory(a.kind)))return false;
 if(!isMember(a.recipient_id,a.trip_id))return false;
 if(a.kind==='must'){const priority=Boolean(db().prepare('SELECT 1 FROM reactions WHERE idea_id=? AND must_do=1 LIMIT 1').get(a.entity_id));if(priority===(a.detail==='removed priority from'))return false;}
 if(a.kind==='both'){const loved=(db().prepare("SELECT count(*) n FROM reactions WHERE idea_id=? AND response='love'").get(a.entity_id) as {n:number}).n;if(loved!==2)return false;}
 return true;
}
export function queuePendingPush(stamp=Date.now()){
 if(maintenance())return;
 db().transaction(()=>{
 const pending=db().prepare('SELECT * FROM activity WHERE push_done=0 AND updated_at<=? ORDER BY updated_at').all(stamp-60_000) as StoredActivity[];
 const groups=new Map<string,StoredActivity[]>();
 for(const a of pending){const p=preferences(a.recipient_id);if(!eligible(a,p)){db().prepare('UPDATE activity SET push_done=1 WHERE id=?').run(a.id);continue}if(quietUntil(p,stamp)>stamp)continue;const key=`${a.recipient_id}:${a.trip_id}`;groups.set(key,[...(groups.get(key)||[]),a]);}
 for(const events of groups.values()){
  const first=events[0];
  for(const s of activeSubscriptions(first.recipient_id)){
   const relevant=events.filter(a=>a.id>s.start_activity_id);if(!relevant.length)continue;
   const id=randomUUID();db().prepare('INSERT INTO push_deliveries(id,subscription_id,activity_ids,trip_id,tag,available_at) VALUES(?,?,?,?,?,?)').run(id,s.id,JSON.stringify(relevant.map(a=>({id:a.id,version:a.updated_at}))),first.trip_id,id,stamp);
  }
  for(const a of events)db().prepare('UPDATE activity SET push_done=1 WHERE id=?').run(a.id);
 }
 })();
}
export function queueTest(userId:string,sessionId:string,endpoint:string){
 const s=db().prepare('SELECT * FROM push_subscriptions WHERE id=? AND user_id=? AND session_id=?').get(subscriptionId(endpoint),userId,sessionId) as {id:string;last_test_at:number}|undefined;
 if(!s)throw new HttpError('Turn on notifications on this device first.');
 if(Date.now()-s.last_test_at<30_000)throw new HttpError('Give the test a moment before trying again.');
 const id=randomUUID();db().transaction(()=>{db().prepare('UPDATE push_subscriptions SET last_test_at=? WHERE id=?').run(Date.now(),s.id);db().prepare('INSERT INTO push_deliveries(id,subscription_id,activity_ids,trip_id,tag,available_at) VALUES(?,?,?,?,?,?)').run(id,s.id,'[]','',id,Date.now())})();return id;
}
export async function deliverPush(send:typeof webpush.sendNotification=webpush.sendNotification,stamp=Date.now()){
 if(maintenance())return;
 const key=pushKey();if(!key)return;
 const subscriptions=activeSubscriptions();
 const jobs=db().prepare('SELECT * FROM push_deliveries WHERE done=0 AND available_at<=? ORDER BY available_at LIMIT 20').all(stamp) as Delivery[];
 for(const job of jobs){
  const s=subscriptions.find(s=>s.id===job.subscription_id);if(!s)continue;
  const p=preferences(s.user_id),refs=JSON.parse(job.activity_ids) as {id:number;version:number}[];
  const events=refs.map(ref=>db().prepare('SELECT * FROM activity WHERE id=? AND recipient_id=? AND updated_at=?').get(ref.id,s.user_id,ref.version) as StoredActivity|undefined).filter((a):a is StoredActivity=>Boolean(a&&eligible(a,p)));
  const test=refs.length===0;
  if(!test&&!events.length){db().prepare("UPDATE push_deliveries SET done=1,outcome='skipped' WHERE id=?").run(job.id);continue;}
  const after=test?stamp:quietUntil(p,stamp);if(after>stamp){db().prepare('UPDATE push_deliveries SET available_at=? WHERE id=?').run(after,job.id);continue;}
  // Atomic lease prevents simultaneous workers; stable topic/tag makes ambiguous retries replace the same alert.
  const claimed=db().prepare('UPDATE push_deliveries SET available_at=?,attempts=attempts+1 WHERE id=? AND done=0 AND available_at<=?').run(stamp+60_000,job.id,stamp);if(!claimed.changes)continue;
  const target=events.length===1?activityLink(events[0]):events.length?`/?trip=${encodeURIComponent(job.trip_id)}&updates=1`:'/?updates=1';
  // Keep lock-screen copy playful without including names, places, comments or booking details.
  const messages:Record<string,string>={
   idea:'A new idea for the trip. See what you think.',
   comment:'There’s a new comment on an idea.',
   must:'The trip’s priorities changed. Come see.',
   both:'It’s a match! You both love an idea.',
   reaction:'Someone’s weighed in. See what they think.',
   edit:'An idea has a fresh update. Take another look.',
   photo:'A new photo’s been added. Have a look.',
   trip:'Your adventure is taking shape. See what’s new.',
   day:'Another day to look forward to. See the plan.',
   schedule:'A little change of plans. See what’s new.',
   booking:'Your plans have an update. Take a peek.',
   scout_ready:'Scout’s results are ready. See what you think.',
   scout_failed:'Scout couldn’t finish. Try again.'
  };
  const body=test?'Some things to look forward to. Your trip updates are on.':events.length>1?'A few things have changed. Catch up on your trip.':messages[events[0].kind]||'A little nudge from Wanderlust. Come see what’s new.';
  const payload=JSON.stringify({title:'Wanderlust ✨',body,url:target,tag:job.tag,owner:s.user_id});
  try{
   await send({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth}},payload,{vapidDetails:{subject:key.subject,publicKey:key.publicKey,privateKey:key.privateKey},TTL:3600,urgency:'normal',topic:job.tag.replaceAll('-','').slice(0,32),timeout:15_000});
   db().prepare("UPDATE push_deliveries SET done=1,outcome='sent' WHERE id=?").run(job.id);
  }catch(e){
   const code=Number((e as {statusCode?:number}).statusCode||0);
   if(code===404||code===410)db().prepare('DELETE FROM push_subscriptions WHERE id=?').run(s.id);
   else if(job.attempts>=4||(code>=400&&code<500&&code!==429))db().prepare("UPDATE push_deliveries SET done=1,outcome='failed' WHERE id=?").run(job.id);
   else db().prepare('UPDATE push_deliveries SET available_at=?,outcome=? WHERE id=?').run(stamp+Math.min(3_600_000,30_000*2**job.attempts),`retry:${code||'network'}`,job.id);
  }
 }
}
