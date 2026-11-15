import {randomUUID} from 'node:crypto';
import {query,type WriteGuard} from './sql-types';
import {writableGuard} from './sql-access';
import {guideStatements} from './companion-plan';
import {validateSubscription,subscriptionId} from './push-values';
import {HttpError} from './errors';

export function pushSessionGuard(userId:string,sessionId:string,stamp=Date.now()):WriteGuard{
  return {query:query("SELECT 1 FROM session WHERE id=? AND userId=? AND CASE WHEN typeof(expiresAt) IN ('integer','real') THEN expiresAt ELSE unixepoch(expiresAt)*1000 END>?",sessionId,userId,stamp),error:new HttpError('Please sign in to continue.',401)};
}
export function subscriptionPlan(userId:string,sessionId:string,input:unknown,includeGuide=false){
  const s=validateSubscription(input),id=subscriptionId(s.endpoint),stamp=Date.now();
  const statements=[
    // Moving a browser endpoint to another account/session also removes that
    // previous owner's queued deliveries through the existing foreign key.
    query('DELETE FROM push_subscriptions WHERE id=? AND (user_id!=? OR session_id!=?)',id,userId,sessionId),
    query('INSERT INTO push_subscriptions(id,user_id,session_id,endpoint,p256dh,auth,created_at,start_activity_id) VALUES(?,?,?,?,?,?,?,(SELECT COALESCE(MAX(id),0) FROM activity)) ON CONFLICT(id) DO UPDATE SET session_id=excluded.session_id,p256dh=excluded.p256dh,auth=excluded.auth',id,userId,sessionId,s.endpoint,s.keys.p256dh,s.keys.auth,stamp)
  ];
  if(includeGuide)statements.push(...guideStatements(userId,{notificationsAsked:true}));
  return {id,statements,guards:[writableGuard(),pushSessionGuard(userId,sessionId,stamp)]};
}
export function testPushPlan(userId:string,sessionId:string,endpoint:string){
  const subscription=subscriptionId(endpoint),id=randomUUID(),stamp=Date.now();
  return {id,statements:[
    query('UPDATE push_subscriptions SET last_test_at=? WHERE id=?',stamp,subscription),
    query('INSERT INTO push_deliveries(id,subscription_id,activity_ids,trip_id,tag,available_at) VALUES(?,?,?,?,?,?)',id,subscription,'[]','',id,stamp)
  ],guards:[writableGuard(),pushSessionGuard(userId,sessionId,stamp),
    {query:query('SELECT 1 FROM push_subscriptions WHERE id=? AND user_id=? AND session_id=?',subscription,userId,sessionId),error:new HttpError('Turn on notifications on this device first.')},
    {query:query('SELECT 1 FROM push_subscriptions WHERE id=? AND last_test_at<=?',subscription,stamp-30_000),error:new HttpError('Give the test a moment before trying again.')}
  ]};
}
