import {randomUUID} from 'node:crypto';
import {all,first,commit,readBatch} from '@/lib/sql';
import {pushKey} from '@/lib/push-key';
import {query,type WriteGuard} from './sql-types';
import {writableGuard} from './sql-access';
import {pushSessionGuard} from './push-plan';
import {readPreferences} from './companion-view';
import {quietUntil} from './push-values';
import {eligiblePush,pushPayload,type PushActivity} from './push-content';
import {HttpError} from './errors';
import {sendPush} from './cloudflare/push-send';

const changed=()=>new HttpError('Notification state changed.',409,'PUSH_CHANGED');
const conflict=(e:unknown)=>e instanceof HttpError&&e.code==='PUSH_CHANGED';
const prefs=`COALESCE((SELECT json_object('timezone',timezone,'quiet_start',quiet_start,'quiet_end',quiet_end,'categories',categories,'muted_trips',muted_trips,'dismissed_cards',dismissed_cards,'guide',guide) FROM companion_preferences WHERE user_id=a.recipient_id),'')`;
const context=`SELECT a.*,${prefs} pref_json,
  EXISTS(SELECT 1 FROM trip_members WHERE trip_id=a.trip_id AND user_id=a.recipient_id) member,
  EXISTS(SELECT 1 FROM reactions WHERE idea_id=a.entity_id AND must_do=1) priority,
  (SELECT count(*) FROM reactions WHERE idea_id=a.entity_id AND response='love') loved FROM activity a`;
const preferences=(raw:string)=>readPreferences(raw?JSON.parse(raw):undefined);
const fingerprint=(events:PushActivity[])=>JSON.stringify([...events].sort((a,b)=>a.id-b.id).map(a=>[a.id,a.updated_at,a.push_done,a.read_at,Buffer.from(a.pref_json).toString('hex').toUpperCase(),a.member,a.priority,a.loved]));
function activityGuard(events:PushActivity[]):WriteGuard{
  return {query:query(`SELECT 1 WHERE (SELECT json_group_array(json_array(id,updated_at,push_done,read_at,hex(pref_json),member,priority,loved)) FROM (${context} WHERE a.id IN (SELECT value FROM json_each(?)) ORDER BY a.id))=?`,JSON.stringify(events.map(a=>a.id)),fingerprint(events)),error:changed()};
}
const validSession=(stamp:number)=>`EXISTS(SELECT 1 FROM session s WHERE s.id=p.session_id AND s.userId=p.user_id AND CASE WHEN typeof(s.expiresAt) IN ('integer','real') THEN s.expiresAt ELSE unixepoch(s.expiresAt)*1000 END>${stamp})`;
export async function groupPendingPush(stamp=Date.now()){
  await commit([query(`DELETE FROM push_subscriptions AS p WHERE NOT ${validSession(stamp)}`)],[writableGuard()]);
  const pending=await all<PushActivity>(query(`${context} WHERE a.push_done=0 AND a.updated_at<=? ORDER BY a.updated_at,a.id`,stamp-60_000));
  const groups=new Map<string,PushActivity[]>(),skipped:PushActivity[]=[];
  for(const a of pending){const p=preferences(a.pref_json);if(!eligiblePush(a,p)){skipped.push(a);continue;}if(quietUntil(p,stamp)>stamp)continue;const key=JSON.stringify([a.recipient_id,a.trip_id]);groups.set(key,[...(groups.get(key)||[]),a]);}
  const complete=(events:PushActivity[])=>query('UPDATE activity SET push_done=1 WHERE id IN (SELECT value FROM json_each(?))',JSON.stringify(events.map(a=>a.id)));
  if(skipped.length)try{await commit([complete(skipped)],[writableGuard(),activityGuard(skipped)]);}catch(e){if(!conflict(e))throw e;}
  for(const events of groups.values()){
    const first=events[0],id=randomUUID(),refs=JSON.stringify(events.map(a=>({id:a.id,version:a.updated_at})));
    try{await commit([
      query(`INSERT INTO push_deliveries(id,subscription_id,activity_ids,trip_id,tag,available_at)
        SELECT ?||p.id,p.id,(SELECT json_group_array(json(value)) FROM json_each(?) WHERE json_extract(value,'$.id')>p.start_activity_id),?,?,?
        FROM push_subscriptions p WHERE p.user_id=? AND ${validSession(stamp)}
        AND EXISTS(SELECT 1 FROM json_each(?) WHERE json_extract(value,'$.id')>p.start_activity_id)`,id+':',refs,first.trip_id,id,stamp,first.recipient_id,refs),complete(events)
    ],[writableGuard(),activityGuard(events)]);}catch(e){if(!conflict(e))throw e;}
  }
}
type Delivery={id:string;subscription_id:string;activity_ids:string;trip_id:string;tag:string;attempts:number;available_at:number;done:number};
type Device={id:string;user_id:string;session_id:string;endpoint:string;p256dh:string;auth:string};
const deliveryGuard=(job:Delivery):WriteGuard=>({query:query('SELECT 1 FROM push_deliveries WHERE id=? AND done=0 AND attempts=? AND available_at=?',job.id,job.attempts,job.available_at),error:changed()});
const deviceGuard=(s:Device):WriteGuard=>({query:query('SELECT 1 FROM push_subscriptions WHERE id=? AND user_id=? AND session_id=? AND endpoint=? AND p256dh=? AND auth=?',s.id,s.user_id,s.session_id,s.endpoint,s.p256dh,s.auth),error:changed()});
const preferenceQuery=(userId:string)=>query('SELECT * FROM companion_preferences WHERE user_id=?',userId);
function preferenceGuard(userId:string,raw:Record<string,string>|undefined):WriteGuard{
  return {query:raw?query('SELECT 1 FROM companion_preferences WHERE user_id=? AND timezone=? AND quiet_start=? AND quiet_end=? AND categories=? AND muted_trips=?',userId,raw.timezone,raw.quiet_start,raw.quiet_end,raw.categories,raw.muted_trips):query('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM companion_preferences WHERE user_id=?)',userId),error:changed()};
}
export async function processPush(id:string,send=sendPush,stamp=Date.now()){
  const key=pushKey();if(!key)return;
  const job=await first<Delivery>(query('SELECT * FROM push_deliveries WHERE id=? AND done=0 AND available_at<=?',id,stamp));if(!job)return;
  const s=await first<Device>(query('SELECT * FROM push_subscriptions WHERE id=?',job.subscription_id));if(!s)return;
  if(!await first(pushSessionGuard(s.user_id,s.session_id,stamp).query)){
    try{await commit([query(`DELETE FROM push_subscriptions AS p WHERE id=? AND NOT ${validSession(stamp)}`,s.id)],[writableGuard(),deviceGuard(s)]);}catch(e){if(!conflict(e))throw e;}return;
  }
  const [rows,prefRows]=await readBatch([
    query(`${context} WHERE a.recipient_id=? AND EXISTS(SELECT 1 FROM json_each(?) WHERE json_extract(value,'$.id')=a.id AND json_extract(value,'$.version')=a.updated_at) ORDER BY a.id`,s.user_id,job.activity_ids),preferenceQuery(s.user_id)
  ]);
  const raw=prefRows[0] as Record<string,string>|undefined,p=readPreferences(raw),snapshot=rows as PushActivity[],events=snapshot.filter(a=>eligiblePush(a,p)),test=JSON.parse(job.activity_ids).length===0;
  const guards=[writableGuard(),deliveryGuard(job),deviceGuard(s),preferenceGuard(s.user_id,raw),activityGuard(snapshot)];
  const write=async(statements:ReturnType<typeof query>[])=>{try{return await commit(statements,guards);}catch(e){if(!conflict(e))throw e;return undefined;}};
  if(!test&&!events.length){await write([query("UPDATE push_deliveries SET done=1,outcome='skipped' WHERE id=?",id)]);return;}
  const after=test?stamp:quietUntil(p,stamp);if(after>stamp){await write([query('UPDATE push_deliveries SET available_at=? WHERE id=?',after,id)]);return;}
  guards.push(pushSessionGuard(s.user_id,s.session_id,stamp));
  const claimed=await write([query('UPDATE push_deliveries SET available_at=?,attempts=attempts+1 WHERE id=? RETURNING *',stamp+60_000,id)]);if(!claimed)return;
  const lease=claimed[0][0] as Delivery,finishGuards=[writableGuard(),deliveryGuard(lease),deviceGuard(s)];
  // Recheck current access/preferences immediately before outbound delivery.
  const fresh=await readBatch([...finishGuards,pushSessionGuard(s.user_id,s.session_id),preferenceGuard(s.user_id,raw),activityGuard(snapshot)].map(g=>g.query));
  if(fresh.some(rows=>!rows.length))return;
  let code:number|undefined;
  try{await send({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth}},pushPayload(events,job.trip_id,job.tag,s.user_id),key,job.tag);}
  catch(error){code=Number((error as {statusCode?:number}).statusCode||0);}
  // Keep transport errors separate from database errors. A lost commit response
  // must not turn a successfully sent message into a new failed-send attempt.
  const result=code===undefined?query("UPDATE push_deliveries SET done=1,outcome='sent' WHERE id=?",id):code===404||code===410?query('DELETE FROM push_subscriptions WHERE id=?',s.id):lease.attempts>=5||(code>=400&&code<500&&code!==429)?query("UPDATE push_deliveries SET done=1,outcome='failed' WHERE id=?",id):query('UPDATE push_deliveries SET available_at=?,outcome=? WHERE id=?',stamp+Math.min(3_600_000,30_000*2**(lease.attempts-1)),`retry:${code||'network'}`,id);
  try{await commit([result],finishGuards);}catch(e){if(!conflict(e))throw e;}
}
export const pendingPush=()=>all<{id:string}>(query('SELECT id FROM push_deliveries WHERE done=0 AND available_at<=? ORDER BY available_at,id LIMIT 50',Date.now()));
